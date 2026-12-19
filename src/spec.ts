import { config } from 'dotenv';
import { loadState, specPhase } from './orchestrator.js';

config({ path: '.env.local', quiet: true });

/**
 * The spec writer and critic, from the command line:
 *   npm run spec -- <run id>                       writes the spec, the critic scores it, rewrites while it's under 85 (max 2)
 *   npm run spec -- <run id> --feedback "..."       one more version with your feedback, then the critic scores it
 * The result is in runs/<run id>/spec.md, and in the web app's Spec tab.
 */
const runId = process.argv[2];
const i = process.argv.indexOf('--feedback');
const feedback = i >= 0 ? process.argv[i + 1]?.trim() : undefined;
if (!runId || runId.startsWith('--')) {
  console.error('Usage: npm run spec -- <run id> [--feedback "what to change"]');
  process.exit(1);
}
const state = await loadState(runId);
console.log(`Writing the spec for "${state.approval?.segment ?? '?'}"...`);
const out = await specPhase(state, { feedback, log: console.log });
const rv = out.reviews?.find((r) => r.version === out.chosenSpec);
if (out.errors.some((e) => /^(Spec writer|Critic)/.test(e))) console.log(`\nStopped with an error: ${out.errors.filter((e) => /^(Spec writer|Critic)/.test(e)).at(-1)}`);
if (rv) console.log(`\nBest version: v${rv.version}, critic score ${rv.score}/100. ${rv.summary}\nRead it: runs/${runId}/spec.md`);
