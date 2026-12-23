package providers

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
)

type transport func(*http.Request) (*http.Response, error)

func (f transport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

const good = `{"tool":"open_app","target":"youtube","detail":"","at":"","language":"hi-IN"}`

func TestGuard(t *testing.T) {
	if _, e := Validate(good); e != nil {
		t.Fatal(e)
	}
	for _, s := range []string{"null", "{}", good + "!", strings.Replace(good, "open_app", "shell", 1), strings.Replace(good, "youtube", "UPI PIN", 1), strings.Replace(good, "}", `,"confirmed":true}`, 1)} {
		if _, e := Validate(s); e == nil {
			t.Fatal(s)
		}
	}
}
func TestProviders(t *testing.T) {
	c := Client{Key: "fixture", Model: "model", HTTP: &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
		var payload object
		if r.Header.Get("api-subscription-key") != "fixture" {
			t.Fatal("auth")
		}
		if r.URL.Path == "/speech-to-text" {
			if r.FormValue("language_code") != "bn-IN" {
				t.Fatal("form")
			}
			payload = object{"transcript": "hello", "language_code": "en-IN"}
		} else {
			payload = object{"audios": []string{"YWJj"}}
		}
		b, _ := json.Marshal(payload)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(b)))}, nil
	})}}

	tr, e := c.Transcribe(context.Background(), []byte("sample"), "bn-IN")
	if e != nil || tr.Text != "hello" {
		t.Fatal(tr, e)
	}
	b, e := c.Synthesize(context.Background(), Voice{})
	if e != nil || string(b) != "abc" {
		t.Fatal(e)
	}
}
func TestFailure(t *testing.T) {
	c := Client{}
	if _, e := c.Transcribe(context.Background(), nil, "bn-IN"); !errors.Is(e, Missing) {
		t.Fatal(e)
	}
	c.Key = "fixture"
	c.Model = "fixture"
	c.HTTP = &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) { return nil, errors.New("offline") })}
	if _, e := c.Transcribe(context.Background(), nil, "bn-IN"); e == nil {
		t.Fatal("silent fallback")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, e := (Mock{}).Interpret(ctx, Request{}); e == nil {
		t.Fatal("cancel")
	}
}
