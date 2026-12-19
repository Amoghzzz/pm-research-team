/**
 * BENCHMARK - runs the team on ideas whose acceptable call is written down in advance (bench/ideas.json) and
 * scores how it did, so "does it work?" has a number, and a change to a prompt or a weight can be checked
 * against the last run instead of against a feeling.
 *
 *   npm run bench                       every idea, thorough runs, one after another
 *   npm run bench -- --quick            quick runs (2 researchers, no follow-up): cheaper, for a first look
 *   npm run bench -- --only qr-login,p2p-unlimited
 *   npm run bench -- --score <run ids>  re-score finished runs without running anything (ids comma-separated)
 *
 * Measured per idea: whether the call is one an experienced PM would accept, a false "Build it" (the costly
 * mistake), whether the must-catch issues surfaced, the evidence score, how many claims the fact-check rejected,
 * and time and model calls. Results go to bench/results/<date>.md and .json.
 *
 * Runs use your API quotas: a thorough run is ~30-40 model calls and ~20 searches. Start with --quick or --only.
 */
import { config } from 'dotenv';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadState, runTeam } from './orchestrator.js';
import { decide } from './scoring.js';
import { ALL_RESEARCHERS, indexFindings, type Recommendation, type RunState } from './state.js';

config({ path: '.env.local', quiet: true });

interface Idea { id: string; idea: string; market: string; expected: Recommendation[]; why: string; mustCatch: { label: string; pattern: string }[] }
interface Result {
  id: string;
  runId: string;
  call: Recommendation | 'failed';
  modelCall?: string;
  expected: Recommendation[];
  agree: boolean;
  falseBuild: boolean;
  caught: { label: string; hit: boolean }[];
  caseScore?: number;
  evidenceScore?: number;
  claims: number;
  rejected: number; // claims the fact-check found unsupported or off-topic
  minutes: number;
  calls: number;
  error?: string;
}

const LABEL: Record<string, string> = { pursue: 'Build it', investigate: 'Check first', drop: "Don't build", insufficient: 'Not enough evidence', failed: 'Run failed' };

/** Everything the brief says, as one block of text, for the must-catch patterns. */
function briefText(st: RunState): string {
  const s = st.synthesis;
  if (!s) return '';
  const byId = new Map(indexFindings(st).map((f) => [f.id, f.claim]));
  return [
    s.headline, s.bottomLine, s.verdictWhy, s.problem,
    ...(s.reasons ?? []).map((r) => r.text),
    ...(s.risks ?? []).map((r) => `${r.risk} ${r.why}`),
    ...(s.assumptions ?? []).map((a) => `${a.text} ${a.why}`),
    ...(s.competition?.players ?? []).map((p) => `${p.name} ${p.offers}`),
    ...s.segments.map((g) => `${g.name} ${g.why} ${g.rulesWhy ?? ''}`),
    ...s.keyFacts.map((k) => k.statement),
    ...s.gaps,
    ...(s.nextSteps ?? []).map((n) => n.action),
    // the claims the brief cites, since a must-catch fact may sit in a finding rather than the summary
    ...[...new Set([...(s.risks ?? []).flatMap((r) => r.findingIds), ...(s.reasons ?? []).flatMap((r) => r.findingIds), ...s.keyFacts.flatMap((k) => k.findingIds)])].map((id) => byId.get(id) ?? ''),
  ].join('\n');
}

export function score(idea: Idea, st: RunState, startedMs?: number): Result {
  const d = decide(st);
  const call: Result['call'] = d?.recommendation ?? 'failed';
  const text = briefText(st);
  const all = indexFindings(st);
  // time the agents actually worked: overlapping calls merged, and gaps (a pause, a resume days later) left out
  const spans = st.trace.map((t) => [Date.parse(t.startedAt), Date.parse(t.startedAt) + t.ms] as const).sort((a, b) => a[0] - b[0]);
  let active = 0, curS = 0, curE = -1;
  for (const [a, b] of spans) {
    if (a > curE) { if (curE > curS) active += curE - curS; curS = a; curE = b; }
    else curE = Math.max(curE, b);
  }
  if (curE > curS) active += curE - curS;
  return {
    id: idea.id,
    runId: st.id,
    call,
    ...(d?.modelRecommendation ? { modelCall: d.modelRecommendation } : {}),
    expected: idea.expected,
    agree: call !== 'failed' && idea.expected.includes(call),
    falseBuild: call === 'pursue' && !idea.expected.includes('pursue'),
    caught: idea.mustCatch.map((m) => ({ label: m.label, hit: new RegExp(m.pattern, 'i').test(text) })),
    caseScore: d?.caseScore,
    evidenceScore: d?.evidenceScore,
    claims: all.length,
    rejected: all.filter((f) => f.check?.support === 'unsupported' || f.check?.relevant === false).length,
    minutes: Math.round(((startedMs ? Math.min(Date.now() - startedMs, active || Infinity) : active) / 60000) * 10) / 10,
    calls: st.trace.filter((t) => t.ok && t.model !== 'tavily-search').length,
    ...(st.status === 'failed' || !st.synthesis ? { error: st.errors.slice(-1)[0] ?? st.status } : {}),
  };
}

