import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { Source, TraceEntry } from './state.js';
import { begin, end } from './live.js';
import { isOut, LimitError, markOut, nextDailyReset, outUntil } from './limits.js';
import { apiKey, keyScope, usingOwnKeys } from './keys.js';

/**
 * The one place agents talk to Gemini. It handles:
 *  - a fallback chain of models (free-tier quotas are per model),
 *  - retries with waits on 429 (rate limit) and 5xx (overloaded),
 *  - a limit on how many calls run at once and a minimum gap between calls,
 *  - a time limit on every call (CALL_TIMEOUT_MS, default 150 s) and on each agent's whole attempt including
 *    retries (AGENT_BUDGET_MS, default 8 min), so one hung request can't stall a run,
 *  - optional Google Search grounding, returning the source links Gemini used,
 *  - a trace line for every call (agent, model, time, tokens, searches, success).
 */

export const MODELS = {
  // Free tier: Flash has a small daily allowance, Flash-Lite a much larger one.
  // (2.5 models are closed to new accounts; Gemini's own search grounding has no free allowance on 3.x,
  //  so web search goes through src/tools/search.ts instead.)
  // 'groq:' entries go to Groq (a different company), used when GROQ_API_KEY is set: a backup for Gemini outages.
  flash: ['gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash', 'groq:openai/gpt-oss-120b'],
  lite: ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash', 'groq:openai/gpt-oss-120b'],
};
export type Tier = keyof typeof MODELS;

export interface AgentCall {
  agent: string; // name shown in the trace, e.g. "researcher:market"
  prompt: string;
  tier?: Tier; // default 'lite'
  models?: string[]; // overrides the tier's model chain
  search?: boolean; // turn on Google Search grounding
  json?: boolean; // ask for JSON only (not allowed together with search on most models; see below)
  thinking?: 'minimal' | 'low' | 'medium';
  trace: TraceEntry[]; // the run's trace; a line is pushed for every attempt
}

export interface AgentResult {
  text: string;
  model: string;
  sources: Source[]; // from search grounding; empty when search is off
}

// Waits before each round through the model chain. Overload (503) spikes often last a minute or more.
const WAITS_MS = [0, 10_000, 30_000, 60_000];
const callTimeout = () => Number(process.env.CALL_TIMEOUT_MS || 150_000);
const agentBudget = () => Number(process.env.AGENT_BUDGET_MS || 480_000);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

// the server's own client is kept; a visitor's key (src/keys.ts) gets a fresh client per call, so nothing holds on to it
let serverClient: GoogleGenAI | undefined;
function ai(): GoogleGenAI {
  const key = apiKey('gemini');
  if (!key) throw new Error('GEMINI_API_KEY is missing. Copy .env.example to .env.local and add your key.');
  if (usingOwnKeys()) return new GoogleGenAI({ apiKey: key });
  return (serverClient ??= new GoogleGenAI({ apiKey: key }));
}

// ---------------------------------------------------------------- concurrency limit + call gap

let running = 0;
let lastCallAt = 0;
const queue: (() => void)[] = [];

async function acquire(): Promise<void> {
  const max = Math.max(1, Number(process.env.MAX_PARALLEL || 2));
  if (running >= max) await new Promise<void>((r) => queue.push(r));
  running++;
  const gap = Number(process.env.CALL_GAP_MS || 1500);
  const wait = lastCallAt + gap - Date.now();
  lastCallAt = Math.max(Date.now(), lastCallAt + gap);
  if (wait > 0) await sleep(wait);
}

function release(): void {
  running--;
  queue.shift()?.();
}

// ---------------------------------------------------------------- Groq's per-minute token allowance
//
// Groq (the second company's model, used for the fact-check and the critic) allows few tokens a minute on its
// free tier (GROQ_TPM, default 8000), shared by every run on the same key. Calls are paced to fit it; each run
// may wait up to GROQ_WAIT_BUDGET_MS in total per checker (default 2 minutes for the fact-check, 2 for the critic). Past that, or for a request too big to fit
// at all, the call goes to the next model in its chain (Gemini), and the page shows how many claims each checked.

const groqTpm = () => Number(process.env.GROQ_TPM || 8000);
const groqWaitBudget = () => Number(process.env.GROQ_WAIT_BUDGET_MS || 120_000);
const groqLog = new Map<string, { at: number; tokens: number }[]>(); // per key: when each call started and its tokens
// per run (its trace) and per checker (fact-check, critic): time already spent waiting for Groq. Separate budgets,
// so a long fact-check can't use up the critic's turn on the other company's model.
const groqWaited = new WeakMap<TraceEntry[], Map<string, number>>();
const waitedFor = (call: AgentCall) => {
  let m = groqWaited.get(call.trace);
  if (!m) groqWaited.set(call.trace, (m = new Map()));
  return { m, key: call.agent.split(':')[0] };
};
const WINDOW = 60_000;

