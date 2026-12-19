import { createHash } from 'node:crypto';
import type { TraceEntry } from '../state.js';
import { begin, end } from '../live.js';
import { isOut, LimitError, markOut, nextMonthlyReset, outUntil, searchUsed } from '../limits.js';
import { apiKey } from '../keys.js';

/**
 * Web search tool, backed by Tavily (free plan: 1,000 searches a month, 1 credit per basic search).
 * Agents call this themselves, then decide which results to use. That's the agent "tool use" pattern,
 * instead of search being hidden inside one model call.
 */

export interface SearchResult {
  title: string;
  url: string;
  content: string; // a relevant extract from the page
  score: number; // Tavily's relevance score, 0-1
  published?: string; // publication date, when Tavily knows it
  retrievedAt: string; // when we fetched it: the snapshot a decision rests on
  hash: string; // sha-256 of the content, to tell later whether the page changed
}

export async function webSearch(
  query: string,
  opts: { agent: string; trace: TraceEntry[]; maxResults?: number },
): Promise<SearchResult[]> {
  const key = apiKey('tavily');
  if (!key) throw new Error('TAVILY_API_KEY is missing in .env.local. Get a free key at https://app.tavily.com');
  if (isOut('tavily')) throw new LimitError('tavily', outUntil(['tavily']) ?? nextMonthlyReset().toISOString());

  const started = Date.now();
  const entry: TraceEntry = {
    agent: opts.agent,
    model: 'tavily-search',
    startedAt: new Date(started).toISOString(),
    ms: 0,
    inputTokens: 0,
    outputTokens: 0,
    searchQueries: 1,
    ok: false,
  };
  const live = begin({ agent: opts.agent, model: 'tavily-search', kind: 'search', detail: query, startedAt: started, trace: opts.trace });
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(Number(process.env.SEARCH_TIMEOUT_MS || 30_000)),
      body: JSON.stringify({ query, search_depth: 'basic', max_results: opts.maxResults ?? 5 }),
    });
    if (!res.ok) {
      const text = (await res.text()).slice(0, 200);
      // 432/433: the plan's or the pay-as-you-go allowance is used up (429 is only a per-minute rate limit)
      if (res.status === 432 || res.status === 433 || /usage limit|plan limit|credits|exceeded your/i.test(text)) {
        markOut('tavily', `Tavily ${res.status}: ${text}`, nextMonthlyReset());
        throw new LimitError('tavily', nextMonthlyReset().toISOString());
      }
      throw new Error(`Tavily ${res.status}: ${text}`);
    }
    searchUsed();
    const data = (await res.json()) as { results?: (SearchResult & { published_date?: string })[] };
    entry.ok = true;
    const at = new Date().toISOString();
    return (data.results ?? []).map((r) => ({
      title: r.title,
      url: r.url,
      content: r.content,
      score: r.score,
      ...(r.published_date ? { published: String(r.published_date) } : {}),
      retrievedAt: at,
      hash: createHash('sha256').update(r.content ?? '').digest('hex').slice(0, 16),
    }));
  } catch (err) {
    entry.error = (err as Error).message.slice(0, 200);
    throw err;
  } finally {
    end(live);
    entry.ms = Date.now() - started;
    opts.trace.push(entry);
  }
}
