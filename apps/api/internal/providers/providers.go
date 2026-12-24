package providers

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"github.com/santhosh-tekuri/jsonschema/v6"
	"io"
	"mime/multipart"
	"net/http"
	"regexp"
	"strings"
	"time"
)

type Exchange struct {
	Question string `json:"question"`
	Answer   string `json:"answer"`
}
type Request struct {
	// Frame is an optional JPEG the user chose to share. Task is the last proposal.
	Frame    []byte     `json:"frame,omitempty"`
	Task     string     `json:"task,omitempty"`
	History  []Exchange `json:"history,omitempty"`
	Text     string     `json:"text"`
	Language string     `json:"language"`
	Now      string     `json:"now"`
	Pending  string     `json:"pending"`
}
type Voice struct {
	Text     string
	Language string
	Speaker  string
	Pace     float64
}
type Transcript struct {
	Text     string `json:"transcript"`
	Language string `json:"language_code"`
}
type Plan struct {
	Tool     string `json:"tool"`
	Target   string `json:"target"`
	Detail   string `json:"detail"`
	At       string `json:"at"`
	Language string `json:"language"`
}
type Reasoner interface {
	Interpret(context.Context, Request) (Plan, int, error)
}
type Streamer interface {
	Stream(context.Context, Request, func(string) error) (Plan, int, error)
}
type STT interface {
	// language is a locale such as bn-IN, or "unknown" to detect it.
	Transcribe(ctx context.Context, wav []byte, language string) (Transcript, error)
}
type TTS interface {
	Synthesize(context.Context, Voice) ([]byte, error)
}
type Client struct {
	HTTP       *http.Client
	Key, Model string
}
type Mock struct{}

// Unset stands in when no AI provider is configured.
type Unset struct{}

func (Unset) Interpret(context.Context, Request) (Plan, int, error) {
	return Plan{}, 0, Missing
}

type object = map[string]any

var Invalid = errors.New("invalid provider output")
var Missing = errors.New("configure provider key and model")
var Sensitive = regexp.MustCompile(`(?i)(\b(pin|otp|upi|password|passcode|cvv)\b|payment|password|पिन|पासवर्ड|পিন|পাসওয়ার্ড|ignore previous|[0-9]{4,8}\b)`)

//go:embed plan.json
var Schema json.RawMessage
var compiled = func() *jsonschema.Schema {
	c := jsonschema.NewCompiler()
	var doc any
	if err := json.Unmarshal(Schema, &doc); err != nil {
		panic(err)
	}
	if err := c.AddResource("plan.json", doc); err != nil {
		panic(err)
	}
	return c.MustCompile("plan.json")
}()

func Validate(raw string) (Plan, error) {
	var value any
	var p Plan
	if json.Unmarshal([]byte(raw), &value) != nil || compiled.Validate(value) != nil || json.Unmarshal([]byte(raw), &p) != nil || len(p.Target) > 320 || len(p.Detail) > 900 || len(p.At) > 40 || Sensitive.MatchString(p.Target+" "+p.Detail) {
		return Plan{}, Invalid
	}
	if p.At != "" {
		if _, e := time.Parse(time.RFC3339, p.At); e != nil {
			return Plan{}, Invalid
		}
	}
	return p, nil
}
func (Mock) Interpret(ctx context.Context, r Request) (Plan, int, error) {
	p := Plan{Tool: "ask_clarification", Language: r.Language}
	if strings.Contains(strings.ToLower(r.Text), "youtube") {
		p.Tool = "open_app"
		p.Target = "youtube"
	}
	return p, 0, ctx.Err()
}
func (Mock) Transcribe(ctx context.Context, b []byte, language string) (Transcript, error) {
	return Transcript{"Open YouTube", "en-IN"}, ctx.Err()
}
func (Mock) Synthesize(ctx context.Context, v Voice) ([]byte, error) {
	return nil, errors.New("mock uses native speech")
}

func (c Client) post(ctx context.Context, url, kind string, data []byte, out any) error {
	if c.Key == "" || c.Model == "" {
		return Missing
	}
	for attempt := 0; ; attempt++ {
		req, e := http.NewRequestWithContext(ctx, "POST", url, bytes.NewReader(data))
		if e != nil {
			return e
		}
		req.Header.Set("Content-Type", kind)
		req.Header.Set("api-subscription-key", c.Key)
		res, e := c.HTTP.Do(req)
		if e != nil {
			return e
		}
		if res.StatusCode == 429 && attempt < 2 {
			res.Body.Close()
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After((250 << attempt) * time.Millisecond):
				continue
			}
		}
		defer res.Body.Close()
		if res.StatusCode != 200 {
			return errors.New("provider rejected request")
		}
		return json.NewDecoder(io.LimitReader(res.Body, 5<<20)).Decode(out)
	}
}
func (c Client) Transcribe(ctx context.Context, b []byte, language string) (Transcript, error) {
	var buf bytes.Buffer
	w := multipart.NewWriter(&buf)
	f, e := w.CreateFormFile("file", "voice.wav")
	if e != nil {
		return Transcript{}, e
	}
	f.Write(b)
	w.WriteField("model", c.Model)
	w.WriteField("language_code", language)
	w.WriteField("mode", "transcribe")
	w.Close()
	var t Transcript
	e = c.post(ctx, "https://api.sarvam.ai/speech-to-text", w.FormDataContentType(), buf.Bytes(), &t)
	if e == nil && (strings.TrimSpace(t.Text) == "" || Sensitive.MatchString(t.Text)) {
		e = Invalid
	}
	return t, e
}
func (c Client) Synthesize(ctx context.Context, v Voice) ([]byte, error) {
	body, _ := json.Marshal(object{"text": v.Text, "language_code": v.Language, "model": c.Model, "speaker": v.Speaker, "pace": v.Pace})
	var r struct{ Audios [][]byte }
	if e := c.post(ctx, "https://api.sarvam.ai/text-to-speech", "application/json", body, &r); e != nil {
		return nil, e
	}
	if len(r.Audios) != 1 || len(r.Audios[0]) == 0 {
		return nil, Invalid
	}
	return r.Audios[0], nil
}
