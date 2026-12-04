-- All times are epoch milliseconds.

CREATE TABLE players (
  id TEXT PRIMARY KEY,
  nickname TEXT NOT NULL,
  tracked_since INTEGER NOT NULL,
  -- When their Elo check last started.
  checked_at INTEGER NOT NULL DEFAULT 0
) STRICT;

-- Stretches of time during which every check returned the same Elo.
CREATE TABLE elo_spans (
  id INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL REFERENCES players(id),
  elo INTEGER NOT NULL,
  first_seen INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
) STRICT;
CREATE INDEX elo_spans_by_player ON elo_spans (player_id, first_seen);

-- Who looked up whom, for suggestions.
CREATE TABLE lookups (
  user_id TEXT NOT NULL,
  player_id TEXT NOT NULL REFERENCES players(id),
  used_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, player_id)
) STRICT;
