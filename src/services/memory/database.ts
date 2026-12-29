import { DatabaseSync } from 'node:sqlite';

export function openDatabase(file: string) {
  const db = new DatabaseSync(file);
  db.exec(`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS secrets (id TEXT PRIMARY KEY, value BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY, request TEXT NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', model TEXT NOT NULL, started INTEGER NOT NULL, ended INTEGER, input_tokens INTEGER NOT NULL DEFAULT 0, output_tokens INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY, task_id INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE, at INTEGER NOT NULL, label TEXT NOT NULL, app TEXT NOT NULL, ok INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS apps (name TEXT PRIMARY KEY, last_used INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS actions_task ON actions(task_id);`);
  const have = new Set(db.prepare('PRAGMA table_info(tasks)').all().map(c => c.name));
  for (const c of ['first_ms', 'look_ms', 'act_ms', 'action_count', 'total_ms', 'recovered']) if (!have.has(c)) db.exec(`ALTER TABLE tasks ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);
  if (!db.prepare('PRAGMA table_info(actions)').all().some(c => c.name === 'who')) db.exec(`ALTER TABLE actions ADD COLUMN who TEXT NOT NULL DEFAULT 'nodive'`);
  if (!have.has('evidence')) db.exec(`ALTER TABLE tasks ADD COLUMN evidence TEXT NOT NULL DEFAULT ''`);
  return db;
}
export interface Unfinished { request: string; done: string[] }
/** Mark tasks cut off by a crash or shutdown, and return the latest one from the past day, with the steps it had finished, so it can be offered again. */
export function takeInterrupted(db: Db): Unfinished | null {
  const row = db.prepare(`SELECT id, request FROM tasks WHERE status = 'working' AND started > ? ORDER BY id DESC LIMIT 1`).get(Date.now() - 86_400_000);
  db.exec(`UPDATE tasks SET status = 'interrupted', ended = started WHERE status = 'working'`);
  return row ? { request: String(row.request), done: db.prepare('SELECT label FROM actions WHERE task_id = ? AND ok = 1 ORDER BY id').all(row.id).map(a => String(a.label)) } : null;
}
export type Db = ReturnType<typeof openDatabase>;
