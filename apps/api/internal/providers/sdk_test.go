package providers

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
)

func TestSettings(t *testing.T) {
	for _, k := range []string{"AI_MODEL", "AI_BASE_URL", "AI_API_KEY", "GEMINI_API_KEY", "DEFAULT_REASONING_PROVIDER", "AI_PROVIDER", "GEMINI_MODEL", "OPENAI_MODEL"} {
		t.Setenv(k, "")
	}
	for _, d := range defaults {
		t.Setenv(d.key, "")
	}
	if _, err := Settings(); !errors.Is(err, NoKey) {
		t.Fatal(err)
	}
	for name, d := range defaults {
		if name == "compatible" {
			continue
		}
		t.Setenv(d.key, "fixture")
		c, err := Settings()
		if err != nil || c.Provider != name || c.Key != "fixture" || c.Model != d.model {
			t.Fatal(name, err)
		}
		t.Setenv(d.key, "")
	}
	t.Setenv("GEMINI_API_KEY", "one")
	t.Setenv("OPENAI_API_KEY", "two")
	if _, err := Settings(); err == nil {
		t.Fatal("ambiguous provider")
	}
	t.Setenv("AI_PROVIDER", "gemini")
	t.Setenv("AI_MODEL", "override")
	if s, err := Settings(); err != nil || s.Key != "one" || s.Model != "override" {
		t.Fatal(err)
	}
	t.Setenv("AI_PROVIDER", "compatible")
	t.Setenv("AI_API_KEY", "custom")
	t.Setenv("AI_BASE_URL", "http://example.com/v1")
	if _, err := Settings(); err == nil {
		t.Fatal("unsafe endpoint")
	}
}

func TestSDKCancellation(t *testing.T) {
	t.Chdir("../..")
	if _, err := os.Stat("node_modules/ai/package.json"); err != nil {
		t.Skip("npm ci required for SDK integration")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	entered := make(chan struct{})
	disconnected := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		close(entered)
		select {
		case <-r.Context().Done():
			close(disconnected)
		case <-time.After(6 * time.Second):
			t.Error("provider was not cancelled")
		}
	}))
	defer server.Close()
	result := make(chan error, 1)
	go func() {
		_, _, err := (SDK{Provider: "compatible", BaseURL: server.URL, Model: "fixture", Key: "fixture"}).Stream(ctx, Request{Text: "hello", Language: "en-IN"}, func(string) error { return nil })
		result <- err
	}()
	select {
	case <-entered:
		cancel()
	case err := <-result:
		t.Fatal(err)
	case <-ctx.Done():
		t.Fatal("worker startup timed out")
	}
	if err := <-result; !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	select {
	case <-disconnected:
	case <-time.After(3 * time.Second):
		t.Fatal("still connected")
	}
}

func TestWorkerProxyEnvironment(t *testing.T) {
	t.Setenv("HTTPS_PROXY", "http://proxy.example:8080")
	t.Setenv("no_proxy", "localhost")
	t.Setenv("OPENAI_API_KEY", "unrelated")
	t.Setenv("DATABASE_URL", "unrelated")
	vars := map[string]string{}
	for _, entry := range workerEnv() {
		name, value, _ := strings.Cut(entry, "=")
		vars[name] = value
	}
	if vars["NODE_USE_ENV_PROXY"] != "1" || vars["HTTPS_PROXY"] != "http://proxy.example:8080" || vars["no_proxy"] != "localhost" {
		t.Fatal("worker missing proxy settings")
	}
	if vars["OPENAI_API_KEY"] != "" || vars["DATABASE_URL"] != "" {
		t.Fatal("unexpected credential in worker environment")
	}
}

func TestLivePlannerRecoversAfterVoiceInterruption(t *testing.T) {
	t.Chdir("../..")
	if _, err := os.Stat("node_modules/ai/package.json"); err != nil {
		t.Skip("npm ci required for SDK integration")
	}
	session, closeSession := context.WithTimeout(context.Background(), 12*time.Second)
	defer closeSession()
	turn, interrupt := context.WithCancel(session)
	defer interrupt()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		if strings.Contains(string(body), "abandoned request") {
			interrupt()
			select {
			case <-r.Context().Done():
			case <-session.Done():
				t.Error("interruption failed to abort the old provider request")
			}
			return
		}
		w.Header().Set("Content-Type", "application/json")
		content, _ := json.Marshal(Plan{Tool: "answer", Detail: "New answer.", Language: "en-IN"})
		_ = json.NewEncoder(w).Encode(object{"choices": []object{{"index": 0, "message": object{"role": "assistant", "content": string(content)}, "finish_reason": "stop"}}})
	}))
	defer server.Close()
	sdk := SDK{Provider: "compatible", Model: "fixture", Key: "fixture", BaseURL: server.URL, NoStream: true}
	planner := sdk.Live(session)
	if planner == nil {
		t.Fatal("no live worker")
	}
	if _, _, err := planner.Stream(turn, Request{Text: "abandoned request", Language: "en-IN"}, nil); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	for range 2 {
		answer, _, err := planner.Stream(session, Request{Text: "replacement", Language: "en-IN"}, nil)
		if err != nil || answer.Detail != "New answer." {
			t.Fatal(answer, err)
		}
	}
	closeSession()
	if _, _, err := planner.Stream(session, Request{Text: "after session"}, nil); err == nil {
		t.Fatal("accepted a command after shutdown")
	}
}
