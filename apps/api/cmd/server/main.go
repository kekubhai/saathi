package main

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"
	"github.com/go-chi/chi/v5"
	"github.com/go-chi/chi/v5/middleware"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/joho/godotenv"
	"image/jpeg"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	p "saathi/internal/providers"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
	_ "time/tzdata"
)

type obj = map[string]any

func env(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}
func num(k string, d int) int {
	n, e := strconv.Atoi(env(k, strconv.Itoa(d)))
	if e != nil || n < 0 || n > 1000000000 {
		panic("invalid " + k)
	}
	return n
}

type api struct {
	stt         p.STT
	tts         p.TTS
	brain       p.Reasoner
	mock        bool
	token       string
	db          *pgxpool.Pool
	timeout     time.Duration
	mu          sync.Mutex
	day         string
	count, cost int
	minute      int64
	burst       int
}

func setup() *api {
	a := &api{mock: os.Getenv("ENABLE_MOCK_PROVIDERS") == "true", token: os.Getenv("API_TOKEN"), timeout: time.Duration(num("REQUEST_TIMEOUT_SECONDS", 30)) * time.Second}
	development := os.Getenv("APP_ENV") == "development"
	var sdk p.SDK
	if !a.mock {
		var err error
		sdk, err = p.Settings()
		if err != nil {
			if development && os.Getenv("ENABLE_MOCK_PROVIDERS") == "auto" && errors.Is(err, p.NoKey) {
				a.mock = true
			} else if !errors.Is(err, p.NoKey) && !errors.Is(err, p.Missing) {
				panic(err)
			}
		}
	}
	if !development && (len(a.token) < 32 || a.mock || os.Getenv("DATABASE_URL") == "") {
		panic("production requires DATABASE_URL, API_TOKEN (32+ characters), and live providers")
	}
	if a.timeout <= 0 || a.timeout > 90*time.Second {
		panic("invalid timeout")
	}
	if !a.mock && (num("DAILY_BUDGET_MICRO_INR", 0) == 0 || num("LLM_PER_TOKEN", 0) == 0) {
		panic("set positive DAILY_BUDGET_MICRO_INR and LLM_PER_TOKEN before live use")
	}
	if d := os.Getenv("DATABASE_URL"); d != "" {
		var e error
		a.db, e = pgxpool.New(context.Background(), d)
		if e != nil {
			panic("check DATABASE_URL")
		}
	}
	if a.mock {
		a.stt = p.Mock{}
		a.tts = p.Mock{}
		a.brain = p.Mock{}
	} else {
		client := func(kind, model string) p.Client {
			return p.Client{HTTP: &http.Client{Timeout: a.timeout, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}, Key: os.Getenv(strings.ToUpper(kind) + "_API_KEY"), Model: os.Getenv(model + "_MODEL")}
		}
		if env("DEFAULT_STT_PROVIDER", "sarvam") != "sarvam" || env("DEFAULT_TTS_PROVIDER", "sarvam") != "sarvam" {
			panic("unsupported speech provider")
		}
		a.stt = client("sarvam", "SARVAM_STT")
		a.tts = client("sarvam", "SARVAM_TTS")
		if sdk.Provider == "" {
			// Speech, health and quotas still work. AI requests answer 503.
			slog.Warn("AI answers are off, set a provider key and model")
			a.brain = p.Unset{}
			return a
		}
		if _, err := exec.LookPath("node"); err != nil {
			panic("install Node 22+ for the AI SDK")
		}
		for _, path := range []string{"ai/worker.mjs", "node_modules/ai/package.json"} {
			if _, err := os.Stat(path); err != nil {
				panic("run npm ci and start the API from apps/api")
			}
		}
		a.brain = sdk
	}
	return a
}
func send(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}
func fail(w http.ResponseWriter, status int, code string) {
	send(w, status, obj{"error": code, "request_id": w.Header().Get("X-Request-ID")})
}
func decode(r *http.Request, v any) bool {
	d := json.NewDecoder(r.Body)
	d.DisallowUnknownFields()
	return d.Decode(v) == nil && d.Decode(new(any)) == io.EOF
}
func language(s string) bool { return s == "en-IN" || s == "hi-IN" || s == "bn-IN" }
func valid(r p.Request) bool {
	if len(r.History) > 2 || len(r.Task) > 480 || p.Sensitive.MatchString(r.Task) {
		return false
	}
	for _, h := range r.History {
		if len(h.Question) > 1200 || len(h.Answer) > 900 || p.Sensitive.MatchString(h.Question+" "+h.Answer) {
			return false
		}
	}
	return language(r.Language) && strings.TrimSpace(r.Text) != "" && len(r.Text) <= 1200 && len(r.Pending) <= 60 && len(r.Now) <= 80 && !p.Sensitive.MatchString(r.Text+" "+r.Pending)
}
func audio(b []byte) bool {
	if len(b) <= 44 || len(b) > 44+32000*min(num("MAX_AUDIO_DURATION_SECONDS", 30), 30) || len(b)%2 != 0 {
		return false
	}
	u := binary.LittleEndian
	return string(b[:4]) == "RIFF" && int(u.Uint32(b[4:])) == len(b)-8 && string(b[8:16]) == "WAVEfmt " && u.Uint32(b[16:]) == 16 && u.Uint16(b[20:]) == 1 && u.Uint16(b[22:]) == 1 && u.Uint32(b[24:]) == 16000 && u.Uint32(b[28:]) == 32000 && u.Uint16(b[32:]) == 2 && u.Uint16(b[34:]) == 16 && string(b[36:40]) == "data" && int(u.Uint32(b[40:])) == len(b)-44
}
func (a *api) reserve(ctx context.Context, cost, seconds, chars int) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	now := time.Now()
	date := now.UTC().Format("2006-01-02")
	if date != a.day {
		a.count = 0
		a.cost = 0
		a.day = date
	}
	limit, budget := num("DAILY_USER_REQUEST_LIMIT", 100), num("DAILY_BUDGET_MICRO_INR", 0)
	if limit == 0 || budget > 0 && cost > budget {
		return false
	}
	if a.db != nil {
		tag, e := a.db.Exec(ctx, `INSERT INTO usage_daily(day,account,requests,reserved,seconds,characters) VALUES($1,$2,1,$3,$4,$5) ON CONFLICT(day,account) DO UPDATE SET requests=usage_daily.requests+1,reserved=usage_daily.reserved+$3, seconds=usage_daily.seconds+$4,characters=usage_daily.characters+$5 WHERE usage_daily.requests<$6 AND ($7::bigint=0 OR usage_daily.reserved+$3<=$7)`, date, a.account(), cost, seconds, chars, limit, budget)
		return e == nil && tag.RowsAffected() == 1
	}
	if a.count >= limit || budget > 0 && a.cost+cost > budget {
		return false
	}
	a.count++
	a.cost += cost
	return true
}

