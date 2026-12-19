import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { plan } from './agents/planner.js';
import { research } from './agents/researcher.js';
import { synthesize } from './agents/synthesizer.js';
import { verify } from './agents/verifier.js';
import { clarify } from './agents/clarifier.js';
import { screenIdea } from './agents/screen.js';
import { writeSpec, type Caller } from './agents/specWriter.js';
import { PASS_SCORE, review } from './agents/critic.js';
import { buildKit } from './agents/kit.js';
import { decide } from './scoring.js';
import { liveFor, type LiveCall } from './live.js';
import { isLimitError, nextDailyReset, type LimitError } from './limits.js';
import { scrubKeys } from './keys.js';
import { indexFindings, newRunState, type Approval, type ResearchQuestion, type Review, type RunInput, type RunState, type Spec } from './state.js';

const RUNS_DIR = path.resolve('runs');

/**
 * The orchestrator: decides the order agents run in, what each one gets, and what happens when one fails.
 *
 *   clarifier (up to 3 questions; the run waits for your answers, or for you to skip)
 *   -> planner -> researchers in parallel
 *   -> synthesizer (may send up to 3 follow-up questions back to researchers, one round only)
 *   -> synthesizer again with the new findings
 *   -> your approval checkpoint (npm run approve), where the run stops and waits for you
 *   -> spec writer <-> critic (up to 2 rewrites while the score is under 85) -> the best version is kept
 * Later sessions:  -> ticket writer
 *
 * Every step saves the state, so a run that stops (an outage, a failed researcher, the checkpoint) can be
 * continued with --resume and repeats nothing it already finished.
 */
export async function runTeam(input: RunInput): Promise<RunState> {
  const state = newRunState(input);
  await save(state);
  await advance(state);
  return state;
}

/**
 * Continues a stopped run from where it stopped: re-runs only the researchers with no report (reusing the
 * brief and searches already paid for), then synthesis and the follow-up round if they haven't happened.
 * npm run research -- --resume <run id>
 */
export async function resumeTeam(runId: string): Promise<RunState> {
  const state = await loadState(runId);
  if (active.has(runId)) working.set(runId, state);
  const missing = state.input.researchers.filter((r) => !state.reports[r]);
  state.errors = state.errors.filter((e) => !missing.some((r) => e.startsWith(`researcher:${r}`)) && !e.startsWith('Synthesizer') && !e.startsWith('LIMIT:'));
  state.paused = undefined;
  await advance(state);
  return state;
}

/** Runs in progress in this process (the web app starts runs in the background and must not start one twice). */
const active = new Set<string>();
export const isActive = (runId: string) => active.has(runId);
/** The in-memory state of each run working in this process, so the web app can see its calls in flight. */
const working = new Map<string, RunState>();
export const liveCalls = (runId: string): LiveCall[] => liveFor(working.get(runId)?.trace);
/** A working run's newest state (ahead of the last save), or undefined if it isn't working. */
export const workingState = (runId: string): RunState | undefined => working.get(runId);

/** For the web app: creates the run, saves it and returns at once; the team keeps working in the background. */
export async function startTeam(input: RunInput, owner?: string): Promise<RunState> {
  const state = newRunState(input);
  if (owner) state.owner = owner;
  await save(state);
  active.add(state.id);
  working.set(state.id, state);
  void advance(state).finally(() => { active.delete(state.id); working.delete(state.id); });
  return state;
}

/** For the web app: continues a stopped run in the background (no-op if it is already running). */
export async function startResume(runId: string): Promise<void> {
  if (active.has(runId)) return;
  active.add(runId);
  void resumeTeam(runId).finally(() => { active.delete(runId); working.delete(runId); });
}

