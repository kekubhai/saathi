package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	p "saathi/internal/providers"
	"strings"
	"testing"
)

func TestVoiceInterruptionDiscardsLateAndDuplicateTranscripts(t *testing.T) {
	var v voiceTurns
	const start = "input_audio_buffer.speech_started"
	const final = "conversation.item.input_audio_transcription.completed"
	for _, sample := range []struct {
		event voiceEvent
		want  string
	}{
		{voiceEvent{Type: "session.updated"}, "ready"},
		{voiceEvent{Type: start, Item: "first"}, "interrupt"},
		{voiceEvent{Type: start, Item: "replacement"}, "interrupt"},
		{voiceEvent{Type: final, Item: "first", Transcript: "old"}, ""},
		{voiceEvent{Type: "conversation.item.input_audio_transcription.delta", Item: "replacement"}, ""},
		{voiceEvent{Type: final, Item: "replacement", Transcript: "  new  "}, "transcript"},
		{voiceEvent{Type: final, Item: "replacement", Transcript: "new"}, ""},
		{voiceEvent{Type: start, Item: "empty"}, "interrupt"},
		{voiceEvent{Type: final, Item: "empty", Transcript: " "}, ""},
	} {
		m, ok := v.receive(sample.event)
		if !ok || (sample.want == "" && m != nil) || (sample.want != "" && m["type"] != sample.want) {
			t.Fatal(sample, m)
		}
		if sample.want == "transcript" && m["text"] != "new" {
			t.Fatal(m)
		}
	}
	if m, ok := v.receive(voiceEvent{Type: "error"}); ok || m != nil {
		t.Fatal("error event leaked or ignored")
	}
}
func TestLiveVoiceAccess(t *testing.T) {
	a := testAPI(t)
	path := "/api/v1/voice/live"
	if call(a.routes(), path, "").Code != 403 {
		t.Fatal("missing server token")
	}
	a.token = strings.Repeat("a", 32)
	if call(a.routes(), path, "").Code != 401 {
		t.Fatal("anonymous voice access")
	}
	for _, sdk := range []p.SDK{{Provider: "openai", Key: "fixture", BaseURL: "https://example.invalid"}, {Provider: "google", Key: "fixture"}} {
		a.brain = sdk
		w := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodGet, path, nil)
		r.Header.Set("Authorization", "Bearer "+a.token)
		a.routes().ServeHTTP(w, r)
		if w.Code != 403 {
			t.Fatal("voice forwarded to invalid provider", w.Code)
		}
	}
}
func TestVisionRejectsInvalidFramesAndContext(t *testing.T) {
	a := testAPI(t)
	a.token = strings.Repeat("a", 32)
	a.brain = p.SDK{Provider: "openai", Key: "fixture"}
	for _, input := range []p.Request{
		{Language: "en-IN", Text: "describe", Frame: []byte("not jpeg")},
		{Language: "en-IN", Text: "describe", Frame: make([]byte, 256*1024+1)},
		{Language: "en-IN", Text: "instead", Task: "password"},
		{Language: "en-IN", Text: "instead", Task: strings.Repeat("a", 481)},
	} {
		if _, err := a.generate(context.Background(), input, nil); err != p.Invalid {
			t.Fatal(err)
		}
	}
	if a.count != 0 {
		t.Fatal("invalid inputs consumed quota")
	}
}

type measuredTurn struct {
	tokens int
	err    error
}

func (m measuredTurn) Interpret(context.Context, p.Request) (p.Plan, int, error) {
	return p.Plan{Tool: "answer", Detail: "Hello.", Language: "en-IN"}, m.tokens, m.err
}

func TestUsageDuringConversation(t *testing.T) {
	a := testAPI(t)
	t.Setenv("LLM_PER_TOKEN", "5")
	t.Setenv("DAILY_BUDGET_MICRO_INR", "40960")
	input := p.Request{Text: "Hello", Language: "en-IN"}
	a.brain = measuredTurn{tokens: 900}
	for range 3 {
		if _, err := a.interpret(context.Background(), input); err != nil {
			t.Fatal(err)
		}
	}
	if a.cost != 3*900*5 || a.count != 3 {
		t.Fatalf("usage cost %d for %d requests", a.cost, a.count)
	}
	a.brain = measuredTurn{err: context.Canceled}
	if _, err := a.interpret(context.Background(), input); err != context.Canceled {
		t.Fatal(err)
	}
	if a.cost != 3*900*5+4096*5 || a.count != 4 {
		t.Fatal("unmeasured request reservation lost")
	}
	if _, err := a.interpret(context.Background(), input); err == nil || err.Error() != "quota" {
		t.Fatal("budget not enforced")
	}
}
