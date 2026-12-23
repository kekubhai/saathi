package main

import (
	"context"
	"encoding/base64"
	"net/http"
	"strings"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	p "saathi/internal/providers"
)

const liveDuration = 10 * time.Minute

// The handset can only append microphone samples. The server owns credentials,
// session settings, and the event types that can reach the assistant.
func (a *api) liveVoice(w http.ResponseWriter, r *http.Request) {
	sdk, ok := a.brain.(p.SDK)
	if !ok || sdk.Provider != "openai" || sdk.BaseURL != "" || len(a.token) < 32 || sdk.Key == "" {
		fail(w, 403, "live_unavailable")
		return
	}
	if !a.voiceMu.TryLock() {
		fail(w, 409, "voice_in_use")
		return
	}
	defer a.voiceMu.Unlock()
	phone, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	defer phone.CloseNow()
	phone.SetReadLimit(4800)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	rate := num("LIVE_VOICE_PER_SECOND", 10000)
	if rate == 0 || !a.reserve(ctx, rate*30, 30, 0) {
		_ = wsjson.Write(ctx, phone, obj{"type": "limit"})
		return
	}
	a.planner.Store(sdk.Live(ctx))
	defer a.planner.Store(nil)
	dialCtx, done := context.WithTimeout(ctx, 10*time.Second)
	upstream, _, err := websocket.Dial(dialCtx, "wss://api.openai.com/v1/realtime?intent=transcription", &websocket.DialOptions{
		HTTPHeader: http.Header{"Authorization": {"Bearer " + sdk.Key}},
		HTTPClient: &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	})
	done()
	if err != nil {
		return
	}
	defer upstream.CloseNow()
	update := obj{"type": "session.update", "session": obj{
		"type": "transcription", "audio": obj{"input": obj{
			"format":         obj{"type": "audio/pcm", "rate": 24000},
			"transcription":  obj{"model": "gpt-4o-mini-transcribe"},
			"turn_detection": obj{"type": "server_vad", "threshold": 0.55, "silence_duration_ms": 450, "prefix_padding_ms": 320},
		}},
	}}
	if wsjson.Write(ctx, upstream, update) != nil {
		return
	}
	go func() {
		defer cancel()
		const bytesPerSecond = 48000
		started := time.Now()
		total, reserved := 0, 30*bytesPerSecond
		for {
			kind, chunk, err := phone.Read(ctx)
			if err != nil || kind != websocket.MessageBinary || len(chunk) < 2 || len(chunk)%2 != 0 {
				return
			}
			total += len(chunk)
			if total > bytesPerSecond*(2+int(time.Since(started).Seconds())) || total > int(liveDuration/time.Second)*bytesPerSecond {
				return
			}
			if total > reserved {
				if !a.reserve(ctx, rate*30, 30, 0) {
					_ = wsjson.Write(ctx, phone, obj{"type": "limit"})
					return
				}
				reserved += 30 * bytesPerSecond
			}
			if wsjson.Write(ctx, upstream, obj{"type": "input_audio_buffer.append", "audio": base64.StdEncoding.EncodeToString(chunk)}) != nil {
				return
			}
		}
	}()
	var turns voiceTurns
	for {
		var event voiceEvent
		if wsjson.Read(ctx, upstream, &event) != nil {
			return
		}
		message, ok := turns.receive(event)
		if !ok {
			return
		}
		if message != nil && wsjson.Write(ctx, phone, message) != nil {
			return
		}
	}
}

type voiceEvent struct {
	Type       string `json:"type"`
	Item       string `json:"item_id"`
	Transcript string `json:"transcript"`
}

type voiceTurns struct{ active string }

// Transcripts can finish out of order. A newer speech onset immediately
// invalidates any unfinished turn and interrupts playback on the device.
func (v *voiceTurns) receive(e voiceEvent) (obj, bool) {
	switch e.Type {
	case "session.updated":
		return obj{"type": "ready"}, true
	case "input_audio_buffer.speech_started":
		if e.Item == "" {
			return nil, false
		}
		v.active = e.Item
		return obj{"type": "interrupt"}, true
	case "conversation.item.input_audio_transcription.completed":
		if v.active == "" || e.Item != v.active {
			return nil, true
		}
		v.active = ""
		t := strings.TrimSpace(e.Transcript)
		if t == "" || len(t) > 1200 {
			return nil, true
		}
		return obj{"type": "transcript", "text": t}, true
	case "error", "conversation.item.input_audio_transcription.failed":
		return nil, false
	default:
		return nil, true
	}
}
