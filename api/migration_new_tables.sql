-- migration: add goals, peak_hour_ratings, peak_hour_settings tables
-- Run this in psql: psql momentum -f migration_new_tables.sql

CREATE TABLE IF NOT EXISTS goals (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    domain        TEXT NOT NULL UNIQUE,
    label         TEXT,
    limit_minutes INTEGER NOT NULL,
    active        BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMP DEFAULT now()
);

CREATE TABLE IF NOT EXISTS peak_hour_ratings (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    hour       SMALLINT NOT NULL CHECK (hour BETWEEN 0 AND 23),
    rating     SMALLINT NOT NULL CHECK (rating BETWEEN 0 AND 4),
    note       TEXT,
    rated_date DATE NOT NULL,
    created_at TIMESTAMP DEFAULT now(),
    UNIQUE (hour, rated_date)   -- one rating per hour per day
);

CREATE TABLE IF NOT EXISTS peak_hour_settings (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    prompting_enabled  BOOLEAN NOT NULL DEFAULT TRUE
);

-- Seed one settings row
INSERT INTO peak_hour_settings (id, prompting_enabled)
VALUES (gen_random_uuid(), TRUE)
ON CONFLICT DO NOTHING;