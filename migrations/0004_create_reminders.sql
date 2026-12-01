-- The browsers that asked for the daily reminder: their push address, whose player it is (hashed, as in the
-- ranking, to leave alone whoever already won today), the hour (UTC) they asked at, when they will be reminded
-- each day, and the last day (Paris) they were.
CREATE TABLE reminders (
  endpoint TEXT PRIMARY KEY CHECK (length(endpoint) <= 1000),
  player_hash TEXT NOT NULL CHECK (length(player_hash) = 64),
  remind_hour INTEGER NOT NULL CHECK (remind_hour BETWEEN 0 AND 23),
  created_at INTEGER NOT NULL,
  last_sent_day TEXT NOT NULL CHECK (length(last_sent_day) = 10)
);

CREATE INDEX reminders_due ON reminders (remind_hour, last_sent_day);