/** Runs whatever steps the state still needs, in order. */
async function advance(state: RunState): Promise<void> {
  try {
    // The screen: is this a product idea to research at all? Before any search is spent.
    if (!state.screen) {
      try {
        state.screen = await screenIdea(state);
      } catch (err) {
        if (isLimitError(err)) throw err;
        state.screen = { verdict: 'skipped', reason: '' }; // an outage shouldn't block a run
      }
      await save(state);
    }
    if (state.screen.verdict === 'not-an-idea' || state.screen.verdict === 'harmful') {
      state.status = 'failed';
      const msg = `SCREEN: ${state.screen.verdict}: ${state.screen.reason || (state.screen.verdict === 'harmful' ? "This tool doesn't research this kind of idea." : 'This looks like something other than a product idea.')}`;
      if (!state.errors.includes(msg)) state.errors.push(msg);
      return;
    }
    // Your first checkpoint: questions whose answers change what gets researched.
    if (!state.clarification && state.input.skipClarify) state.clarification = { questions: [], skipped: true };
    if (!state.clarification) {
      state.status = 'clarifying';
      await save(state);
      try {
        state.clarification = await clarify(state);
      } catch (err) {
        // The clarifier only helps; if it fails, plan without it rather than stopping the run.
        state.clarification = { questions: [], skipped: true };
        state.errors.push(`clarifier failed (planning without it): ${(err as Error).message}`);
      }
      await save(state);
    }
    const c = state.clarification;
    if (c.questions.length && !c.answers && !c.skipped) {
      state.status = 'awaiting-answers';
      return;
    }
    if (!state.brief) {
      state.status = 'planning';
      state.brief = await plan(state);
      await save(state);
    }
    const missing = state.input.researchers.filter((r) => !state.reports[r]);
    if (missing.length) await researchPhase(state, missing);
    // A researcher that failed before and has now reported: the synthesis must see its findings too
    // (unless you have already approved, which fixes what the spec is based on).
    const added = missing.some((r) => state.reports[r]);
    if (added && state.synthesis && !state.approval) state.synthesis = undefined;
    if (!indexFindings(state).length) {
      state.status = 'partial';
      state.errors.push('No researcher returned findings with sources yet, so synthesis is waiting. Resume the run to try again.');
      return;
    }
    // Synthesis works with the reports it has; a failed researcher is named as a gap rather than blocking the run.
    if (!state.synthesis) {
      await verifyPhase(state);
      state.status = 'synthesizing';
      await save(state);
      state.synthesis = await synthesize(state, state.followUpsDone ? 2 : 1);
      await save(state);
    }
    if (!state.followUpsDone && state.synthesis.round === 1) {
      if (state.synthesis.followUps.length && state.input.depth !== 'quick') {
        await followUpPhase(state);
        state.followUpsDone = true;
        await verifyPhase(state);
        state.status = 'synthesizing';
        await save(state);
        state.synthesis = await synthesize(state, 2);
      } else state.followUpsDone = true;
      await save(state);
    }
    if (!state.approval) state.status = 'awaiting-approval';
  } catch (err) {
    if (isLimitError(err)) {
      // a free limit ran out: pause, keep everything done so far, and let Resume carry on after the reset
      const e = err as LimitError;
      state.status = 'paused';
      state.paused = { service: e.service ?? 'gemini', resetsAt: e.resetsAt ?? nextDailyReset().toISOString(), at: new Date().toISOString() };
      state.errors = state.errors.filter((x) => !x.startsWith('LIMIT:'));
      state.errors.push(e.message);
    } else {
      state.status = 'failed';
      state.errors.push((err as Error).message);
    }
  } finally {
    await save(state);
  }
}

/** Fact-checks every finding not checked yet. A failed check never stops the run: unchecked findings are used as they are. */
async function verifyPhase(state: RunState): Promise<void> {
  state.status = 'verifying';
  await save(state);
  try {
    await verify(state);
  } catch (err) {
    if (isLimitError(err)) throw err; // pause rather than build the brief on unchecked claims
    state.errors.push(`verifier failed (synthesis uses unchecked findings): ${(err as Error).message}`);
  }
  await save(state);
}

