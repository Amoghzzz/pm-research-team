import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';

/**
 * Bring your own API keys. A visitor's keys travel with their run, in memory only:
 *  - every model call and search inside withKeys() uses them instead of the server's keys in .env.local;
 *  - they are never written to a run's state, trace, report or logs, and are gone when the server restarts;
 *  - free-limit tracking (src/limits.ts) is kept separately per key, and the site's daily run caps don't apply.
 */
export interface ApiKeys {
  gemini: string;
  tavily: string;
  groq?: string;
}
type KeyName = keyof ApiKeys;

const als = new AsyncLocalStorage<ApiKeys>();
const byRun = new Map<string, ApiKeys>(); // so later steps of a run (approve, spec, resume) keep using its keys

const ENV: Record<KeyName, string> = { gemini: 'GEMINI_API_KEY', tavily: 'TAVILY_API_KEY', groq: 'GROQ_API_KEY' };

/** Runs fn with these keys; everything it starts, including background work, uses them. No keys: the server's own. */
export function withKeys<T>(keys: ApiKeys | undefined, fn: () => T): T {
  return keys ? als.run(keys, fn) : fn();
}

/** The key to use right now. With own keys, a missing optional key (Groq) stays missing: it never falls back to the server's. */
export function apiKey(name: KeyName): string | undefined {
  const own = als.getStore();
  if (own) return own[name]?.trim() || undefined;
  return process.env[ENV[name]]?.trim() || undefined;
}

export const usingOwnKeys = (): boolean => !!als.getStore();

/** A short, one-way tag for a visitor's key, so limits can be tracked per key without storing the key. '' = the server's keys. */
export function keyScope(name: 'gemini' | 'tavily' | 'groq'): string {
  const own = als.getStore();
  return own ? `own:${createHash('sha256').update(own[name] ?? '').digest('hex').slice(0, 12)}` : '';
}

/** Checks the shape of keys sent by a browser. Returns undefined if none were sent; throws if they look wrong. */
export function parseKeys(raw: unknown): ApiKeys | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const clean = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const gemini = clean(r.gemini), tavily = clean(r.tavily), groq = clean(r.groq);
  if (!gemini && !tavily && !groq) return undefined;
  const ok = (v: string) => /^[\x21-\x7e]{10,300}$/.test(v);
  if (!ok(gemini)) throw new Error('Your Gemini API key looks incomplete. Copy it again from Google AI Studio.');
  if (!ok(tavily)) throw new Error('Your Tavily API key looks incomplete. Copy it again from app.tavily.com.');
  if (groq && !ok(groq)) throw new Error('Your Groq API key looks incomplete. Copy it again, or leave it empty.');
  return { gemini, tavily, ...(groq ? { groq } : {}) };
}

/** Removes the keys in use from text before it is saved anywhere (a safety net: error messages shouldn't contain them). */
export function scrubKeys(text: string): string {
  const own = als.getStore();
  if (!own) return text;
  let t = text;
  for (const k of [own.gemini, own.tavily, own.groq]) if (k && k.length >= 10) t = t.split(k).join('[key]');
  return t;
}

export const rememberRunKeys = (runId: string, keys: ApiKeys | undefined): void => {
  if (keys) byRun.set(runId, keys);
};
export const runKeys = (runId: string): ApiKeys | undefined => byRun.get(runId);
/** Drops the keys of every run that has stopped working; the browser sends them again with the visitor's next action. */
export function forgetIdleKeys(isActive: (runId: string) => boolean): void {
  for (const id of [...byRun.keys()]) if (!isActive(id)) byRun.delete(id);
}
