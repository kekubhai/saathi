package main

import (
	"context"
	_ "embed"
	"encoding/json"
	"net/http"
	"regexp"
	p "saathi/internal/providers"
	"strconv"
	"time"

	"github.com/go-chi/chi/v5"
)

// The activity log is sent only while the user has it switched on in the app.
// Rows belong to one token and are removed after seven days.

//go:embed logs.html
var logsPage []byte

type event struct {
	At     time.Time      `json:"at"`
	Event  string         `json:"event"`
	Detail map[string]any `json:"detail"`
}
type batch struct {
	Session string  `json:"session"`
	Events  []event `json:"events"`
}

var eventName = regexp.MustCompile(`^[a-z_]{1,30}$`)
var sessionName = regexp.MustCompile(`^[a-z0-9]{4,20}$`)

// Only short, flat values are kept. Text that looks private is dropped here too,
// even though the app already leaves it out.
func (e *event) clean() bool {
	if !eventName.MatchString(e.Event) || len(e.Detail) > 16 {
		return false
	}
	for k, v := range e.Detail {
		if !eventName.MatchString(k) {
			return false
		}
		switch v := v.(type) {
		case bool, float64:
		case string:
			if len(v) > 1200 {
				return false
			}
			if p.Sensitive.MatchString(v) {
				e.Detail[k] = "[hidden]"
			}
		default:
			return false
		}
	}
	if e.Detail == nil {
		e.Detail = map[string]any{}
	}
	return true
}
func (b *batch) clean() bool {
	if !sessionName.MatchString(b.Session) || len(b.Events) == 0 || len(b.Events) > 20 {
		return false
	}
	for i := range b.Events {
		if !b.Events[i].clean() {
			return false
		}
	}
	return true
}
func (a *api) saveEvents(ctx context.Context, b batch) error {
	rows, err := json.Marshal(b.Events)
	if err != nil {
		return err
	}
	if _, err = a.db.Exec(ctx, "DELETE FROM app_events WHERE received < now() - interval '7 days'"); err != nil {
		return err
	}
	_, err = a.db.Exec(ctx, `INSERT INTO app_events(account,session,at,event,detail)
SELECT $1,$2,(e->>'at')::timestamptz,e->>'event',e->'detail' FROM jsonb_array_elements($3::jsonb) WITH ORDINALITY AS t(e,n) ORDER BY n`, a.account(), b.Session, string(rows))
	return err
}
func (a *api) eventRoutes(r chi.Router) {
	r.Post("/events", func(w http.ResponseWriter, r *http.Request) {
		var b batch
		if !decode(r, &b) || !b.clean() {
			fail(w, 400, "invalid_events")
			return
		}
		if a.db == nil || a.saveEvents(r.Context(), b) != nil {
			fail(w, 503, "log_storage_unavailable")
			return
		}
		send(w, 200, obj{"saved": len(b.Events)})
	})
	r.Get("/events", func(w http.ResponseWriter, r *http.Request) {
		limit, err := strconv.Atoi(r.URL.Query().Get("limit"))
		if err != nil || limit < 1 || limit > 500 {
			limit = 200
		}
		if a.db == nil {
			fail(w, 503, "log_storage_unavailable")
			return
		}
		rows, err := a.db.Query(r.Context(), "SELECT session,at,event,detail FROM app_events WHERE account=$1 AND received > now() - interval '7 days' ORDER BY id DESC LIMIT $2", a.account(), limit)
		if err != nil {
			fail(w, 503, "log_storage_unavailable")
			return
		}
		defer rows.Close()
		list := []obj{}
		for rows.Next() {
			var e event
			var session string
			if rows.Scan(&session, &e.At, &e.Event, &e.Detail) != nil {
				fail(w, 503, "log_storage_unavailable")
				return
			}
			list = append(list, obj{"session": session, "at": e.At, "event": e.Event, "detail": e.Detail})
		}
		if rows.Err() != nil {
			fail(w, 503, "log_storage_unavailable")
			return
		}
		send(w, 200, obj{"events": list})
	})
	r.Post("/events/clear", func(w http.ResponseWriter, r *http.Request) {
		if a.db == nil {
			fail(w, 503, "log_storage_unavailable")
			return
		}
		if _, err := a.db.Exec(r.Context(), "DELETE FROM app_events WHERE account=$1", a.account()); err != nil {
			fail(w, 503, "log_storage_unavailable")
			return
		}
		send(w, 200, obj{"deleted": true})
	})
}

// The page itself holds no data. It asks for the token and reads /api/v1/events.
func showLogs(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Robots-Tag", "noindex")
	_, _ = w.Write(logsPage)
}