/** Researchers run all at once. allSettled: one failing researcher doesn't sink the others. */
async function researchPhase(state: RunState, roles: RunInput['researchers']): Promise<void> {
  state.status = 'researching';
  await save(state);
  const results = await Promise.allSettled(roles.map((role) => research(role, state)));
  const failedRoles: RunInput['researchers'] = [];
  let limit: unknown;
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') state.reports[roles[i]] = r.value;
    else if (isLimitError(r.reason)) limit = r.reason;
    else failedRoles.push(roles[i]);
  });
  // a free limit ran out: keep the reports that came back and pause; Resume re-runs only the missing ones
  if (limit) {
    await save(state);
    throw limit;
  }
  // one automatic retry for any researcher that failed; its searches are cached, so this costs model calls only
  if (failedRoles.length) {
    await save(state);
    const retries = await Promise.allSettled(failedRoles.map((role) => research(role, state)));
    retries.forEach((r, i) => {
      const role = failedRoles[i];
      if (r.status === 'fulfilled') state.reports[role] = r.value;
      else if (isLimitError(r.reason)) limit = r.reason;
      else state.errors.push(`researcher:${role} failed (after one retry): ${(r.reason as Error)?.message ?? r.reason}`);
    });
  }
  await save(state);
  if (limit) throw limit;
}

/**
 * The one follow-up round: the synthesizer's questions go back to the researchers they name, in parallel,
 * with fresh searches. The new answers are added to those researchers' reports (and the questions to the
 * brief, as f1, f2...), so the second synthesis and the report see them like any other finding.
 */
async function followUpPhase(state: RunState): Promise<void> {
  state.status = 'following-up';
  await save(state);
  const asked: ResearchQuestion[] = (state.synthesis?.followUps ?? []).map((f, i) => ({ id: `f${i + 1}`, role: f.role, question: f.question, why: f.why }));
  state.brief!.questions.push(...asked);
  const roles = [...new Set(asked.map((q) => q.role))];
  const results = await Promise.allSettled(roles.map((role) => research(role, state, { questions: asked.filter((q) => q.role === role) })));
  results.forEach((r, i) => {
    const role = roles[i];
    const base = state.reports[role]!;
    if (r.status === 'fulfilled') {
      base.answers.push(...r.value.answers);
      base.searches.push(...r.value.searches);
      base.gaps.push(...r.value.gaps.map((g) => `(follow-up) ${g}`));
      base.conflicts.push(...r.value.conflicts.map((c) => `(follow-up) ${c}`));
      base.dropped += r.value.dropped;
    } else state.errors.push(`researcher:${role}:followup failed: ${(r.reason as Error)?.message ?? r.reason}`);
  });
}

/** Saves your answers to the clarifier (or that you skipped them); the run then continues with --resume or startResume. */
export async function answerClarification(runId: string, answers: Record<string, string> | 'skip'): Promise<RunState> {
  const state = await loadState(runId);
  if (!state.clarification) throw new Error('This run has no clarifying questions.');
  if (answers === 'skip') state.clarification.skipped = true;
  else state.clarification.answers = answers;
  state.status = 'planning';
  await save(state);
  return state;
}

/**
 * Your checkpoint. Nothing is written until you approve a problem and a target segment.
 * npm run approve -- <run id> --segment 1 [--note "..."]      or      --reject [--note "why"]
 */
export async function approveRun(runId: string, decision: Omit<Approval, 'at'>): Promise<RunState> {
  const state = await loadState(runId);
  if (!state.synthesis) throw new Error(`Run ${runId} has no synthesis yet (status: ${state.status}). Resume it first.`);
  const changed = state.approval?.segment !== decision.segment || state.approval?.approved !== decision.approved;
  state.approval = { ...decision, at: new Date().toISOString() };
  state.status = decision.approved ? 'approved' : 'rejected';
  // a spec belongs to the segment it was written for: a new decision starts the spec over
  if (changed && state.specs?.length) {
    state.errors.push(`Earlier spec versions (written for "${state.specs[0].segment}") were cleared because the decision changed.`);
    state.specs = [];
    state.reviews = [];
    state.chosenSpec = undefined;
  }
  await save(state);
  return state;
}

