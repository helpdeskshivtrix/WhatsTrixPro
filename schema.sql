CREATE TABLE IF NOT EXISTS clients (
  client_id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  company_name TEXT NOT NULL,
  plan_notes TEXT DEFAULT 'Standard',
  quota_bytes INTEGER DEFAULT 5242880,
  status TEXT DEFAULT 'ACTIVE',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  role TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS chat_sync (
  client_id TEXT PRIMARY KEY,
  rooms_json TEXT NOT NULL,
  used_bytes INTEGER DEFAULT 0,
  updated_at INTEGER NOT NULL
);