/** Rough token count of a call: prompt characters / 4, plus room for the answer. */
export const estimateTokens = (prompt: string) => Math.ceil(prompt.length / 4) + 1500;

/**
 * When a Groq call of `need` tokens can start without going over the per-minute allowance, counting every call
 * within a minute either side of it. Returns null if it can never fit. Pure, so it can be tested.
 */
export function groqStartTime(log: { at: number; tokens: number }[], need: number, now: number, limit: number): number | null {
  if (need > limit) return null;
  const load = (t: number) => log.reduce((n, e) => n + (Math.abs(e.at - t) < WINDOW ? e.tokens : 0), 0);
  const candidates = [now, ...log.map((e) => e.at + WINDOW)].filter((t) => t >= now).sort((a, b) => a - b);
  for (const t of candidates) if (load(t) + need <= limit) return t;
  return null;
}

/** Books a Groq slot for this call, or says to skip Groq (too big, or the run's waiting budget is spent). */
function bookGroq(call: AgentCall): { waitMs: number; entry: { at: number; tokens: number } } | null {
  const scope = keyScope('groq');
  const now = Date.now();
  const log = (groqLog.get(scope) ?? []).filter((e) => e.at > now - 2 * WINDOW);
  groqLog.set(scope, log);
  const limit = Math.floor(groqTpm() * 0.9); // a margin: our token estimate is rough
  const start = groqStartTime(log, estimateTokens(call.prompt), now, limit);
  if (start == null) return null;
  const waitMs = start - now;
  const w = waitedFor(call);
  if (waitMs > groqWaitBudget() - (w.m.get(w.key) ?? 0)) return null;
  const entry = { at: start, tokens: estimateTokens(call.prompt) };
  log.push(entry); // booked at once (no await in between), so parallel calls queue behind each other
  if (waitMs > 0) w.m.set(w.key, (w.m.get(w.key) ?? 0) + waitMs);
  return { waitMs, entry };
}

// ---------------------------------------------------------------- errors

function classify(err: unknown): 'quota-daily' | 'retry' | 'fatal' {
  const msg = err instanceof Error ? err.message : String(err);
  if (/\b429\b|RESOURCE_EXHAUSTED|quota|rate.?limit/i.test(msg)) return /per ?day|daily|\bTPD\b|\bRPD\b/i.test(msg) ? 'quota-daily' : 'retry';
  if (/\b5\d\d\b|UNAVAILABLE|overloaded|INTERNAL|fetch failed|ECONNRESET|timeout|timed out|aborted|AbortError/i.test(msg)) return 'retry';
  return 'fatal';
}

// ---------------------------------------------------------------- the call

/** The Gemini models in a chain are all used up for today, and no working Groq backup is left: the run must pause. */
function allOut(models: string[], call: AgentCall): boolean {
  const gemini = models.filter((m) => !m.startsWith('groq:'));
  if (!gemini.length || !gemini.every((m) => isOut(m))) return false;
  return models.filter((m) => m.startsWith('groq:')).every((m) => isOut(m) || call.search || !apiKey('groq'));
}
const outError = (models: string[]) => new LimitError('gemini', outUntil(models.filter((m) => !m.startsWith('groq:'))) ?? nextDailyReset().toISOString());