/**
 * Rebuilds the Discovery Brief from the findings a run already has (no new searches). For runs saved before
 * the brief existed. Keeps your approval and the follow-up questions already asked.
 */
export async function startRebrief(runId: string, opts: { verify?: boolean; recheck?: boolean } = {}): Promise<void> {
  if (active.has(runId)) throw new Error('This run is already working.');
  const state = await loadState(runId);
  if (!state.synthesis) throw new Error('This run has no synthesis yet. Resume it first.');
  active.add(runId);
  working.set(runId, state);
  const prevStatus = state.status;
  const prev = state.synthesis;
  void (async () => {
    try {
      if (opts.verify) {
        state.status = 'verifying';
        await save(state);
        await verify(state, { recheck: opts.recheck });
      }
      state.status = 'synthesizing';
      await save(state);
      const next = await synthesize(state, prev.round, { noFollowUps: true });
      state.synthesis = { ...next, followUps: prev.followUps };
    } catch (err) {
      state.errors.push(`Rebuilding the brief failed: ${(err as Error).message}`);
    } finally {
      state.status = prevStatus;
      await save(state);
      active.delete(runId);
      working.delete(runId);
    }
  })();
}

/**
 * SPEC PHASE: the spec writer drafts a PRD for the approved segment, the critic scores it, and the writer
 * rewrites it from the critic's fixes until it scores ${PASS_SCORE}+ or has had 2 rewrites. Every version and
 * every review is kept; the best-scoring version is the one shown. With feedback (yours), it writes exactly
 * one new version from the best one so far, then the critic scores that too.
 *   npm run spec -- <run id>                       first spec (or continue an unfinished loop)
 *   npm run spec -- <run id> --feedback "..."       one more version with your feedback
 */
export async function specPhase(state: RunState, opts: { feedback?: string; call?: Caller; log?: (m: string) => void } = {}): Promise<RunState> {
  if (!state.approval?.approved) throw new Error('Approve a segment first: the spec is written only for an approved problem and segment.');
  const log = opts.log ?? (() => {});
  state.specs ??= [];
  state.reviews ??= [];
  state.errors = state.errors.filter((e) => !/^(Spec writer|Critic)/.test(e));
  const best = (): { spec: Spec; rev?: Review } | undefined => {
    const scored = state.specs!.map((sp) => ({ spec: sp, rev: state.reviews!.find((r) => r.version === sp.version) }));
    return scored.sort((a, b) => (b.rev?.score ?? -1) - (a.rev?.score ?? -1) || b.spec.version - a.spec.version)[0];
  };
  const reviewIt = async (spec: Spec) => {
    state.status = 'reviewing';
    await save(state);
    const r = await review(state, spec, { call: opts.call });
    state.reviews!.push(r);
    log(`  critic: version ${spec.version} scored ${r.score}/100`);
    state.chosenSpec = best()!.spec.version;
    await save(state);
    return r;
  };
  const write = async (from?: { spec: Spec; rev?: Review }, feedback?: string) => {
    state.status = 'writing';
    await save(state);
    const spec = await writeSpec(state, { previous: from?.spec, review: from?.rev, feedback, call: opts.call });
    state.specs!.push(spec);
    log(`  spec writer: version ${spec.version} (${spec.requirements.length} requirements)`);
    await save(state);
    return spec;
  };
  try {
    if (opts.feedback) {
      const from = best();
      const spec = await write(from, opts.feedback);
      await reviewIt(spec);
    } else {
      // finish whatever is missing: a first draft, a review of the latest draft, then rewrites while it is weak
      if (!state.specs.length) await write();
      let latest = state.specs[state.specs.length - 1];
      let rev = state.reviews.find((r) => r.version === latest.version) ?? (await reviewIt(latest));
      const autoVersions = () => state.specs!.filter((sp) => !sp.feedback).length;
      while (rev.score < PASS_SCORE && autoVersions() < 3) {
        latest = await write({ spec: latest, rev });
        rev = await reviewIt(latest);
      }
    }
    state.chosenSpec = best()?.spec.version;
    state.status = 'spec-ready';
  } catch (err) {
    state.errors.push(`${/Critic/.test((err as Error).message) ? '' : 'Spec writer: '}${(err as Error).message}`);
    state.status = state.specs.length ? 'spec-ready' : 'approved';
    state.chosenSpec = best()?.spec.version;
  }
  await save(state);
  return state;
}

