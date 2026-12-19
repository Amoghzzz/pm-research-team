import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { keyScope, usingOwnKeys } from './keys.js';

/**
 * Free-tier limits, so a used-up quota is handled before and during a run instead of failing it.
 *  - remembers which model (or Tavily) is used up and when it comes back, for the whole server;
 *  - counts runs a day (site-wide and per visitor) and Tavily searches a month, against caps set in .env.local;
 *  - says up front whether a new run can start, and why not.
 * Saved in runs/_limits.json, so a restart doesn't forget. A visitor's own keys (src/keys.ts) are tracked separately,
 * under a one-way tag of the key, and the site's caps and search count don't apply to them.
 *
 * Caps (all optional; unset = no cap, which is right on your own laptop):
 *   DAILY_RUNS=5          new runs a day on the server's keys
 *   RUNS_PER_VISITOR=1    new runs a day per visitor (browser cookie and IP address)
 *   MONTHLY_SEARCHES=1000 your Tavily plan's searches a month (default 1000, the free plan)
 *   RUN_SEARCH_RESERVE=25 searches a run may need; below this many left, no new run starts
 */

const FILE = path.resolve('runs', '_limits.json');
const TZ_QUOTA = 'America/Los_Angeles'; // Gemini's daily quotas reset at midnight US Pacific time

interface Store {
  out: Record<string, { until: string; why: string }>; // a model id or "tavily" -> when it comes back
  day: string; // the Pacific date the run counts are for
  runsToday: number;
  byVisitor: Record<string, number>;
  month: string; // the UTC month the search count is for
  searchesThisMonth: number;
}

const blank = (): Store => ({ out: {}, day: quotaDay(), runsToday: 0, byVisitor: {}, month: utcMonth(), searchesThisMonth: 0 });
let store: Store = load();

function load(): Store {
  try {
    return { ...blank(), ...JSON.parse(readFileSync(FILE, 'utf8')) };
  } catch {
    return blank();
  }
}
function persist(): void {
  try {
    mkdirSync(path.dirname(FILE), { recursive: true });
    writeFileSync(FILE, JSON.stringify(store, null, 2));
  } catch {
    // limits are a convenience: never let saving them break a run
  }
}

// ---------------------------------------------------------------- clocks

function quotaDay(at = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ_QUOTA }).format(at); // YYYY-MM-DD
}
function utcMonth(at = new Date()): string {
  return at.toISOString().slice(0, 7);
}
/** The next midnight in US Pacific time, as an instant. */
export function nextDailyReset(from = new Date()): Date {
  const today = quotaDay(from);
  let lo = from.getTime();
  let hi = lo + 26 * 3600_000;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (quotaDay(new Date(mid)) === today) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
}
/** The first day of next month (UTC). Tavily's free credits renew monthly; the exact day depends on the account. */
export function nextMonthlyReset(from = new Date()): Date {
  return new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
}

function roll(): void {
  let changed = false;
  if (store.day !== quotaDay()) {
    store.day = quotaDay();
    store.runsToday = 0;
    store.byVisitor = {};
    changed = true;
  }
  if (store.month !== utcMonth()) {
    store.month = utcMonth();
    store.searchesThisMonth = 0;
    changed = true;
  }
  for (const [k, v] of Object.entries(store.out)) {
    if (Date.parse(v.until) <= Date.now()) {
      delete store.out[k];
      changed = true;
    }
  }
  if (changed) persist();
}

// ---------------------------------------------------------------- used-up services

export type LimitService = 'gemini' | 'tavily';

/** Thrown when a run can't go on until a free limit resets. The run is paused, not failed. */
export class LimitError extends Error {
  constructor(public service: LimitService, public resetsAt: string) {
    const whose = usingOwnKeys() ? 'your own' : 'the';
    super(
      service === 'gemini'
        ? `LIMIT: the free daily limit on ${whose} Gemini key is used up. It resets at midnight US Pacific time; everything done so far is saved.`
        : `LIMIT: the monthly web-search allowance on ${whose} Tavily key is used up. It renews with the next monthly cycle; everything done so far is saved.`,
    );
    this.name = 'LimitError';
  }
}
export const isLimitError = (err: unknown): err is LimitError => err instanceof LimitError || (err instanceof Error && err.message.startsWith('LIMIT:'));