export async function callAgent(call: AgentCall): Promise<AgentResult> {
  const models = call.models ?? MODELS[call.tier ?? 'lite'];
  // every model is known to be used up for today: don't spend minutes trying each one
  if (allOut(models, call)) throw outError(models);
  const skipped = new Set<string>();
  let lastError: unknown;
  const deadline = Date.now() + agentBudget();

  for (const wait of WAITS_MS) {
    if (Date.now() + wait > deadline) {
      lastError = new Error(`${call.agent}: gave up after ${Math.round(agentBudget() / 60000)} minutes of failed attempts (last error: ${lastError instanceof Error ? lastError.message : 'none'})`);
      break;
    }
    if (wait) {
      // shown on the agent board as "retrying", so a wait after an error doesn't look like a frozen team
      const pause = begin({ agent: call.agent, model: 'retrying', kind: 'think', startedAt: Date.now(), trace: call.trace });
      await sleep(wait + Math.floor(Math.random() * 3000)); // jitter so parallel agents don't retry in lockstep
      end(pause);
    }
    for (const model of models) {
      if (skipped.has(model)) continue;
      if (isOut(model)) {
        skipped.add(model); // used up for today (remembered across calls and restarts)
        continue;
      }
      if (Date.now() > deadline) break;
      if (model.startsWith('groq:') && (call.search || !apiKey('groq'))) {
        skipped.add(model); // no key, or the call needs Gemini's own search
        continue;
      }
      // Groq: wait for room in its per-minute allowance, within this run's waiting budget; else use the next model
      let groqSlot: ReturnType<typeof bookGroq> = null;
      if (model.startsWith('groq:')) {
        groqSlot = bookGroq(call);
        if (!groqSlot) {
          skipped.add(model);
          continue;
        }
        if (groqSlot.waitMs > 0) {
          const hold = begin({ agent: call.agent, model: 'waiting', kind: 'think', startedAt: Date.now(), trace: call.trace });
          await sleep(groqSlot.waitMs);
          end(hold);
        }
      }
      const started = Date.now();
      const live = begin({ agent: call.agent, model: 'waiting', kind: 'think', startedAt: started, trace: call.trace });
      await acquire();
      live.model = model;
      live.startedAt = Date.now();
      try {
        if (model.startsWith('groq:')) {
          const g = await groqChat(model.slice(5), call, AbortSignal.timeout(callTimeout()));
          if (groqSlot) groqSlot.entry.tokens = Math.max(1, g.inputTokens + g.outputTokens); // the real count, for later calls
          call.trace.push({
            agent: call.agent,
            model,
            startedAt: new Date(started).toISOString(),
            ms: Date.now() - started,
            inputTokens: g.inputTokens,
            outputTokens: g.outputTokens,
            searchQueries: 0,
            ok: true,
          });
          if (!g.text.trim()) throw new Error(`${model} returned an empty answer`);
          return { text: g.text, model, sources: [] };
        }
        const res = await ai().models.generateContent({
          model,
          contents: call.prompt,
          config: {
            abortSignal: AbortSignal.timeout(callTimeout()),
            temperature: 0.2,
            maxOutputTokens: 16384,
            // thinkingLevel is a Gemini 3 setting; 2.5 models use their defaults.
            ...(model.startsWith('gemini-3') ? { thinkingConfig: { thinkingLevel: toLevel(call.thinking ?? 'low') } } : {}),
            ...(call.search ? { tools: [{ googleSearch: {} }] } : {}),
            // JSON mode and search grounding usually can't be combined, so with search on we ask for JSON in the prompt instead.
            ...(call.json && !call.search ? { responseMimeType: 'application/json' } : {}),
          },
        });
        const meta = res.candidates?.[0]?.groundingMetadata;
        const sources: Source[] = (meta?.groundingChunks ?? [])
          .map((c) => ({ url: c.web?.uri ?? '', title: c.web?.title }))
          .filter((s) => s.url);
        call.trace.push({
          agent: call.agent,
          model,
          startedAt: new Date(started).toISOString(),
          ms: Date.now() - started,
          inputTokens: res.usageMetadata?.promptTokenCount ?? 0,
          outputTokens: (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0),
          searchQueries: meta?.webSearchQueries?.length ?? 0,
          ok: true,
        });
        const text = res.text ?? '';
        if (!text.trim()) throw new Error(`${model} returned an empty answer`);
        return { text, model, sources };
      } catch (err) {
        lastError = err;
        const kind = classify(err);
        call.trace.push({
          agent: call.agent,
          model,
          startedAt: new Date(started).toISOString(),
          ms: Date.now() - started,
          inputTokens: 0,
          outputTokens: 0,
          searchQueries: 0,
          ok: false,
          error: (err instanceof Error ? err.message : String(err)).slice(0, 200),
        });
        if (kind === 'quota-daily') {
          // Groq's daily limits roll over the day, so check it again in an hour; Gemini's reset at midnight Pacific
          markOut(model, (err instanceof Error ? err.message : String(err)), model.startsWith('groq:') ? new Date(Date.now() + 3600_000) : nextDailyReset());
        }
        if (kind === 'quota-daily' || kind === 'fatal') skipped.add(model);
      } finally {
        end(live);
        release();
      }
    }
    if (models.every((m) => skipped.has(m))) break;
  }
  if (allOut(models, call)) throw outError(models);
  throw lastError instanceof Error ? lastError : new Error(`${call.agent}: every model failed`);
}

/** Groq speaks the OpenAI chat format. */
async function groqChat(model: string, call: AgentCall, signal: AbortSignal): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey('groq')}` },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 8192,
      messages: [
        ...(call.json ? [{ role: 'system', content: 'Reply with valid JSON only, no other text.' }] : []),
        { role: 'user', content: call.prompt },
      ],
    }),
  });
  if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 200)}`);
  const data = (await res.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  return {
    text: data.choices?.[0]?.message?.content ?? '',
    inputTokens: data.usage?.prompt_tokens ?? 0,
    outputTokens: data.usage?.completion_tokens ?? 0,
  };
}

function toLevel(l: 'minimal' | 'low' | 'medium'): ThinkingLevel {
  return l === 'minimal' ? ThinkingLevel.MINIMAL : l === 'medium' ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;
}

/** Reads JSON from a model answer, tolerating ```json fences or text around it. */
export function parseJsonLoose<T>(text: string): T {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const start = cleaned.search(/[\[{]/);
    const end = Math.max(cleaned.lastIndexOf('}'), cleaned.lastIndexOf(']'));
    if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1)) as T;
    throw new Error('The model answer could not be read as JSON.');
  }
}
