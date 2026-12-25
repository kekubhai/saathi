package main

import (
	"strings"
	"testing"
)

func TestEvents(t *testing.T) {
	a := testAPI(t)
	h := a.routes()
	if w := call(h, "/logs", ""); w.Code != 200 || !strings.Contains(w.Header().Get("Content-Security-Policy"), "default-src 'none'") {
		t.Fatal("page", w.Code)
	}
	good := `{"session":"abcd1234","events":[{"at":"2026-12-24T08:00:00Z","event":"heard","detail":{"text":"open youtube","live":true,"ms":1234}}]}`
	// A valid batch still fails here because tests have no database.
	if w := call(h, "/api/v1/events", good); w.Code != 503 {
		t.Fatal(w.Code, w.Body.String())
	}
	for _, bad := range []string{
		`{"session":"abcd1234","events":[]}`,
		`{"session":"../x","events":[{"at":"2026-12-24T08:00:00Z","event":"heard"}]}`,
		strings.Replace(good, `"heard"`, `"HEARD <b>"`, 1),
		strings.Replace(good, `"open youtube"`, `{"nested":1}`, 1),
		strings.Replace(good, "open youtube", strings.Repeat("a", 1201), 1),
	} {
		if w := call(h, "/api/v1/events", bad); w.Code != 400 {
			t.Fatal(w.Code, bad)
		}
	}
	a.token = "secret"
	if call(h, "/api/v1/events", "").Code != 401 || call(h, "/api/v1/events", good).Code != 401 {
		t.Fatal("auth")
	}
}
func TestEventsHidePrivateText(t *testing.T) {
	e := event{Event: "heard", Detail: map[string]any{"text": "my otp is 482913", "ms": float64(12345), "ok": true}}
	if !e.clean() || e.Detail["text"] != "[hidden]" || e.Detail["ms"] != float64(12345) {
		t.Fatal(e.Detail)
	}
}
