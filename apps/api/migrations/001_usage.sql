CREATE TABLE IF NOT EXISTS usage_daily (
 day date NOT NULL, account text NOT NULL, requests bigint NOT NULL DEFAULT 0,
 reserved bigint NOT NULL DEFAULT 0, tokens bigint NOT NULL DEFAULT 0,
 seconds bigint NOT NULL DEFAULT 0, characters bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(day,account)
);