/** The entry name for a model or "tavily", for the keys in use right now (the server's, or a visitor's). */
const scoped = (key: string): string => {
  const s = keyScope(key === 'tavily' ? 'tavily' : 'gemini');
  return s ? `${s}|${key}` : key;
};

/** Marks a model (or "tavily") as used up until its reset, for the keys in use. */
export function markOut(key: string, why: string, until: Date): void {
  roll();
  store.out[scoped(key)] = { until: until.toISOString(), why: why.slice(0, 200) };
  persist();
}
export function isOut(key: string): boolean {
  roll();
  return !!store.out[scoped(key)];
}
export function outUntil(keys: string[]): string | undefined {
  roll();
  const t = keys.map((k) => store.out[scoped(k)]?.until).filter(Boolean) as string[];
  return t.length ? t.sort()[0] : undefined;
}

/** One Tavily search used on the server's key (a visitor's own key isn't counted). */
export function searchUsed(): void {
  if (usingOwnKeys()) return;
  roll();
  store.searchesThisMonth++;
  persist();
}

// ---------------------------------------------------------------- the run budget

const cap = (name: string): number | undefined => {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

export interface LimitStatus {
  canStart: boolean;
  reason?: 'models' | 'search' | 'daily-runs' | 'visitor-runs';
  message?: string;
  resetsAt?: string;
  runsLeftToday?: number; // only when DAILY_RUNS is set
  visitorRunsLeft?: number; // only when RUNS_PER_VISITOR is set
  searchesLeft: number;
}

/** Whether a new run can start now, and if not, why and until when. `geminiModels` are the models a run depends on. */
export function limitStatus(geminiModels: string[], visitorKeys: string[] = []): LimitStatus {
  roll();
  const monthly = cap('MONTHLY_SEARCHES') ?? 1000;
  const reserve = cap('RUN_SEARCH_RESERVE') ?? 25;
  const searchesLeft = Math.max(0, monthly - store.searchesThisMonth);
  const daily = cap('DAILY_RUNS');
  const perVisitor = cap('RUNS_PER_VISITOR');
  const runsLeftToday = daily != null ? Math.max(0, daily - store.runsToday) : undefined;
  const used = Math.max(0, ...visitorKeys.map((k) => store.byVisitor[k] ?? 0));
  const visitorRunsLeft = perVisitor != null ? Math.max(0, perVisitor - used) : undefined;
  const base = { searchesLeft, ...(runsLeftToday != null ? { runsLeftToday } : {}), ...(visitorRunsLeft != null ? { visitorRunsLeft } : {}) };
  const daily0 = nextDailyReset().toISOString();

  const own = usingOwnKeys();
  if (geminiModels.length && geminiModels.every((m) => isOut(m))) {
    return { ...base, canStart: false, reason: 'models', resetsAt: outUntil(geminiModels), message: own ? "Today's free limit on your Gemini key is used up." : "Today's free AI limit is used up." };
  }
  if (own) {
    // a visitor's own keys: the site's caps and search count don't apply
    if (isOut('tavily')) return { searchesLeft: 0, canStart: false, reason: 'search', resetsAt: outUntil(['tavily']), message: "This month's searches on your Tavily key are used up." };
    return { searchesLeft, canStart: true };
  }
  if (isOut('tavily') || searchesLeft < reserve) {
    return { ...base, canStart: false, reason: 'search', resetsAt: outUntil(['tavily']) ?? nextMonthlyReset().toISOString(), message: "This month's free web searches are used up." };
  }
  if (runsLeftToday === 0) return { ...base, canStart: false, reason: 'daily-runs', resetsAt: daily0, message: "Today's free runs are used up." };
  if (visitorRunsLeft === 0) return { ...base, canStart: false, reason: 'visitor-runs', resetsAt: daily0, message: "You've used today's free run." };
  return { ...base, canStart: true };
}

/** Counts one new run against today's budget. */
export function countRun(visitorKeys: string[]): void {
  roll();
  store.runsToday++;
  for (const k of visitorKeys) store.byVisitor[k] = (store.byVisitor[k] ?? 0) + 1;
  persist();
}
