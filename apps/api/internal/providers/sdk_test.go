package providers

import (
	"context"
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
		if name == "sarvam" {
			t.Setenv(d.key, "fixture")
			if _, err := Settings(); !errors.Is(err, NoKey) {
				t.Fatal("a speech key must not turn on AI", err)
			}
			t.Setenv("AI_PROVIDER", name)
		}
		t.Setenv(d.key, "fixture")
		c, err := Settings()
		if err != nil || c.Provider != name || c.Key != "fixture" || c.Model != d.model {
			t.Fatal(name, err)
		}
		if want := map[string]string{"openrouter": "https://openrouter.ai/api/v1", "sarvam": "https://api.sarvam.ai/v2"}[name]; c.BaseURL != want {
			t.Fatal(name, c.BaseURL)
		}
		t.Setenv(d.key, "")
		t.Setenv("AI_PROVIDER", "")
	}
	t.Setenv("SARVAM_API_KEY", "speech")
	t.Setenv("OPENROUTER_API_KEY", "only")
	if s, err := Settings(); err != nil || s.Provider != "openrouter" {
		t.Fatal("speech key conflicts with the AI key", err)
	}
	t.Setenv("OPENROUTER_API_KEY", "")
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