// Sarvam is optional. It needs a key and a positive rate so the budget applies.
func (a *api) speech(rate string) bool {
	return a.mock || os.Getenv("SARVAM_API_KEY") != "" && num(rate, 0) > 0
}
func (a *api) account() string { return fmt.Sprintf("%x", sha256.Sum256([]byte(a.token))) }
func (a *api) interpret(ctx context.Context, r p.Request) (obj, error) {
	return a.generate(ctx, r, nil)
}
// Screen images need a provider set up for them and a private server token.
func (a *api) vision() bool {
	sdk, ok := a.brain.(p.SDK)
	return ok && sdk.Vision && len(a.token) >= 32
}
func (a *api) frame(b []byte) bool {
	if len(b) == 0 {
		return true
	}
	if !a.vision() || len(b) > 256*1024 {
		return false
	}
	c, err := jpeg.DecodeConfig(bytes.NewReader(b))
	return err == nil && c.Width > 0 && c.Height > 0 && c.Width <= 1024 && c.Height <= 1024
}
func (a *api) generate(ctx context.Context, r p.Request, emit func(string) error) (obj, error) {
	if !valid(r) || !a.frame(r.Frame) {
		return nil, p.Invalid
	}
	rate := num("LLM_PER_TOKEN", 0)
	day := time.Now().UTC().Format("2006-01-02")
	if !a.reserve(ctx, rate*4096, 0, 0) {
		return nil, errors.New("quota")
	}
	var plan p.Plan
	var t int
	var e error
	if streaming, ok := a.brain.(p.Streamer); ok && emit != nil {
		plan, t, e = streaming.Stream(ctx, r, emit)
	} else {
		plan, t, e = a.brain.Interpret(ctx, r)
	}
	// A finished turn costs what the provider reported. Keep the full reservation
	// when an error or cancellation leaves the real usage unknown.
	if e == nil && t > 0 {
		delta := (t - 4096) * rate
		if a.db != nil {
			_, _ = a.db.Exec(ctx, "UPDATE usage_daily SET tokens=tokens+$1, reserved=GREATEST(0,reserved+$4) WHERE day=$2 AND account=$3", t, day, a.account(), delta)
		} else {
			a.mu.Lock()
			if a.day == day {
				a.cost = max(0, a.cost+delta)
			}
			a.mu.Unlock()
		}
	}
	return obj{"plan": plan, "tokens": t, "estimated_micro_inr": rate * t, "mock": a.mock}, e
}
func result(w http.ResponseWriter, v any, e error) {
	switch {
	case e == nil:
		send(w, 200, v)
	case errors.Is(e, p.Missing):
		fail(w, 503, "configure_provider_key_and_model")
	case errors.Is(e, p.Invalid):
		fail(w, 422, "unsafe_or_invalid_output")
	case e.Error() == "quota":
		fail(w, 429, "quota_or_storage_unavailable")
	default:
		fail(w, 502, "provider_unavailable")
	}
}

