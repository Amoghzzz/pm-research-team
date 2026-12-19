import { createInterface } from 'node:readline/promises';
import { approveRun } from './orchestrator.js';
import type { RunState } from './state.js';

/**
 * Turns what you typed into the segment(s) to write for: "2", "1,2", "1-2", "1 and 2" or "both" pick the
 * numbered segments (several are joined with " + "); anything else is taken as your own segment in words.
 */
export function pickSegment(input: string, segments: { name: string }[]): string {
  const t = input.trim();
  if (/^(both|all)$/i.test(t)) return segments.map((g) => g.name).join(' + ');
  const range = t.match(/^(\d+)\s*-\s*(\d+)$/);
  const nums = range
    ? Array.from({ length: Math.abs(+range[2] - +range[1]) + 1 }, (_, i) => Math.min(+range[1], +range[2]) + i)
    : /^\d+(\s*(,|and|&)\s*\d+)*$/i.test(t)
      ? t.split(/\s*(?:,|and|&)\s*/i).map(Number)
      : [];
  const picked = nums.filter((n) => n >= 1 && n <= segments.length).map((n) => segments[n - 1].name);
  return picked.length ? [...new Set(picked)].join(' + ') : t;
}

/** Prints the synthesis the way you need it to decide: verdict, problem, segments, what is still unknown. */
export function showForApproval(state: RunState): void {
  const s = state.synthesis;
  if (!s) return;
  console.log(`\n=== Your checkpoint: run ${state.id} ===`);
  console.log(`Verdict: ${s.verdict.toUpperCase()} - ${s.verdictWhy}`);
  console.log(`\nProblem: ${s.problem}`);
  console.log('\nCandidate target segments:');
  s.segments.forEach((g, i) => console.log(`  ${i + 1}. ${g.name} - ${g.why} (${g.findingIds.join(', ')})`));
  if (s.gaps.length) console.log(`\nStill unknown:\n  - ${s.gaps.join('\n  - ')}`);
  console.log(`\nFull evidence: runs/${state.id}/report.md`);
}

/**
 * Asks you, in the terminal, to approve a segment or stop. Nothing is written until you approve.
 * Used at the end of npm run research when it runs in a terminal; otherwise use npm run approve.
 */
export async function askForApproval(state: RunState): Promise<RunState> {
  const s = state.synthesis!;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const pick = (await rl.question(`\nApprove a segment for the spec? Type a number (or several, like 1,2), your own segment in words, or "no" to stop here: `)).trim();
    if (!pick) {
      console.log(`Left for later. Decide with: npm run approve -- ${state.id} --segment 1`);
      return state;
    }
    if (/^(no|n|reject)$/i.test(pick)) {
      const why = (await rl.question('Why not? (Enter to skip): ')).trim();
      return approveRun(state.id, { approved: false, ...(why ? { note: why } : {}) });
    }
    const segment = pickSegment(pick, s.segments);
    const note = (await rl.question('Anything the spec writer should know? (Enter to skip): ')).trim();
    return approveRun(state.id, { approved: true, segment, ...(note ? { note } : {}) });
  } finally {
    rl.close();
  }
}
