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
	for _, kind := range []string{"gemini", "openai", "sarvam"} {
		c := Client{Kind: kind, Key: "fixture", Model: "model", HTTP: &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) {
			var payload object
			switch kind {
			case "openai":
				if r.Header.Get("Authorization") != "Bearer fixture" {
					t.Fatal("auth")
				}
				payload = object{"choices": []object{{"message": object{"content": good}}}}
			case "gemini":
				if r.Header.Get("x-goog-api-key") != "fixture" {
					t.Fatal("auth")
				}
				payload = object{"candidates": []object{{"content": object{"parts": []object{{"text": good}}}}}}
			case "sarvam":
				if r.Header.Get("api-subscription-key") != "fixture" {
					t.Fatal("auth")
				}
				if r.URL.Path == "/speech-to-text" {
					if r.FormValue("language_code") != "unknown" {
						t.Fatal("form")
					}
					payload = object{"transcript": "hello", "language_code": "en-IN"}
				} else {
					payload = object{"audios": []string{"YWJj"}}
				}
			}
			b, _ := json.Marshal(payload)
			return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(b)))}, nil
		})}}
		if kind == "sarvam" {
			tr, e := c.Transcribe(context.Background(), []byte("sample"))
			if e != nil || tr.Text != "hello" {
				t.Fatal(tr, e)
			}
			b, e := c.Synthesize(context.Background(), Voice{})
			if e != nil || string(b) != "abc" {
				t.Fatal(e)
			}
		} else if p, _, e := c.Interpret(context.Background(), Request{}); e != nil || p.Target != "youtube" {
			t.Fatal(e)
		}
	}
}
func TestFailure(t *testing.T) {
	c := Client{Kind: "gemini"}
	if _, _, e := c.Interpret(context.Background(), Request{}); !errors.Is(e, Missing) {
		t.Fatal(e)
	}
	c.Key = "fixture"
	c.Model = "fixture"
	c.HTTP = &http.Client{Transport: transport(func(r *http.Request) (*http.Response, error) { return nil, errors.New("offline") })}
	if _, _, e := c.Interpret(context.Background(), Request{}); e == nil {
		t.Fatal("silent fallback")
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, _, e := (Mock{}).Interpret(ctx, Request{}); e == nil {
		t.Fatal("cancel")
	}
}