// Each issued token gets its own quota and rate limiter. The handlers share
// the same connection pool and provider transports.
func (a *api) routes() http.Handler {
	primary := a.singleAccount()
	extra := os.Getenv("ADDITIONAL_API_TOKENS")
	if extra == "" {
		return primary
	}
	if len(a.token) < 32 {
		panic("multi-user mode requires strong tokens")
	}
	accounts := map[string]http.Handler{}
	for _, token := range strings.Split(extra, ",") {
		token = strings.TrimSpace(token)
		if len(token) < 32 || token == a.token || accounts[token] != nil {
			panic("use distinct 32+ character tokens")
		}
		user := &api{stt: a.stt, tts: a.tts, brain: a.brain, mock: a.mock, token: token, db: a.db, timeout: a.timeout}
		accounts[token] = user.singleAccount()
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		selected := primary
		for token, h := range accounts {
			if subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+token)) == 1 {
				selected = h
			}
		}
		selected.ServeHTTP(w, r)
	})
}
func (a *api) singleAccount() http.Handler {
	r := chi.NewRouter()
	r.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			r.Header.Del("X-Request-ID")
			next.ServeHTTP(w, r)
		})
	}, middleware.RequestID, func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			id := middleware.GetReqID(r.Context())
			w.Header().Set("X-Request-ID", id)
			w.Header().Set("Cache-Control", "no-store")
			start := time.Now()
			ww := middleware.NewWrapResponseWriter(w, r.ProtoMajor)
			w = ww
			defer func() {
				slog.Info("request", "id", id, "status", ww.Status(), "route", chi.RouteContext(r.Context()).RoutePattern(), "ms", time.Since(start).Milliseconds())
			}()
			ctx, cancel := context.WithTimeout(r.Context(), a.timeout)
			defer cancel()
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	})
	r.Get("/health", func(w http.ResponseWriter, r *http.Request) { send(w, 200, obj{"ok": true}) })
	r.Get("/logs", showLogs)
	r.Get("/ready", func(w http.ResponseWriter, r *http.Request) {
		if a.db != nil && a.db.QueryRow(r.Context(), "SELECT count(*) FROM usage_daily WHERE false").Scan(new(int)) != nil {
			fail(w, 503, "check_database_and_migrations")
			return
		}
		send(w, 200, obj{"ready": true})
	})
	r.Route("/api/v1", func(r chi.Router) {
		r.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if a.token != "" && subtle.ConstantTimeCompare([]byte(r.Header.Get("Authorization")), []byte("Bearer "+a.token)) != 1 {
					fail(w, 401, "unauthorized")
					return
				}
				a.mu.Lock()
				if m := time.Now().Unix() / 60; m != a.minute {
					a.burst = 0
					a.minute = m
				}
				a.burst++
				limited := a.burst > 60
				a.mu.Unlock()
				if limited {
					fail(w, 429, "rate_limit")
					return
				}
				size := int64(8192)
				if a.vision() && strings.HasSuffix(r.URL.Path, "/assistant/stream") {
					size = 360 * 1024
				}
				if strings.HasSuffix(r.URL.Path, "/transcribe") {
					size = 960044
				}
				if strings.HasSuffix(r.URL.Path, "/events") {
					size = 64 * 1024
				}
				r.Body = http.MaxBytesReader(w, r.Body, size)
				next.ServeHTTP(w, r)
			})
		})
		a.eventRoutes(r)
		for _, path := range []string{"/providers/status", "/config"} {
			r.Get(path, func(w http.ResponseWriter, r *http.Request) {
				provider := "mock"
				switch brain := a.brain.(type) {
				case p.SDK:
					provider = brain.Provider
				case p.Unset:
					provider = ""
				}
				send(w, 200, obj{"mock": a.mock, "vision": a.vision(), "reasoning": provider, "speech": a.speech("STT_PER_SECOND") && a.speech("TTS_PER_CHARACTER"), "max_seconds": min(30, num("MAX_AUDIO_DURATION_SECONDS", 30))})
			})
		}
		for _, path := range []string{"interpret", "chat", "clarify"} {
			r.Post("/assistant/"+path, func(w http.ResponseWriter, r *http.Request) {
				var input p.Request
				if !decode(r, &input) || !valid(input) {
					fail(w, 400, "invalid_command")
					return
				}
				v, e := a.interpret(r.Context(), input)
				result(w, v, e)
			})
		}
		r.Post("/assistant/stream", func(w http.ResponseWriter, r *http.Request) {
			var input p.Request
			if !decode(r, &input) || !valid(input) {
				fail(w, 400, "invalid_command")
				return
			}
			w.Header().Set("Content-Type", "application/x-ndjson")
			w.Header().Set("X-Accel-Buffering", "no")
			enc := json.NewEncoder(w)
			started := false
			v, err := a.generate(r.Context(), input, func(sentence string) error {
				started = true
				if err := enc.Encode(obj{"sentence": sentence}); err != nil {
					return err
				}
				return http.NewResponseController(w).Flush()
			})
			if err != nil {
				if !started {
					result(w, nil, err)
				} else {
					_ = enc.Encode(obj{"error": "interrupted"})
				}
				return
			}
			_ = enc.Encode(v)
		})
		r.Get("/assistant/stream", func(w http.ResponseWriter, r *http.Request) {
			c, e := websocket.Accept(w, r, nil)
			if e != nil {
				return
			}
			defer c.CloseNow()
			c.SetReadLimit(4096)
			var in p.Request
			ctx := r.Context()
			if wsjson.Read(ctx, c, &in) != nil {
				return
			}
			ctx = c.CloseRead(ctx)
			wsjson.Write(ctx, c, obj{"state": "thinking"})
			v, e := a.interpret(ctx, in)
			if e != nil {
				v = obj{"error": "interpret_failed"}
			}
			wsjson.Write(ctx, c, v)
			c.Close(websocket.StatusNormalClosure, "done")
		})
		r.Post("/speech/transcribe", func(w http.ResponseWriter, r *http.Request) {
			if !a.speech("STT_PER_SECOND") {
				fail(w, 503, "speech_not_configured")
				return
			}
			// Short Bengali phrases are often detected as Hindi, so clients name the language.
			spoken := "unknown"
			if v := r.URL.Query().Get("language"); v != "" {
				if !language(v) {
					fail(w, 400, "invalid_language")
					return
				}
				spoken = v
			}
			b, e := io.ReadAll(r.Body)
			if e != nil || !audio(b) {
				fail(w, 400, "expected_16khz_mono_pcm_wav")
				return
			}
			seconds := (len(b) - 44 + 31999) / 32000
			cost := seconds * num("STT_PER_SECOND", 0)
			if !a.reserve(r.Context(), cost, seconds, 0) {
				fail(w, 429, "quota_or_storage_unavailable")
				return
			}
			v, e := a.stt.Transcribe(r.Context(), b, spoken)
			result(w, obj{"transcript": v.Text, "language": v.Language, "mock": a.mock, "estimated_micro_inr": cost}, e)
		})
		r.Post("/speech/synthesize", func(w http.ResponseWriter, r *http.Request) {
			if !a.speech("TTS_PER_CHARACTER") {
				fail(w, 503, "speech_not_configured")
				return
			}
			var v p.Voice
			if !decode(r, &v) || !language(v.Language) || len(v.Text) == 0 || len(v.Text) > 1000 || p.Sensitive.MatchString(v.Text) || v.Pace < 0.5 || v.Pace > 2 || (v.Speaker != "shubh" && v.Speaker != "ritu") {
				fail(w, 400, "invalid_voice")
				return
			}
			if a.mock {
				send(w, 200, obj{"mock": true, "native": true})
				return
			}
			n := len([]rune(v.Text))
			cost := n * num("TTS_PER_CHARACTER", 0)
			if !a.reserve(r.Context(), cost, 0, n) {
				fail(w, 429, "quota_or_storage_unavailable")
				return
			}
			b, e := a.tts.Synthesize(r.Context(), v)
			result(w, obj{"audio": b, "estimated_micro_inr": cost}, e)
		})
		r.Post("/tasks/result", func(w http.ResponseWriter, r *http.Request) {
			var v struct{ Status string }
			if !decode(r, &v) || (v.Status != "awaiting_user" && v.Status != "completed" && v.Status != "failed" && v.Status != "cancelled") {
				fail(w, 400, "invalid_status")
				return
			}
			slog.Info("task", "status", v.Status)
			w.WriteHeader(204)
		})
	})
	return r
}
func main() {
	_ = godotenv.Load()
	a := setup()
	if a.db != nil {
		defer a.db.Close()
	}
	host := env("HOST", "127.0.0.1")
	if a.token == "" && host != "127.0.0.1" {
		panic("set API_TOKEN before exposing API")
	}
	s := &http.Server{Addr: host + ":" + env("PORT", "8080"), Handler: a.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: a.timeout, WriteTimeout: a.timeout + time.Second, IdleTimeout: 60 * time.Second}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	drained := make(chan struct{})
	go func() {
		defer close(drained)
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		s.Shutdown(shutdown)
	}()
	slog.Info("serving", "address", s.Addr, "mock", a.mock)
	if e := s.ListenAndServe(); e != nil && e != http.ErrServerClosed {
		slog.Error("server failed")
		os.Exit(1)
	}
	<-drained
}
