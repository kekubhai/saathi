package providers

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"unicode/utf8"
)

// Only the selected provider's settings cross the private pipe to Node.
type SDK struct {
	Provider string `json:"provider"`
	Model    string `json:"model"`
	Key      string `json:"key"`
	NoStream bool   `json:"-"`
	Vision   bool   `json:"-"`
	BaseURL  string `json:"baseURL,omitempty"`
}

var defaults = map[string]struct{ key, model string }{
	"openai":     {"OPENAI_API_KEY", "gpt-4.1-mini"},
	"google":     {"GOOGLE_GENERATIVE_AI_API_KEY", "gemini-2.5-flash"},
	"anthropic":  {"ANTHROPIC_API_KEY", "claude-haiku-4-5"},
	"gateway":    {"AI_GATEWAY_API_KEY", "openai/gpt-4.1-mini"},
	"compatible": {"AI_API_KEY", ""},
	"openrouter": {"OPENROUTER_API_KEY", "openai/gpt-4.1-mini"},
	// Sarvam Token Factory shares its key and credits with the speech service.
	"sarvam": {"SARVAM_API_KEY", "sarvam-105b-conversations"},
}

var NoKey = errors.New("set a provider API key in apps/api/.env")

func Settings() (SDK, error) {
	kind := strings.ToLower(strings.TrimSpace(os.Getenv("AI_PROVIDER")))
	if kind == "" {
		kind = strings.ToLower(os.Getenv("DEFAULT_REASONING_PROVIDER"))
	}
	if kind == "gemini" {
		kind = "google"
	}
	keyFor := func(provider string) string {
		key := strings.TrimSpace(os.Getenv(defaults[provider].key))
		if key == "" && provider == "google" {
			key = strings.TrimSpace(os.Getenv("GEMINI_API_KEY"))
		}
		return key
	}
	if kind == "" || kind == "auto" {
		kind = ""
		for name := range defaults {
			// A Sarvam key may be there only for speech, so it must be chosen by name.
			if name == "sarvam" || keyFor(name) == "" {
				continue
			}
			if kind != "" {
				return SDK{}, errors.New("multiple AI keys found, select AI_PROVIDER")
			}
			kind = name
		}
		if kind == "" {
			return SDK{}, NoKey
		}
	}
	d, ok := defaults[kind]
	if !ok {
		return SDK{}, errors.New("unsupported AI_PROVIDER")
	}
	c := SDK{Provider: kind, Model: strings.TrimSpace(os.Getenv("AI_MODEL")), Key: keyFor(kind)}
	if c.Key == "" {
		c.Key = strings.TrimSpace(os.Getenv("AI_API_KEY"))
	}
	if c.Model == "" {
		legacy := map[string]string{"google": "GEMINI_MODEL", "openai": "OPENAI_MODEL"}[kind]
		if legacy != "" {
			c.Model = os.Getenv(legacy)
		}
		if c.Model == "" {
			c.Model = d.model
		}
	}
	if c.Key == "" || c.Model == "" {
		return SDK{}, Missing
	}
	c.NoStream = os.Getenv("AI_STREAM") == "false"
	// Screen images are off unless the operator picks a model that reads them.
	c.Vision = os.Getenv("AI_VISION") == "true" && kind != "sarvam"
	c.BaseURL = strings.TrimRight(strings.TrimSpace(os.Getenv("AI_BASE_URL")), "/")
	if c.BaseURL == "" {
		c.BaseURL = map[string]string{"openrouter": "https://openrouter.ai/api/v1", "sarvam": "https://api.sarvam.ai/v2"}[kind]
	}
	if kind == "compatible" || c.BaseURL != "" {
		u, err := url.Parse(c.BaseURL)
		if err != nil || u.Hostname() == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" ||
			(u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost" || u.Hostname() == "::1"))) {
			return SDK{}, errors.New("set AI_BASE_URL to an HTTPS or loopback API root")
		}
	}
	return c, nil
}

// Bound memory use in the private pilot, even with several API tokens.
var workers = make(chan struct{}, 3)

func (c SDK) Interpret(ctx context.Context, input Request) (Plan, int, error) {
	return c.Stream(ctx, input, nil)
}

func (c SDK) Stream(ctx context.Context, input Request, emit func(string) error) (Plan, int, error) {
	select {
	case workers <- struct{}{}:
		defer func() { <-workers }()
	case <-ctx.Done():
		return Plan{}, 0, ctx.Err()
	}
	data, err := json.Marshal(map[string]any{"input": input, "config": c, "stream": emit != nil && !c.NoStream})
	if err != nil {
		return Plan{}, 0, Invalid
	}
	cmd := exec.CommandContext(ctx, "node", "ai/worker.mjs")
	cmd.Env = workerEnv()
	cmd.Stdin = bytes.NewReader(data)
	reader, err := cmd.StdoutPipe()
	if err != nil {
		return Plan{}, 0, err
	}
	if err = cmd.Start(); err != nil {
		return Plan{}, 0, err
	}
	defer func() {
		if cmd.ProcessState == nil {
			_ = cmd.Process.Kill()
			_ = cmd.Wait()
		}
	}()
	scan := bufio.NewScanner(reader)
	scan.Buffer(make([]byte, 1024), 8192)
	var plan Plan
	var spoken string
	var tokens int
	for scan.Scan() {
		var event struct {
			Sentence string
			Plan     json.RawMessage
			Tokens   int
		}
		if plan.Tool != "" || json.Unmarshal(scan.Bytes(), &event) != nil || event.Tokens < 0 {
			return Plan{}, 0, Invalid
		}
		if event.Sentence != "" {
			spoken += event.Sentence
			if emit == nil || len(spoken) > 900 || utf8.RuneCountInString(spoken) > 320 || Sensitive.MatchString(spoken) {
				return Plan{}, 0, Invalid
			}
			if err := emit(event.Sentence); err != nil {
				return Plan{}, 0, err
			}
			continue
		}
		plan, err = Validate(string(event.Plan))
		if err != nil || (spoken != "" && (plan.Tool != "answer" || plan.Detail != spoken)) {
			return Plan{}, 0, Invalid
		}
		tokens = event.Tokens
	}
	if scan.Err() != nil {
		return Plan{}, 0, Invalid
	}
	err = cmd.Wait()
	if ctx.Err() != nil {
		return Plan{}, 0, ctx.Err()
	}
	if err != nil || plan.Tool == "" {
		return Plan{}, 0, errors.New("AI SDK request failed")
	}
	return plan, tokens, nil
}

// Node fetch needs explicit proxy support on managed networks. Only forward
// transport settings, never the server environment or other provider keys.
func workerEnv() []string {
	env := []string{"NODE_ENV=production", "NODE_USE_ENV_PROXY=1"}
	for _, name := range []string{"SystemRoot", "PATH", "NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE",
		"HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy"} {
		if v, ok := os.LookupEnv(name); ok {
			env = append(env, name+"="+v)
		}
	}
	return env
}
