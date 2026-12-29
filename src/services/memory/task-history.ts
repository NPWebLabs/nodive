import type { Timing, Usage } from '../../shared/types/index.ts';
import type { Db } from './database.ts';

/** Task history and the audit log of every action. Off means nothing is written. */
export class TaskHistory {
  constructor(private db: Db, private enabled: () => boolean) {}
  start(request: string, model: string): number {
    if (!this.enabled()) return 0;
    return Number(this.db.prepare(`INSERT INTO tasks (request, status, model, started) VALUES (?, 'working', ?, ?)`).run(request, model, Date.now()).lastInsertRowid);
  }
  extend(id: number, text: string) { if (id) this.db.prepare(`UPDATE tasks SET request = request || char(10) || ? WHERE id = ?`).run(text, id); }
  action(id: number, label: string, app: string, ok: boolean, note = '', who: 'nodive' | 'user' = 'nodive') {
    if (!id) return;
    this.db.prepare('INSERT INTO actions (task_id, at, label, app, ok, note, who) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, Date.now(), label, app, ok ? 1 : 0, note.slice(0, 300), who);
    if (app) this.db.prepare('INSERT INTO apps VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET last_used = excluded.last_used').run(app, Date.now());
  }
  finish(id: number, status: string, summary: string, u: Usage, t: Timing, evidence = '') {
    if (id) this.db.prepare('UPDATE tasks SET status = ?, summary = ?, ended = ?, input_tokens = ?, output_tokens = ?, first_ms = ?, look_ms = ?, act_ms = ?, action_count = ?, total_ms = ?, recovered = ?, evidence = ? WHERE id = ?').run(status, summary.slice(0, 2000), Date.now(), u.input, u.output, Math.round(t.first), Math.round(t.look), Math.round(t.act), t.actions, Math.round(t.total), t.recovered, evidence.slice(0, 600), id);
  }
  list() { return this.db.prepare('SELECT t.*, (SELECT count(*) FROM actions a WHERE a.task_id = t.id) AS actions FROM tasks t ORDER BY id DESC LIMIT 100').all(); }
  actions(id: number) { return this.db.prepare('SELECT at, label, app, ok, note, who FROM actions WHERE task_id = ? ORDER BY id').all(id); }
  recentApps(): string[] { return this.db.prepare('SELECT name FROM apps ORDER BY last_used DESC LIMIT 8').all().map(r => String(r.name)); }
  usage() { return this.db.prepare('SELECT coalesce(sum(input_tokens),0) AS input, coalesce(sum(output_tokens),0) AS output, count(*) AS tasks FROM tasks').get(); }
  /** What was really measured over the last 50 finished tasks. */
  speed() {
    const rows = this.db.prepare(`SELECT status, first_ms, look_ms, act_ms, action_count, total_ms, recovered FROM tasks WHERE status IN ('done','failed','stopped') AND total_ms > 0 ORDER BY id DESC LIMIT 50`).all() as any[];
    const mid = (v: number[]) => { const s = v.filter(n => n > 0).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; }, ended = rows.filter(r => r.status !== 'stopped');
    return { tasks: rows.length, first: mid(rows.map(r => r.first_ms)), look: mid(rows.map(r => r.look_ms)), action: mid(rows.map(r => r.action_count ? r.act_ms / r.action_count : 0)), total: mid(rows.map(r => r.total_ms)), success: ended.length ? Math.round(ended.filter(r => r.status === 'done').length / ended.length * 100) : 0, recovered: rows.reduce((n, r) => n + r.recovered, 0) };
  }
  /** The latest tasks beside the same number before them, to see whether it is getting better. Null until there are enough to compare. */
  progress(span = 20, least = 5) {
    const rows = this.db.prepare(`SELECT t.status, count(a.id) AS steps, sum(a.ok = 0) AS missed FROM tasks t JOIN actions a ON a.task_id = t.id AND a.who = 'nodive' WHERE t.status IN ('done','failed') GROUP BY t.id ORDER BY t.id DESC LIMIT ?`).all(span * 2) as any[];
    const n = Math.min(span, Math.floor(rows.length / 2)); if (n < least) return null;
    const sum = (r: any[]) => ({ finished: Math.round(r.filter(x => x.status === 'done').length / n * 100), missed: Math.round(r.reduce((k, x) => k + x.missed, 0) / r.reduce((k, x) => k + x.steps, 0) * 100) });
    return { tasks: n, now: sum(rows.slice(0, n)), before: sum(rows.slice(n, n * 2)) };
  }
  clear() { this.db.exec('DELETE FROM actions; DELETE FROM tasks; DELETE FROM apps; VACUUM;'); }
}
