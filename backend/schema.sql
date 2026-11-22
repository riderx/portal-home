CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL DEFAULT 'photo',      -- photo | note
  source TEXT NOT NULL,                    -- telegram | upload | google_photos
  r2_key TEXT,
  remote_url TEXT,
  caption TEXT,
  text TEXT,
  sender TEXT,
  created_at INTEGER NOT NULL,
  taken_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS photos_remote ON photos(remote_url);
CREATE INDEX IF NOT EXISTS photos_created ON photos(created_at DESC);

CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  relation TEXT,
  telegram_chat_id TEXT UNIQUE,
  photo_r2_key TEXT,
  channel TEXT NOT NULL DEFAULT 'web',      -- web | telegram
  favorite INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  time TEXT NOT NULL,
  days TEXT NOT NULL DEFAULT 'daily',
  text TEXT NOT NULL,
  created_by TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  room TEXT NOT NULL,
  direction TEXT NOT NULL,                 -- outgoing (grandpa→family) | incoming
  contact_name TEXT,
  status TEXT NOT NULL,                    -- ringing | answered | declined | ended
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  acked INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS kv (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS agent_commands (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',   -- pending | sent | done
  output TEXT,
  created_at INTEGER NOT NULL,
  done_at INTEGER
);
CREATE TABLE IF NOT EXISTS device_logs (
  at INTEGER NOT NULL,
  text TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS call_log (
  id TEXT PRIMARY KEY,
  contact_id TEXT,
  contact_name TEXT,
  direction TEXT NOT NULL,
  status TEXT NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- Things the assistant remembers about him and his family (remember / forget tools).
CREATE TABLE IF NOT EXISTS memory (
  id TEXT PRIMARY KEY,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- What the assistant told the family (notify_family tool).
CREATE TABLE IF NOT EXISTS alerts (
  id TEXT PRIMARY KEY,
  level TEXT NOT NULL,          -- info | concern | urgent
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Recent conversation turns, kept by the hub so an app update or restart never loses the context.
CREATE TABLE IF NOT EXISTS conversation (
  at INTEGER NOT NULL,
  role TEXT NOT NULL,           -- user | assistant
  text TEXT NOT NULL
);

-- Mini-apps the assistant creates on request (lists, trackers, counters, notes). data = JSON state.
CREATE TABLE IF NOT EXISTS mini_apps (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,            -- list | tracker | counter | note
  description TEXT,
  unit TEXT,
  data TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
