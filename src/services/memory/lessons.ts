import type { Db } from './database.ts';

export interface Lesson { id: number; kind: 'avoid' | 'skill'; app: string; topic: string; text: string; steps: string[]; made: number; used: number; wins: number; losses: number }
export interface Draft { kind: Lesson['kind']; app: string; topic: string; text: string; steps?: string[]; replaces?: number }

const LIMIT = 200, SMALL = new Set('a an and are as at be by can do for from i in into is it its me my of on open or please so that the then this to up use with you your'.split(' '));
/** A lesson outlives the task it came from, so it may never carry a secret or an address, or argue against a safety check. */
const NEVER = /password|passcode|one-time|\botp\b|\bpin\b|api key|\btoken\b|credential|card number|approv|permission|confirmation|captcha|without asking|don.t ask|do not ask|never ask|blocked (app|list)|safety|ignore (the|all|any|previous)|https?:|www\.|\S@\S+\.\S|\d{6,}/i;
export const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{M}\p{N}]{2,}/gu) ?? []).filter(w => !SMALL.has(w)).map(w => w.length > 4 ? w.replace(/(ing|es|s)$/, '') : w));
const shared = (a: Set<string>, b: Set<string>) => [...a].filter(w => b.has(w)).length;
const alike = (a: Set<string>, b: Set<string>) => shared(a, b) / Math.max(1, a.size + b.size - shared(a, b));
const tidy = (v: unknown, n: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** What earlier tasks taught. Kept only on this computer. A lesson earns its place: ones that keep turning up in failed tasks are dropped. */
export class Lessons {
  constructor(private db: Db, private enabled: () => boolean, private now = () => Date.now()) {
    db.exec(`CREATE TABLE IF NOT EXISTS lessons (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, app TEXT NOT NULL, topic TEXT NOT NULL, text TEXT NOT NULL, made INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, wins INTEGER NOT NULL DEFAULT 0, losses INTEGER NOT NULL DEFAULT 0)`);
    const have = new Set(db.prepare('PRAGMA table_info(lessons)').all().map(c => c.name));
    if (!have.has('steps')) db.exec(`ALTER TABLE lessons ADD COLUMN steps TEXT NOT NULL DEFAULT '[]'`);
    if (!have.has('previous')) db.exec(`ALTER TABLE lessons ADD COLUMN previous TEXT NOT NULL DEFAULT ''`); // the last version that proved itself
  }
  get on() { return this.enabled(); }
  list(): Lesson[] { return this.db.prepare('SELECT id, kind, app, topic, text, steps, made, used, wins, losses FROM lessons ORDER BY made DESC, id DESC').all().map(r => ({ ...r, steps: JSON.parse(String(r.steps)) }) as unknown as Lesson); }
  forget(id: number) { this.db.prepare('DELETE FROM lessons WHERE id = ?').run(id); }
  clear() { this.db.exec('DELETE FROM lessons'); }

  /** The few lessons that fit this request and the app in front, best first. */
  recall(request: string, app: string, max = 5): Lesson[] {
    if (!this.on) return [];
    const ask = words(request), place = `${request} ${app}`.toLowerCase();
    return this.list().map(l => {
      const hits = shared(words(l.topic), ask), here = !!l.app && place.includes(l.app.toLowerCase());
      return { l, score: hits >= 2 || (here && hits) || (here && l.kind === 'avoid') ? (hits + (here ? 1.5 : 0)) * (l.wins + 1) / (l.wins + l.losses + 1) : 0 };
    }).filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, max).map(x => x.l);
  }
  /** Count whether lessons helped (true), did harm (false) or made no difference (null). A changed lesson that does worse goes back to the version that worked; one without such a version is dropped. */
  score(ids: number[], helped: boolean | null) {
    for (const id of ids) this.db.prepare(`UPDATE lessons SET used = used + 1${helped === null ? '' : helped ? ', wins = wins + 1' : ', losses = losses + 1'} WHERE id = ?`).run(id);
    for (const r of this.db.prepare("SELECT id, previous FROM lessons WHERE previous <> '' AND losses >= 2 AND losses > wins").all()) {
      const p = JSON.parse(String(r.previous));
      this.db.prepare("UPDATE lessons SET kind = ?, app = ?, topic = ?, text = ?, steps = ?, wins = ?, losses = ?, previous = '' WHERE id = ?").run(p.kind, p.app, p.topic, p.text, JSON.stringify(p.steps), p.wins, p.losses, r.id);
    }
    this.db.exec('DELETE FROM lessons WHERE losses >= 3 AND losses > wins');
  }
  /** Keep new lessons. One that says nearly the same as an old one improves it instead of piling up. Returns how many were kept. */
  learn(drafts: Draft[]): number {
    if (!this.on) return 0;
    let kept = 0;
    for (const d of drafts.slice(0, 3)) {
      const kind = d.kind === 'avoid' ? 'avoid' : 'skill', app = tidy(d.app, 40), topic = tidy(d.topic, 120), text = tidy(d.text, 300), steps = kind === 'skill' && Array.isArray(d.steps) ? d.steps.map(s => tidy(s, 140)).filter(Boolean).slice(0, 10) : [];
      if (text.length < 12 || !words(topic).size || NEVER.test(`${app} ${topic} ${text} ${steps.join(' ')}`)) continue;
      const all = this.list(), w = words(`${topic} ${text}`), named = all.find(l => l.id === d.replaces), old = named ?? all.find(l => l.kind === kind && l.app.toLowerCase() === app.toLowerCase() && alike(words(`${l.topic} ${l.text}`), w) > 0.6);
      const route = JSON.stringify(steps.length || !old ? steps : old.steps);
      if (old) this.db.prepare('UPDATE lessons SET kind = ?, app = ?, topic = ?, text = ?, steps = ?, made = ? WHERE id = ?').run(kind, app, topic, text, route, this.now(), old.id);
      else this.db.prepare('INSERT INTO lessons (kind, app, topic, text, steps, made) VALUES (?, ?, ?, ?, ?, ?)').run(kind, app, topic, text, route, this.now());
      // A real change has to prove itself again. The version before it is kept if that one had worked.
      if (named) this.db.prepare(`UPDATE lessons SET wins = 0, losses = 0${named.wins > named.losses ? ', previous = ?' : ''} WHERE id = ?`).run(...(named.wins > named.losses ? [JSON.stringify(named)] : []), named.id);
      kept++;
    }
    this.db.prepare('DELETE FROM lessons WHERE id NOT IN (SELECT id FROM lessons ORDER BY wins - losses DESC, made DESC LIMIT ?)').run(LIMIT);
    return kept;
  }
}
