import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  guild_id TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  message_id TEXT,
  host_id TEXT NOT NULL,
  host_name TEXT NOT NULL,
  event_name TEXT NOT NULL,
  max_participants INTEGER,
  privacy_mode TEXT NOT NULL DEFAULT 'public',
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_events_status ON events(status);
CREATE INDEX IF NOT EXISTS idx_events_channel ON events(guild_id, channel_id);

CREATE TABLE IF NOT EXISTS participants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(event_id, user_id),
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_participants_event_status
  ON participants(event_id, status);

CREATE TABLE IF NOT EXISTS amida_draws (
  event_id TEXT PRIMARY KEY,
  lane_order_json TEXT NOT NULL,
  total_rows INTEGER NOT NULL,
  rungs_json TEXT NOT NULL,
  results_json TEXT NOT NULL,
  validation_json TEXT NOT NULL,
  is_single_cycle INTEGER NOT NULL CHECK (is_single_cycle IN (0, 1)),
  created_at TEXT NOT NULL,
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS draw_results (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_id TEXT NOT NULL,
  giver_user_id TEXT NOT NULL,
  giver_display_name TEXT NOT NULL,
  receiver_user_id TEXT NOT NULL,
  receiver_display_name TEXT NOT NULL,
  receiver_note TEXT NOT NULL DEFAULT '',
  start_lane INTEGER NOT NULL,
  end_lane INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(event_id, giver_user_id),
  UNIQUE(event_id, receiver_user_id),
  CHECK (giver_user_id <> receiver_user_id),
  FOREIGN KEY (event_id) REFERENCES events(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_draw_results_event ON draw_results(event_id);
`;

function ensureColumn(db, tableName, columnName, columnDefSql) {
  const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
  const exists = columns.some((col) => col.name === columnName);
  if (!exists) {
    db.exec(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${columnDefSql};`);
  }
}

/**
 * SQLiteデータベースを開き、テーブル・インデックスを初期化する。
 * dbPath に ':memory:' を指定するとテスト用インメモリDBとして動作する。
 */
export function initDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(dbPath);
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA foreign_keys = ON;');
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA synchronous = NORMAL;');
  }
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA_SQL);

  // 既存DBからの安全な自動マイグレーション
  ensureColumn(db, 'participants', 'note', "TEXT NOT NULL DEFAULT ''");
  ensureColumn(db, 'draw_results', 'receiver_note', "TEXT NOT NULL DEFAULT ''");

  return db;
}

/**
 * BEGIN IMMEDIATE による原子トランザクション実行ヘルパー
 */
export function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // 既にロールバック済みの場合は無視
    }
    throw err;
  }
}
