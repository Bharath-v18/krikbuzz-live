import fs from 'node:fs';

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan','admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS balls (
  match_id TEXT NOT NULL, seq INTEGER NOT NULL, game INTEGER NOT NULL, innings INTEGER NOT NULL,
  over_no INTEGER NOT NULL, data JSONB NOT NULL, commentary TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (match_id, seq));
CREATE INDEX IF NOT EXISTS balls_game ON balls (match_id, game, seq);
CREATE TABLE IF NOT EXISTS predictions (
  match_id TEXT NOT NULL, game INTEGER NOT NULL, innings INTEGER NOT NULL, over_no INTEGER NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id), bucket TEXT NOT NULL, points INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (match_id, game, innings, over_no, user_id));
CREATE TABLE IF NOT EXISTS chat (
  id SERIAL PRIMARY KEY, match_id TEXT NOT NULL, user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL, text TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS summaries (
  match_id TEXT NOT NULL, game INTEGER NOT NULL, innings INTEGER NOT NULL, data JSONB NOT NULL,
  PRIMARY KEY (match_id, game, innings));
CREATE TABLE IF NOT EXISTS push_subs (endpoint TEXT PRIMARY KEY, user_id INTEGER NOT NULL, sub JSONB NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- Hosted Postgres such as Supabase exposes tables over a public REST API unless row level
-- security is on. No policies are added: only this server (the table owner) can read them.
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE balls ENABLE ROW LEVEL SECURITY;
ALTER TABLE predictions ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat ENABLE ROW LEVEL SECURITY;
ALTER TABLE summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE push_subs ENABLE ROW LEVEL SECURITY;
ALTER TABLE settings ENABLE ROW LEVEL SECURITY;
`;

// One SQL dialect, two drivers: a real Postgres server, or PGlite (Postgres compiled to
// WebAssembly) so that local setup and tests need no database install.
export async function openDb({ databaseUrl, dataDir }) {
  let query, close;
  if (databaseUrl) {
    const { default: pg } = await import('pg');
    const pool = new pg.Pool({ connectionString: databaseUrl, max: 10 });
    pool.on('error', (e) => console.error('db pool:', e.message));
    query = async (sql, params) => (await pool.query(sql, params)).rows;
    close = () => pool.end();
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    if (dataDir !== 'memory') fs.mkdirSync(dataDir, { recursive: true });
    const lite = new PGlite(dataDir === 'memory' ? undefined : dataDir);
    query = async (sql, params) => (await lite.query(sql, params)).rows;
    close = () => lite.close();
  }
  for (const statement of schema.split(';')) if (statement.trim()) await query(statement);
  return { query, close };
}
