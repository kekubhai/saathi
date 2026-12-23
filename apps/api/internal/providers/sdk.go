package providers

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/url"
	"os"
	"os/exec"
	"strings"
	"sync"
	"unicode/utf8"
)

// Only the selected provider's settings cross the private pipe to Node.
type SDK struct {
	Provider string `json:"provider"`
	Model    string `json:"model"`
	Key      string `json:"key"`
	NoStream bool   `json:"-"`
	BaseURL  string `json:"baseURL,omitempty"`
}

var defaults = map[string]struct{ key, model string }{
	"openai":     {"OPENAI_API_KEY", "gpt-4.1-mini"},
	"google":     {"GOOGLE_GENERATIVE_AI_API_KEY", "gemini-2.5-flash"},
	"anthropic":  {"ANTHROPIC_API_KEY", "claude-haiku-4-5"},
	"gateway":    {"AI_GATEWAY_API_KEY", "openai/gpt-4.1-mini"},
	"compatible": {"AI_API_KEY", ""},
	"openrouter": {"OPENROUTER_API_KEY", "openai/gpt-4.1-mini"},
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
			if keyFor(name) == "" {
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
	c.BaseURL = strings.TrimRight(strings.TrimSpace(os.Getenv("AI_BASE_URL")), "/")
	if kind == "openrouter" && c.BaseURL == "" {
		c.BaseURL = "https://openrouter.ai/api/v1"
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
	w, err := startWorker(ctx)
	if err != nil {
		return Plan{}, 0, err
	}
	defer w.close()
	return w.request(ctx, c, input, emit)
}

// Permit one extra process to stay warm for the duration of a live voice
// session. Other phones can still use the bounded one-shot worker pool.
var warmSlot = make(chan struct{}, 1)

type LivePlanner struct {
	sdk    SDK
	ctx    context.Context
	mu     sync.Mutex
	worker *worker
}

func (c SDK) Live(ctx context.Context) *LivePlanner {
	select {
	case warmSlot <- struct{}{}:
	default:
		return nil
	}
	w, err := startWorker(ctx)
	if err != nil {
		<-warmSlot
		return nil
	}
	planner := &LivePlanner{sdk: c, ctx: ctx, worker: w}
	context.AfterFunc(ctx, func() {
		planner.mu.Lock()
		defer planner.mu.Unlock()
		if planner.worker != nil {
			planner.worker.close()
			planner.worker = nil
		}
		<-warmSlot
	})
	return planner
}

func (p *LivePlanner) Stream(ctx context.Context, input Request, emit func(string) error) (Plan, int, error) {
	if !p.mu.TryLock() {
		return p.sdk.Stream(ctx, input, emit)
	}
	defer p.mu.Unlock()
	if err := p.ctx.Err(); err != nil {
		return Plan{}, 0, err
	}
	if p.worker == nil {
		w, err := startWorker(p.ctx)
		if err != nil {
			return Plan{}, 0, err
		}
		p.worker = w
	}
	plan, n, err := p.worker.request(ctx, p.sdk, input, emit)
	if err != nil {
		p.worker.close()
		p.worker = nil
	}
	return plan, n, err
}

type worker struct {
	cmd   *exec.Cmd
	input io.WriteCloser
	scan  *bufio.Scanner
}

func startWorker(ctx context.Context) (*worker, error) {
	cmd := exec.CommandContext(ctx, "node", "ai/worker.mjs")
	cmd.Env = workerEnv()
	in, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	reader, err := cmd.StdoutPipe()
	if err != nil {
		in.Close()
		return nil, err
	}
	if err = cmd.Start(); err != nil {
		return nil, err
	}
	scan := bufio.NewScanner(reader)
	scan.Buffer(make([]byte, 1024), 8192)
	return &worker{cmd, in, scan}, nil
}

func (w *worker) close() {
	_ = w.input.Close()
	_ = w.cmd.Process.Kill()
	_ = w.cmd.Wait()
}

func (w *worker) request(ctx context.Context, c SDK, input Request, emit func(string) error) (Plan, int, error) {
	// Cancelled requests poison the pipe. Never read their output on another turn.
	abort := context.AfterFunc(ctx, func() { _ = w.cmd.Process.Kill() })
	defer abort()
	err := json.NewEncoder(w.input).Encode(object{"input": input, "config": c, "stream": emit != nil && !c.NoStream})
	if err != nil {
		return Plan{}, 0, err
	}
	scan := w.scan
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
		break
	}
	if scan.Err() != nil {
		return Plan{}, 0, Invalid
	}
	abort()
	if ctx.Err() != nil {
		return Plan{}, 0, ctx.Err()
	}
	if plan.Tool == "" {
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
