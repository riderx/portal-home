-- v2: Telegram-bridge contacts + call log (run once on existing DBs)
ALTER TABLE contacts ADD COLUMN channel TEXT NOT NULL DEFAULT 'web';
ALTER TABLE contacts ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS call_log (
  id TEXT PRIMARY KEY,
  contact_id TEXT,
  contact_name TEXT,
  direction TEXT NOT NULL,
  status TEXT NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

-- v3: archived family messages
ALTER TABLE photos ADD COLUMN archived_at INTEGER;
