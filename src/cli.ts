import { config } from 'dotenv';
import { createInterface } from 'node:readline/promises';
import { answerClarification, resumeTeam, runDir, runTeam } from './orchestrator.js';
import { askForApproval, showForApproval } from './checkpoint.js';
import { ALL_RESEARCHERS, type ResearcherRole, type RunInput, type RunState } from './state.js';

config({ path: '.env.local', quiet: true });

/**
 * npm run research -- --idea "QR login to net banking from the mobile app" --market India
 *   optional context (each one the team doesn't have to guess makes the research sharper):
 *   --decision "Should we prioritise this next quarter?"   --company "Mid-size private bank, 5M app users"
 *   --problem "Net-banking login takes 4 steps and OTPs are slow"   --target "Customers who use both app and desktop"
 *   --known "HDFC already has QR login"   --must-check "RBI digital payment security directions"
 *   --constraints "No new hardware"   --depth quick|thorough   --researchers market,competitors,users,risks
 *   --skip-questions   start without the clarifier's questions
 * npm run research -- --resume <run id>   continues a stopped run (answers the clarifier's questions first if needed)
 */
function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const resume = arg('resume');
const idea = arg('idea');
if (!resume && !idea) {
  console.error('Usage: npm run research -- --idea "<product idea>" [--market India] [--decision "..."] [--company "..."] [--problem "..."]');
  console.error('         [--target "..."] [--known "..."] [--must-check "..."] [--constraints "..."] [--depth quick|thorough] [--researchers ...]');
  console.error('       npm run research -- --resume <run id>');
  process.exit(1);
}

const depth = arg('depth') === 'quick' ? 'quick' : 'thorough';
const researchers = (arg('researchers') ?? (depth === 'quick' ? 'market,competitors' : 'market,competitors,users,risks'))
  .split(',')
  .map((s) => s.trim())
  .filter((s): s is ResearcherRole => (ALL_RESEARCHERS as string[]).includes(s));
const opt = (k: keyof RunInput, flag: string) => (arg(flag) ? { [k]: arg(flag) } : {});

let state: RunState = resume
  ? await resumeTeam(resume)
  : await runTeam({
      idea: idea!,
      market: arg('market') ?? 'India',
      researchers,
      depth,
      ...opt('constraints', 'constraints'),
      ...opt('decision', 'decision'),
      ...opt('company', 'company'),
      ...opt('problem', 'problem'),
      ...opt('targetUser', 'target'),
      ...opt('known', 'known'),
      ...opt('mustCheck', 'must-check'),
    });

// The clarifier's questions: answer them here (or skip), then the team carries on.
if (state.status === 'awaiting-answers') {
  const qs = state.clarification!.questions;
  if (process.argv.includes('--skip-questions')) {
    await answerClarification(state.id, 'skip');
  } else if (process.stdin.isTTY) {
    console.log(`\n=== Before planning, the team has ${qs.length} question${qs.length === 1 ? '' : 's'} (Enter to skip one) ===`);
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answers: Record<string, string> = {};
    for (const q of qs) {
      console.log(`\n${q.question}\n  (${q.why})`);
      q.options.forEach((o, i) => console.log(`  ${i + 1}. ${o}`));
      const a = (await rl.question('Your answer (a number or your own words): ')).trim();
      const n = Number(a);
      if (a) answers[q.id] = Number.isInteger(n) && n >= 1 && n <= q.options.length ? q.options[n - 1] : a;
    }
    rl.close();
    await answerClarification(state.id, answers);
  } else {
    console.log(`\nThe team has questions before planning. Run in a terminal to answer them, or continue without: npm run research -- --resume ${state.id} --skip-questions`);
    process.exit(0);
  }
  state = await resumeTeam(state.id);
}

console.log(`\nRun ${state.id}: ${state.status}`);
console.log(`Researchers: ${state.input.researchers.map((r) => `${r} ${state.reports[r] ? 'ok' : 'missing'}`).join(', ')}`);
console.log(`Model calls: ${state.trace.length}`);
if (state.errors.length) console.log(`Errors:\n - ${state.errors.join('\n - ')}`);
if (state.status === 'partial' || state.status === 'failed') console.log(`\nThe run stopped early. Continue it with: npm run research -- --resume ${state.id}`);
console.log(`Saved to ${runDir(state)}: report.md (read this), trace.md, state.json`);
if (state.status === 'awaiting-approval') {
  showForApproval(state);
  if (process.stdin.isTTY) state = await askForApproval(state);
  else console.log(`\nTo decide: npm run approve -- ${state.id} --segment 1   (or --reject)`);
  if (state.approval) console.log(state.approval.approved ? `\nApproved for: ${state.approval.segment}. The spec writer comes in the next session.` : '\nStopped here: nothing will be written.');
}
