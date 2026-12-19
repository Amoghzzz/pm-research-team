import { approveRun, loadState } from './orchestrator.js';
import { pickSegment, showForApproval } from './checkpoint.js';

/**
 * Your checkpoint, from the command line:
 *   npm run approve -- <run id>                          shows the synthesis
 *   npm run approve -- <run id> --segment 2 [--note "..."]  approves segment 2 (or type a segment in words)
 *   npm run approve -- <run id> --reject [--note "why"]
 */
const runId = process.argv[2];
const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
};
if (!runId || runId.startsWith('--')) {
  console.error('Usage: npm run approve -- <run id> [--segment <number or words>] [--reject] [--note "..."]');
  process.exit(1);
}
const state = await loadState(runId);
const seg = arg('segment');
const note = arg('note');
if (process.argv.includes('--reject')) {
  await approveRun(runId, { approved: false, ...(note ? { note } : {}) });
  console.log(`Run ${runId} rejected. Nothing will be written.`);
} else if (seg) {
  const segment = pickSegment(seg, state.synthesis?.segments ?? []);
  await approveRun(runId, { approved: true, segment, ...(note ? { note } : {}) });
  console.log(`Run ${runId} approved for: ${segment}\nWrite the spec: npm run spec -- ${runId}`);
} else {
  showForApproval(state);
  console.log(`\nTo decide: npm run approve -- ${runId} --segment 1   (or --reject)`);
}