/** For the web app: writes (or rewrites) the spec in the background. */
export async function startSpec(runId: string, feedback?: string): Promise<void> {
  if (active.has(runId)) throw new Error('This run is already working.');
  const state = await loadState(runId);
  if (!state.approval?.approved) throw new Error('Approve a segment first.');
  active.add(runId);
  working.set(runId, state);
  void specPhase(state, { feedback }).finally(() => { active.delete(runId); working.delete(runId); });
}

/** For the web app: builds the "check first" validation kit in the background. */
export async function startKit(runId: string): Promise<void> {
  if (active.has(runId)) throw new Error('This run is already working.');
  const state = await loadState(runId);
  if (!state.synthesis) throw new Error('This run has no brief yet.');
  active.add(runId);
  working.set(runId, state);
  const prev = state.status;
  void (async () => {
    try {
      state.errors = state.errors.filter((e) => !e.startsWith('Kit'));
      state.kit = await buildKit(state);
    } catch (err) {
      state.errors.push((err as Error).message);
    } finally {
      state.status = prev;
      await save(state);
      active.delete(runId);
      working.delete(runId);
    }
  })();
}

/** Your spot-check of one finding: right, wrong or unsure. Stored next to the AI check so the two can be compared. */
export async function spotCheck(runId: string, key: string, verdict: 'right' | 'wrong' | 'unsure', note?: string): Promise<RunState> {
  if (active.has(runId)) throw new Error('The team is still working on this run. Spot-check when it finishes.');
  const state = await loadState(runId);
  const f = indexFindings(state).find((x) => x.key === key);
  if (!f) throw new Error('No such finding in this run.');
  state.checks ??= {};
  const c = state.checks[key];
  const human = { verdict, ...(note ? { note } : {}), at: new Date().toISOString() };
  state.checks[key] = c ? { ...c, human } : { support: 'no-text', note: 'Not checked by the AI yet.', relevant: true, numbers: { total: 0, found: 0 }, sites: new Set(f.sources.map((s) => s.url)).size, stale: false, checkedBy: 'none', at: human.at, human };
  await save(state);
  return state;
}

/** All saved runs, newest first, with what the runs list needs. */
export const RUNS_PATH = RUNS_DIR;
export async function listRuns(): Promise<{ id: string; idea: string; title?: string; status: string; createdAt: string; verdict?: string; recommendation?: string; owner?: string }[]> {
  const { readdir } = await import('node:fs/promises');
  let ids: string[] = [];
  try {
    ids = await readdir(RUNS_DIR);
  } catch {
    return [];
  }
  const out = [];
  for (const id of ids.sort().reverse()) {
    try {
      const st = await loadState(id);
      out.push({ id, idea: st.input.idea, title: st.brief?.title, status: st.status, createdAt: st.createdAt, verdict: st.synthesis?.verdict, recommendation: st.synthesis?.bottomLine ? decide(st)?.recommendation : undefined, ...(st.owner ? { owner: st.owner } : {}) });
    } catch {
      // not a run folder
    }
  }
  return out;
}

export async function loadState(runId: string): Promise<RunState> {
  if (!/^[\w-]+$/.test(runId)) throw new Error('Bad run id.');
  return JSON.parse(await readFile(path.join(RUNS_DIR, runId, 'state.json'), 'utf8')) as RunState;
}

export function runDir(state: RunState): string {
  return path.join(RUNS_DIR, state.id);
}

