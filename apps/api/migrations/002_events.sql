CREATE TABLE IF NOT EXISTS app_events (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 account text NOT NULL, session text NOT NULL,
 at timestamptz NOT NULL, event text NOT NULL, detail jsonb NOT NULL,
 received timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_events_recent ON app_events(account, id DESC);
CREATE INDEX IF NOT EXISTS app_events_age ON app_events(received);
