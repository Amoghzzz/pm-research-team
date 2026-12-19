import { config } from 'dotenv';
import { callAgent } from './llm.js';
import type { TraceEntry } from './state.js';
import { webSearch } from './tools/search.js';

config({ path: '.env.local', quiet: true });

/**
 * npm run check - confirms the Gemini key, the Tavily key, and the search -> read -> answer pattern
 * the researchers will use.
 */
const trace: TraceEntry[] = [];

const plain = await callAgent({ agent: 'check:plain', prompt: 'Reply with the single word: ready', thinking: 'minimal', trace });
console.log(`Gemini: "${plain.text.trim()}" from ${plain.model}`);

try {
  const results = await webSearch('RBI repo rate latest decision', { agent: 'check:search', trace, maxResults: 3 });
  console.log(`Tavily: ${results.length} results`);
  results.forEach((r) => console.log(` - ${r.title} ${r.url}`));

  const sources = results.map((r, i) => `[${i + 1}] ${r.title} (${r.url})\n${r.content}`).join('\n\n');
  const answer = await callAgent({
    agent: 'check:answer',
    prompt: `Using only these search results, state the latest RBI repo rate and when it was set, in one sentence, citing [n].\n\n${sources}`,
    trace,
  });
  console.log(`Answer from results: ${answer.text.trim()}`);
} catch (err) {
  console.log(`Search check failed: ${(err as Error).message}`);
}

console.log('\nTrace:');
for (const t of trace) console.log(` ${t.agent} | ${t.model} | ${(t.ms / 1000).toFixed(1)}s | ${t.ok ? 'ok' : 'failed: ' + t.error}`);