async function save(state: RunState): Promise<void> {
  const dir = runDir(state);
  await mkdir(dir, { recursive: true });
  // a visitor's own API keys are never saved: scrubKeys is a safety net in case an error message carried one
  await writeFile(path.join(dir, 'state.json'), scrubKeys(JSON.stringify(state, null, 2)));
  await writeFile(path.join(dir, 'trace.md'), scrubKeys(traceTable(state)));
  await writeFile(path.join(dir, 'report.md'), scrubKeys(reportMd(state)));
  if (state.specs?.length) await writeFile(path.join(dir, 'spec.md'), scrubKeys(specMd(state)));
}

/** The chosen spec as a Markdown PRD, with the critic's scorecard and the claims it cites. */
export function specMd(state: RunState, version?: number): string {
  const v = version ?? state.chosenSpec ?? state.specs?.at(-1)?.version;
  const sp = state.specs?.find((x) => x.version === v);
  if (!sp) return '';
  const rv = state.reviews?.find((r) => r.version === sp.version);
  const byId = new Map(indexFindings(state).map((f) => [f.id, f]));
  const c = (ids: string[]) => (ids.length ? ` [${ids.join(', ')}]` : '');
  const o: string[] = [`# ${sp.title}`, '', `_${sp.oneLiner}_`, '', `Spec version ${sp.version} · for: ${sp.segment} · run ${state.id}${rv ? ` · critic score ${rv.score}/100` : ''}`, ''];
  o.push('## Problem', '', sp.problem + c(sp.problemFindingIds), '');
  if (sp.jobToBeDone) o.push('## Job to be done', '', sp.jobToBeDone, '');
  o.push('## Who it is for', '', `**${sp.persona.who}.** ${sp.persona.context}${c(sp.persona.findingIds)}`, '');
  o.push('## Why build it', '', sp.whyUs.text + c(sp.whyUs.findingIds), '');
  o.push('## Goals', '', '| Goal | Metric | Target | Baseline |', '|---|---|---|---|', ...sp.goals.map((g) => `| ${g.goal} | ${g.metric} | ${g.target} | ${g.baseline} |`), '');
  o.push('## Not in scope', ...sp.nonGoals.map((n) => `- ${n}`), '');
  o.push('## User stories', ...sp.stories.map((s) => `- **${s.id}** As ${s.asA}, I want ${s.iWant}, so that ${s.soThat.replace(/[.\s]+$/, '')}.`), '');
  o.push('## Requirements', '');
  for (const p of ['must', 'should', 'could'] as const) {
    const rs = sp.requirements.filter((r) => r.priority === p);
    if (!rs.length) continue;
    o.push(`### ${p === 'must' ? 'Must have' : p === 'should' ? 'Should have' : 'Could have'}`, '');
    for (const r of rs) o.push(`- **${r.id}** ${r.text}${r.basis === 'evidence' ? c(r.findingIds) : ' _(assumption)_'}${r.assumptionIds?.length ? ` · depends on ${r.assumptionIds.join(', ')}` : ''}`, ...r.acceptance.map((a) => `  - [ ] ${a}`));
    o.push('');
  }
  if (sp.currentJourney?.length) o.push('## How they do it today', ...sp.currentJourney.map((j, i) => `${i + 1}. **${j.step}**: ${j.pain}`), '');
  o.push('## Main flow', ...sp.flow.map((f, i) => `${i + 1}. **${f.step}**: ${f.detail}`), '');
  o.push('## Edge cases', '', '| Case | What happens |', '|---|---|', ...sp.edgeCases.map((e) => `| ${e.case} | ${e.handling} |`), '');
  o.push('## Risks', '', '| Risk | Mitigation | Owner |', '|---|---|---|', ...sp.risks.map((r) => `| ${r.risk}${c(r.findingIds)} | ${r.mitigation} | ${r.owner} |`), '');
  if (sp.compliance.length) o.push('## Compliance', ...sp.compliance.map((x) => `- ${x.item}${c(x.findingIds)}`), '');
  o.push('## Open questions', ...sp.openQuestions.map((q) => `- ${q.question} _(${q.owner})_`), '');
  if (sp.assumptions.length) o.push('## Assumptions (not proven by the research)', ...sp.assumptions.map((a) => `- ${a}`), '');
  if (sp.nfrs?.length) o.push('## Non-functional requirements', '', '| Area | Requirement |', '|---|---|', ...sp.nfrs.map((n) => `| ${n.area} | ${n.requirement} |`), '');
  if (sp.dependencies?.length) o.push('## Dependencies', '', '| Dependency | Kind | Owner |', '|---|---|---|', ...sp.dependencies.map((d) => `| ${d.item} | ${d.kind} | ${d.owner} |`), '');
  if (sp.analytics?.length) o.push('## Analytics events', '', '| Event | When | Properties |', '|---|---|---|', ...sp.analytics.map((e) => `| ${e.event} | ${e.when} | ${e.properties.join(', ')} |`), '');
  o.push('## Scope', '', '**MVP**', ...sp.scope.mvp.map((m) => `- ${m}`), '', '**Later**', ...sp.scope.later.map((m) => `- ${m}`), '');
  if (sp.rollout?.length) o.push('## Rollout', ...sp.rollout.map((r, i) => `${i + 1}. **${r.phase}** (${r.who}). Move on when: ${r.exitCriteria}`), '', ...(sp.rollback ? [`**Rollback:** ${sp.rollback}`, ''] : []));
  if (rv) {
    o.push(`## Critic's review: ${rv.score}/100`, '', rv.summary, '', '| Check | Result | Note |', '|---|---|---|', ...rv.items.map((i) => `| ${i.id} ${i.check} | ${i.result} | ${i.note.replace(/\|/g, '/')}${i.fix ? ` Fix: ${i.fix.replace(/\|/g, '/')}` : ''} |`), '');
    const hist = (state.reviews ?? []).map((r) => `v${r.version}: ${r.score}`).join(' → ');
    o.push(`_Versions: ${hist}. Reviewed by ${rv.model}; written by ${sp.model}._`, '');
  }
  const ids = [...new Set([sp.problemFindingIds, sp.persona.findingIds, sp.whyUs.findingIds, ...sp.goals.map((g) => g.findingIds), ...sp.requirements.map((r) => r.findingIds), ...sp.risks.map((r) => r.findingIds), ...sp.compliance.map((x) => x.findingIds)].flat())];
  if (ids.length) {
    o.push('## Evidence cited', '');
    for (const id of ids) {
      const f = byId.get(id);
      if (f) o.push(`- **${id}** ${f.claim} — ${f.sources.map((s) => `[${s.type}](${s.url})`).join(', ')}`);
    }
    o.push('');
  }
  return o.join('\n');
}