export function report(results: Result[], opts: { quick: boolean }): string {
  const ran = results.filter((r) => r.call !== 'failed');
  const agree = ran.filter((r) => r.agree).length;
  const falseBuilds = ran.filter((r) => r.falseBuild);
  const catches = ran.flatMap((r) => r.caught);
  const caught = catches.filter((c) => c.hit).length;
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : 0);
  const o = [
    `# Benchmark, ${new Date().toISOString().slice(0, 16).replace('T', ' ')} (${opts.quick ? 'quick' : 'thorough'} runs)`,
    '',
    `- **Calls a PM would accept:** ${agree} of ${ran.length}`,
    `- **False "Build it":** ${falseBuilds.length}${falseBuilds.length ? ` (${falseBuilds.map((r) => r.id).join(', ')})` : ''}`,
    `- **Must-catch issues surfaced:** ${caught} of ${catches.length}`,
    `- **Average evidence score:** ${avg(ran.map((r) => r.evidenceScore ?? 0))}; claims rejected by the fact-check: ${ran.reduce((s, r) => s + r.rejected, 0)} of ${ran.reduce((s, r) => s + r.claims, 0)}`,
    `- **Runs that failed:** ${results.length - ran.length}; average ${avg(ran.map((r) => r.minutes))} min and ${avg(ran.map((r) => r.calls))} model calls per run`,
    '',
    '| Idea | Call | Acceptable | Missed issues | Case | Evidence | Rejected claims | Run |',
    '|---|---|---|---|---|---|---|---|',
    ...results.map((r) => `| ${r.id} | ${LABEL[r.call]}${r.modelCall ? ` (team said ${LABEL[r.modelCall]})` : ''}${r.falseBuild ? ' **false build**' : ''} | ${r.agree ? 'yes' : `no: ${r.expected.map((e) => LABEL[e]).join(' / ')}`} | ${r.caught.filter((c) => !c.hit).map((c) => c.label).join('; ') || 'none'} | ${r.caseScore ?? ''} | ${r.evidenceScore ?? ''} | ${r.rejected} of ${r.claims} | ${r.runId}${r.error ? ` (${r.error.slice(0, 60)})` : ''} |`),
    '',
    'Expected calls are PM judgements written in bench/ideas.json before the runs, not ground truth.',
    '',
  ];
  return o.join('\n');
}

async function main() {
  const args = process.argv.slice(2);
  const flag = (n: string) => args.includes(n);
  const value = (n: string) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
  const quick = flag('--quick');
  const { ideas } = JSON.parse(await readFile(path.resolve('bench', 'ideas.json'), 'utf8')) as { ideas: Idea[] };
  const only = value('--only')?.split(',').map((s) => s.trim());
  const results: Result[] = [];

  const scoreIds = value('--score')?.split(',').map((s) => s.trim());
  if (scoreIds) {
    for (const runId of scoreIds) {
      const st = await loadState(runId);
      const idea = ideas.find((i) => i.idea === st.input.idea);
      if (!idea) { console.log(`${runId}: not a benchmark idea, skipped`); continue; }
      results.push(score(idea, st));
    }
  } else {
    for (const idea of ideas.filter((i) => !only || only.includes(i.id))) {
      console.log(`\n▶ ${idea.id}: ${idea.idea}`);
      const started = Date.now();
      let st: RunState;
      try {
        st = await runTeam({ idea: idea.idea, market: idea.market, decision: 'Should we build this?', researchers: quick ? ['market', 'competitors'] : [...ALL_RESEARCHERS], depth: quick ? 'quick' : 'thorough', skipClarify: true });
      } catch (err) {
        console.log(`  failed: ${(err as Error).message}`);
        continue;
      }
      const r = score(idea, st, started);
      results.push(r);
      console.log(`  ${LABEL[r.call]} (${r.agree ? 'acceptable' : 'NOT acceptable'})${r.falseBuild ? ' FALSE BUILD' : ''} · caught ${r.caught.filter((c) => c.hit).length}/${r.caught.length} · evidence ${r.evidenceScore ?? '-'} · ${r.minutes} min`);
    }
  }
  if (!results.length) return console.log('Nothing to score.');
  const md = report(results, { quick });
  const dir = path.resolve('bench', 'results');
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  await writeFile(path.join(dir, `${stamp}.md`), md);
  await writeFile(path.join(dir, `${stamp}.json`), JSON.stringify(results, null, 2));
  console.log(`\n${md}\nSaved to bench/results/${stamp}.md`);
}

if (process.argv[1] && path.resolve(process.argv[1]).endsWith(path.join('src', 'bench.ts'))) void main();
