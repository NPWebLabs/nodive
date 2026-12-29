import { safeStorage } from 'electron';
import type { Settings } from '../../shared/types/index.ts';
import { PROVIDERS, providerById } from '../../shared/constants/providers.ts';
import type { Db } from './database.ts';

export const DEFAULTS: Settings = {
  mode: 'drive', theme: 'auto',
  provider: 'claude', baseUrl: '', model: PROVIDERS[0].model, effort: 'low', vision: true, coordinates: 'auto', maxSteps: 60,
  instructions: '', appNotes: '', suggest: true, speed: 'normal', folders: 'Desktop, Documents, Downloads', startup: false, wakeWord: false, cancelShortcut: 'CommandOrControl+Shift+X', openShortcut: '', place: '', micId: '', focusVoice: 'near', removeNoise: true, micSensitivity: 'normal', view: 'screen', shareWindows: true, clickPause: 200, approval: 'sensitive', askStart: false, voiceStart: true, mayPointer: 'allow', mayApps: 'allow', mayWeb: 'allow', mayRead: 'allow', mayFiles: 'allow', blockedApps: '1Password, Bitwarden, KeePass, LastPass, Dashlane, Credential Manager, Keychain Access, Passwords',
  mouseSpeed: 5, monitor: '', shortcut: 'CommandOrControl+Shift+Space', overlay: true, follow: false, captionText: '', captionBg: '',
  speakReplies: true, voice: '', voiceRate: 1.1, earlyStart: true, stt: 'offline', sttUrl: 'https://api.openai.com/v1', sttModel: 'gpt-4o-mini-transcribe', sttLanguage: '',
  saveHistory: true, learn: true, saveTypedText: false, onboarded: false,
};

const PERMIT = ['allow', 'ask', 'off'];
const CHOICES: Record<string, string[]> = { mayPointer: PERMIT, mayApps: PERMIT, mayWeb: PERMIT, mayRead: PERMIT, mayFiles: PERMIT, focusVoice: ['off', 'near', 'me'], micSensitivity: ['low', 'normal', 'high'], view: ['screen', 'window'], mode: ['preview', 'guide', 'background', 'drive'], theme: ['auto', 'light', 'dark'], speed: ['safe', 'normal', 'fast', 'custom'], approval: ['sensitive', 'every'], stt: ['offline', 'cloud'] };

/** Speed presets. None of them turns an approval off. */
export const SPEEDS: Record<string, Partial<Settings>> = {
  safe: { mouseSpeed: 3, clickPause: 700, approval: 'every' }, normal: { mouseSpeed: 5, clickPause: 200, approval: 'sensitive' }, fast: { mouseSpeed: 10, clickPause: 0, approval: 'sensitive' },
};

/** Settings and encrypted API keys. Keys are only ever returned to the main process. */
export class Preferences {
  private cache: Settings;
  constructor(private db: Db) {
    const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[];
    this.cache = { ...DEFAULTS };
    for (const r of rows) this.merge({ [r.key]: JSON.parse(r.value) });
  }
  get(): Settings { return this.cache; }

  /** Ignores unknown keys and wrong types, since values arrive from the renderer. */
  private merge(patch: Record<string, unknown>) {
    const ok: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(patch)) if (Object.hasOwn(DEFAULTS, k) && typeof v === typeof (DEFAULTS as any)[k] && (typeof v !== 'number' || Number.isFinite(v)) && (!CHOICES[k] || CHOICES[k].includes(v as string))) ok[k] = v;
    this.cache = { ...this.cache, ...ok };
    this.cache.mouseSpeed = Math.min(10, Math.max(1, this.cache.mouseSpeed));
    this.cache.clickPause = Math.min(2000, Math.max(0, this.cache.clickPause));
    this.cache.maxSteps = Math.min(500, Math.max(1, Math.round(this.cache.maxSteps)));
    return ok;
  }
  set(patch: Record<string, unknown>): Settings {
    const st = this.db.prepare('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    for (const k of Object.keys(this.merge(patch))) st.run(k, JSON.stringify((this.cache as any)[k]));
    return this.cache;
  }

  setKey(id: string, key: string) {
    if (!key) { this.db.prepare('DELETE FROM secrets WHERE id = ?').run(id); return; }
    if (!safeStorage.isEncryptionAvailable()) throw new Error('This system has no secure storage, so the key was not saved. Set it as an environment variable instead.');
    this.db.prepare('INSERT INTO secrets VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET value = excluded.value').run(id, safeStorage.encryptString(key));
  }
  key(id: string): string {
    const row = this.db.prepare('SELECT value FROM secrets WHERE id = ?').get(id) as { value: Uint8Array } | undefined;
    if (row) try { return safeStorage.decryptString(Buffer.from(row.value)); } catch { return ''; }
    return process.env[providerById(id).id === id ? providerById(id).env ?? '' : ''] ?? '';
  }
  /** The learned voice, encrypted like a key. It is never sent anywhere. */
  voiceprint(): number[] | null { try { const v = JSON.parse(this.key('voiceprint')); return Array.isArray(v) && v.length > 50 ? v.map(Number) : null; } catch { return null; } }
  hasKeys(): Record<string, boolean> { return Object.fromEntries([...PROVIDERS.map(p => p.id), 'stt', 'voiceprint'].map(id => [id, !!this.key(id)])); }
}