/** A readable summary of every model call in the run. */
export function traceTable(state: RunState): string {
  const rows = state.trace.map(
    (t) =>
      `| ${t.agent} | ${t.model} | ${(t.ms / 1000).toFixed(1)}s | ${t.inputTokens} | ${t.outputTokens} | ${t.searchQueries} | ${t.ok ? 'ok' : 'failed: ' + (t.error ?? '').replace(/\|/g, '/')} |`,
  );
  const totalMs = state.trace.reduce((s, t) => s + t.ms, 0);
  const totalTokens = state.trace.reduce((s, t) => s + t.inputTokens + t.outputTokens, 0);
  return [
    `# Trace for run ${state.id}`,
    '',
    `Status: ${state.status} · calls: ${state.trace.length} · model time: ${(totalMs / 1000).toFixed(1)}s · tokens: ${totalTokens}`,
    '',
    '| Agent | Model | Time | Tokens in | Tokens out | Searches | Result |',
    '|---|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}

/** The research so far, readable: brief, then each researcher's findings with their sources. */
export function reportMd(state: RunState): string {
  const out: string[] = [`# Research: ${state.input.idea}`, '', `Market: ${state.input.market} · run ${state.id} · status: ${state.status}`, ''];
  const b = state.brief;
  if (b) {
    out.push('## Brief', '', b.summary, '', `**Target user:** ${b.targetUser}`, '', '**Riskiest assumptions**', ...b.assumptions.map((a) => `- ${a}`), '');
  }
  const syn = state.synthesis;
  if (syn) {
    const refs = (ids: string[]) => (ids.length ? ` _(${ids.join(', ')})_` : '');
    out.push(`## Synthesis (round ${syn.round})`, '', `**Verdict: ${syn.verdict}.** ${syn.verdictWhy}`, '', `**The problem:** ${syn.problem}${refs(syn.problemFindingIds)}`, '');
    out.push('**Candidate target segments**', ...syn.segments.map((g, i) => `${i + 1}. **${g.name}**: ${g.why}${refs(g.findingIds)}`), '');
    out.push('**Key facts**', ...syn.keyFacts.map((k) => `- ${k.statement}${refs(k.findingIds)}`), '');
    if (syn.conflicts.length) out.push('**Where the evidence disagrees**', ...syn.conflicts.map((c) => `- ${c.topic}: ${c.note}${refs(c.findingIds)}`), '');
    if (syn.gaps.length) out.push('**Still unknown**', ...syn.gaps.map((g) => `- ${g}`), '');
    if (state.followUpsDone) {
      const fu = (state.brief?.questions ?? []).filter((q) => /^f\d+$/.test(q.id));
      out.push(fu.length ? `_Follow-up round: ${fu.length} question${fu.length === 1 ? '' : 's'} sent back to the researchers (${fu.map((q) => q.id).join(', ')} below)._` : '_No follow-up round was needed._', '');
    }
    if (syn.dropped) out.push(`_${syn.dropped} statement${syn.dropped === 1 ? '' : 's'} dropped for citing no real finding._`, '');
    const a = state.approval;
    if (a) out.push(a.approved ? `**Approved** on ${a.at.slice(0, 10)}: segment "${a.segment}"${a.note ? `. Note: ${a.note}` : ''}` : `**Rejected** on ${a.at.slice(0, 10)}${a.note ? `: ${a.note}` : ''}`, '');
    else out.push(`**Waiting for your approval:** \`npm run approve -- ${state.id} --segment 1\` (or --reject)`, '');
  }
  const ids = new Map(indexFindings(state).map((f) => [f.claim + f.questionId, f.id]));
  for (const role of state.input.researchers) {
    const r = state.reports[role];
    out.push(`## ${role[0].toUpperCase() + role.slice(1)} research`, '');
    if (!r) {
      out.push('_No report (see errors)._', '');
      continue;
    }
    for (const a of r.answers) {
      const q = b?.questions.find((x) => x.id === a.questionId);
      out.push(`### ${a.questionId}. ${q?.question ?? ''}`, q ? `_Why: ${q.why}_` : '', '');
      if (!a.findings.length) out.push('- _Nothing found with a source._');
      for (const f of a.findings) {
        const cites = f.sources.map((s) => `[${s.type}](${s.url})`).join(', ');
        const chk = state.checks?.[`${role}|${a.questionId}|${f.claim}`];
        const tag = chk ? ` · check: **${chk.support}**${chk.relevant ? '' : ', off-topic'}${chk.stale ? ', dated' : ''}${chk.human ? `, you: ${chk.human.verdict}` : ''}` : '';
        out.push(`- **${ids.get(f.claim + a.questionId) ?? ''}** ${f.claim}${f.asOf ? ` (as of ${f.asOf})` : ''} — **${f.confidence}** · ${cites}${tag}`);
      }
      out.push('');
    }
    if (r.conflicts.length) out.push('**Sources disagree**', ...r.conflicts.map((c) => `- ${c}`), '');
    if (r.gaps.length) out.push('**Gaps**', ...r.gaps.map((g) => `- ${g}`), '');
    out.push(`_Searches: ${r.searches.length} · findings dropped for citing nothing real: ${r.dropped}_`, '');
  }
  if (state.errors.length) out.push('## Errors', ...state.errors.map((e) => `- ${e}`), '');
  return out.join('\n');
}
