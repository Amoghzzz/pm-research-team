import type { TraceEntry } from './state.js';

/**
 * What the team is doing right now: every model call and web search that has started but not finished.
 * The trace only records a call once it ends; this is what lets the web app show "the market researcher is
 * searching for X" or "the critic has been thinking for 6 s" while it happens.
 * Calls belong to a run through the run's trace array, which every agent call already carries.
 */
export interface LiveCall {
  id: number;
  agent: string;
  model: string; // 'waiting' while queued behind the rate limit, 'retrying' while it waits after an error
  kind: 'think' | 'search';
  detail?: string; // a search's query
  startedAt: number;
}

const calls = new Map<number, LiveCall & { trace: TraceEntry[] }>();
let next = 0;

export function begin(c: Omit<LiveCall, 'id'> & { trace: TraceEntry[] }): LiveCall {
  const call = { ...c, id: ++next };
  calls.set(call.id, call);
  return call;
}

export function end(call: LiveCall): void {
  calls.delete(call.id);
}

export function liveFor(trace: TraceEntry[] | undefined): LiveCall[] {
  if (!trace) return [];
  return [...calls.values()].filter((c) => c.trace === trace).map(({ trace: _t, ...c }) => c);
}
