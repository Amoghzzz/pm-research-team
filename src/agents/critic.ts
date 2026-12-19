import { callAgent, parseJsonLoose } from '../llm.js';
import { contextBlock, indexFindings, type Review, type ReviewItem, type RunState, type Spec } from '../state.js';
import type { Caller } from './specWriter.js';
import { numbersIn } from './verifier.js';

/**
 * CRITIC - scores a spec against a fixed checklist, so "is this spec good?" has an answer you can compare
 * across versions and runs.
 *
 * Up to eleven checks are plain code (citations, measurable targets, acceptance criteria, edge-case handling, every
 * research risk carried over, minimum depth, a guardrail goal, rules from official sources, numbers that match the
 * research, delivery sections, and every must-have traceable to evidence or a named assumption). The rest are judged by a model from a different company than the spec writer (Groq first,
 * Gemini only as a fallback), which reads the spec, the research it rests on and the claims it cites.
 * Each check is pass (1), partial (0.5) or fail (0); the score is the average, out of 100.
 * Anything below pass comes with a concrete fix, which the spec writer gets on its rewrite. A fail on a BLOCKING check
 * (rules don't cover the segment, evidence about another group, wrong mechanics) caps the score below the pass mark.
 */
export const PASS_SCORE = 85;
/** Checks that stop a spec from passing whatever the average says: a spec that assumes permission, rests on another group's evidence, or gets the mechanics wrong would be built wrong. */
export const BLOCKING = ['K12', 'K13', 'K14'];
const BLOCKED_MAX = 80;
const CRITIC_MODELS = ['groq:openai/gpt-oss-120b', 'gemini-3.5-flash', 'gemini-3.5-flash-lite', 'gemini-3.8-flash'];

export const CHECKLIST: { id: string; check: string; how: string }[] = [
  { id: 'K1', check: 'Problem is specific and grounded in the research', how: 'It names who has the problem and what goes wrong, and rests on cited findings; not a generic statement that fits any product.' },
  { id: 'K2', check: 'Written for the approved segment', how: 'Persona, stories and flow are about the approved segment, not users in general.' },
  { id: 'K3', check: 'Goals are measurable and tied to the problem', how: 'Each goal has a metric, a numeric target and a time frame, and moving it would show the problem is being solved.' },
  { id: 'K4', check: 'Clear scope: non-goals and an MVP', how: 'Non-goals rule out tempting extras; the MVP is small, tests the riskiest assumption and fits the stated constraints.' },
  { id: 'K5', check: 'Requirements are testable', how: 'Each requirement is unambiguous and its acceptance criteria are checkable by a tester; no vague words like "fast" or "secure" without a measure.' },
  { id: 'K6', check: 'Edge cases and failure states covered', how: 'Errors, timeouts, wrong user or device, attacks (including any the research names), poor network and accessibility are handled where they apply.' },
  { id: 'K7', check: 'Research risks and rules are handled', how: 'Every risk and regulation from the research appears with a concrete mitigation and an owner; blockers are not hand-waved.' },
  { id: 'K8', check: 'Honest about evidence', how: 'Cited claims actually say what the spec says; unproven things are listed as assumptions or open questions, not stated as facts.' },
  { id: 'K9', check: 'Clear reason to build it', how: '"Why us" names the competitors from the research and a real difference, or admits there is none.' },
  { id: 'K10', check: 'Nothing contradicts the segment or the goals', how: 'Read every requirement and edge case against the approved segment\'s real situation. A rule that would block or frustrate the segment in its normal use (a check their usual devices, places, volumes or habits would routinely trip) is a fail.' },
  { id: 'K12', check: 'The rules cover the approved segment', how: 'For each rule or limit in the cited claims, compare who it covers with the approved segment. If a claim says it covers a different or narrower group (individuals vs companies, one product type vs another, under or over an amount) and the spec still assumes the feature is allowed for this segment, it is a fail. If the scope is unclear, the spec must say so, make it a blocker with a plan for both outcomes, and keep the MVP inside what is clearly allowed; otherwise partial.' },
  { id: 'K13', check: 'The evidence is about the approved segment', how: 'The problem and persona rest on claims about this segment itself. If the cited claims are about a different or broader group (another business size, age group, country or product), the spec must say so and list it as an assumption; presenting them as proof for this segment is a fail.' },
  { id: 'K14', check: 'The mechanics are right', how: 'Each fee, approval, check and settlement is assigned to the party that really does or pays it, as the cited claims say. Requirements cover only what our product does, not a partner\'s, network\'s or counterparty\'s job. Known hard limits of the channel (amounts, caps, quotas, sizes) are respected, or flagged as open questions when the use case may exceed them. A requirement built on the wrong party or an ignored limit is a fail.' },
  { id: 'K15', check: 'Fits how the segment works today', how: 'The spec says how the segment does this job today and the flow is realistic for their scale and habits. If most of their volume would still go another way, the spec says which part this feature serves.' },
  { id: 'K16', check: 'Consistent, with honest targets', how: 'The same threshold, amount, name or date is identical everywhere it appears. A target with no baseline and no supporting claim is listed as an assumption, not presented as a plan of record.' },
  { id: 'K11', check: 'Mitigations actually reduce the risk', how: 'Each mitigation is a concrete control, design choice or decision that lowers the risk. "Review X", "consult Y" or "monitor" alone is not a mitigation; that belongs in open questions. A risk that decides whether the feature is allowed at all must have a plan for both outcomes.' },
];

export async function review(state: RunState, spec: Spec, opts: { call?: Caller } = {}): Promise<Review> {
  const call = opts.call ?? callAgent;
  const items: ReviewItem[] = codeChecks(state, spec);
  const syn = state.synthesis!;
  const byId = new Map(indexFindings(state).map((f) => [f.id, f]));
  const cited = [...new Set([...spec.problemFindingIds, ...spec.persona.findingIds, ...spec.whyUs.findingIds, ...spec.goals.flatMap((g) => g.findingIds), ...spec.requirements.flatMap((r) => r.findingIds), ...spec.risks.flatMap((r) => r.findingIds), ...spec.compliance.flatMap((c) => c.findingIds)])];
  const claims = cited.map((id) => `${id}: ${byId.get(id)?.claim ?? '(missing)'}`).join('\n');
  const { model: _m, at: _a, dropped: _d, feedback: _f, ...body } = spec;

  const prompt = `You are a demanding head of product reviewing a PRD before engineering starts. Score it against the checklist.
Be strict. First drafts almost always have at least 3 real problems; find them. "pass" means there is nothing worth changing for that check; if you would ask for any change, it is "partial". "fail" means it is missing, wrong, or would cause harm if built as written. A reviewer who passes everything is useless.

WHAT THE TEAM WAS ASKED:
${contextBlock(state)}
APPROVED SEGMENT: ${state.approval?.segment}
${(() => { const seg = syn.segments.find((g) => g.name.toLowerCase() === String(state.approval?.segment).toLowerCase()); return seg ? `The research rated this segment: rules ${seg.rules ?? 'not rated'}${seg.rulesWhy ? ` (${seg.rulesWhy})` : ''}; evidence ${seg.evidence ?? 'not rated'}.` : `This segment is not one the research proposed (${syn.segments.map((g) => g.name).join('; ')}), so evidence about it is indirect at best.`; })()}

WHAT THE RESEARCH FOUND:
Problem: ${syn.problem}
${syn.competition ? `Competitors: ${syn.competition.players.map((p) => `${p.name} (${p.kind ?? 'same'}): ${p.offers}`).join('; ')}` : ''}
${syn.risks?.length ? `Risks: ${syn.risks.map((r) => `[${r.severity}] ${r.risk}`).join('; ')}` : ''}
${syn.gaps.length ? `Still unknown: ${syn.gaps.join('; ')}` : ''}

THE CLAIMS THE SPEC CITES:
${claims || '(none)'}

THE SPEC (version ${spec.version}):
${JSON.stringify(body)}

CHECKLIST:
${CHECKLIST.map((c) => `${c.id}. ${c.check}: ${c.how}`).join('\n')}

For each check give "result": "pass", "partial" or "fail"; "note": one sentence on why, quoting the spec where useful; and for partial or fail a "fix": one concrete instruction the writer can act on (e.g. "Add a target for G2 with a number and a date"). Then a "summary": the 2 most important things to fix, in at most 30 words.

Return JSON only:
{ "items": [ { "id": "K1", "result": "pass|partial|fail", "note": "...", "fix": "..." } ], "summary": "..." }`;

  let model = 'none';
  let summary = '';
  let last = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await call({ agent: `critic:v${spec.version}${attempt > 1 ? ':retry' : ''}`, models: CRITIC_MODELS, json: true, thinking: 'medium', prompt, trace: state.trace });
      const raw = parseJsonLoose<{ items?: { id?: string; result?: string; note?: string; fix?: string }[]; summary?: string }>(res.text);
      const got = new Map((raw.items ?? []).map((i) => [String(i.id), i]));
      if (CHECKLIST.filter((c) => got.has(c.id)).length < CHECKLIST.length - 1) throw new Error(`answered only ${got.size} of ${CHECKLIST.length} checks`);
      for (const c of CHECKLIST) {
        const i = got.get(c.id);
        const result = i && (['pass', 'partial', 'fail'] as const).includes(i.result as 'pass') ? (i.result as ReviewItem['result']) : 'partial';
        items.push({ id: c.id, check: c.check, result, note: String(i?.note ?? 'Not answered by the critic.'), ...(result !== 'pass' && i?.fix ? { fix: String(i.fix) } : {}), by: 'critic' });
      }
      model = res.model;
      summary = String(raw.summary ?? '');
      last = '';
      break;
    } catch (err) {
      last = (err as Error).message;
    }
  }
  if (last) throw new Error(`Critic could not review version ${spec.version}: ${last}`);
  // Code has the last word on rules: if the research rated the approved segment as possibly excluded by a rule,
  // the spec cannot pass K12 whatever the model thought; if the research found it unclear, at most partial.
  const seg = syn.segments.find((g) => g.name.toLowerCase() === String(state.approval?.segment).toLowerCase());
  const k12 = items.find((i) => i.id === 'K12');
  if (k12 && seg?.rules === 'excluded' && k12.result !== 'fail') Object.assign(k12, { result: 'fail', by: 'code', note: `The research found a rule that may exclude ${seg.name}: ${seg.rulesWhy ?? ''} (Set by code.)`, fix: k12.fix ?? 'Make eligibility the first open question and a launch blocker, with a plan for both outcomes, and keep the MVP inside what is clearly allowed.' });
  if (k12 && seg?.rules === 'unclear' && k12.result === 'pass') Object.assign(k12, { result: 'partial', by: 'code', note: `The research could not settle whether the rules cover ${seg.name}. (Set by code.)`, fix: 'Name the open rule question as a launch blocker with an owner and a plan for both outcomes.' });
  const blocked = items.filter((i) => BLOCKING.includes(i.id) && i.result === 'fail');
  const total = blocked.length ? Math.min(score(items), BLOCKED_MAX) : score(items);
  if (blocked.length) summary = `Cannot pass until fixed: ${blocked.map((i) => i.check.toLowerCase()).join('; ')}. ${summary}`.trim();
  return { version: spec.version, score: total, summary, items, model, at: new Date().toISOString() };
}

export function score(items: ReviewItem[]): number {
  if (!items.length) return 0;
  const pts = items.reduce((s, i) => s + (i.result === 'pass' ? 1 : i.result === 'partial' ? 0.5 : 0), 0);
  return Math.round((pts / items.length) * 100);
}

/** The checks code can do exactly, with no model. */
export function codeChecks(state: RunState, spec: Spec): ReviewItem[] {
  const out: ReviewItem[] = [];
  const add = (id: string, check: string, ok: number, total: number, note: string, fix: string) => {
    const result: ReviewItem['result'] = total === 0 ? 'fail' : ok === total ? 'pass' : ok / total >= 0.5 ? 'partial' : 'fail';
    out.push({ id, check, result, note, ...(result !== 'pass' ? { fix } : {}), by: 'code' });
  };

  // C1 citations: ids that pointed at nothing were removed; evidence-backed statements must still have some
  const evidenceStatements = (spec.problemFindingIds.length ? 1 : 0) + spec.requirements.filter((r) => r.basis === 'evidence').length;
  out.push({
    id: 'C1',
    check: 'Citations point at real, fact-checked findings',
    result: spec.dropped === 0 && evidenceStatements > 0 ? 'pass' : spec.dropped <= 2 && evidenceStatements > 0 ? 'partial' : 'fail',
    note: `${spec.dropped} cited id${spec.dropped === 1 ? '' : 's'} pointed at no finding (or at one that failed the fact-check); ${evidenceStatements} statement${evidenceStatements === 1 ? '' : 's'} rest on evidence.`,
    ...(spec.dropped || !evidenceStatements ? { fix: 'Cite only ids from the findings list, and back the problem and the evidence-based requirements with them.' } : {}),
    by: 'code',
  });

  // C2 measurable targets: a number in every goal's target
  const numeric = spec.goals.filter((g) => /\d/.test(g.target));
  add('C2', 'Every goal has a numeric target', numeric.length, spec.goals.length, `${numeric.length} of ${spec.goals.length} goals have a number in the target.`, `Give ${spec.goals.filter((g) => !/\d/.test(g.target)).map((g) => `"${g.goal}"`).join(', ') || 'each goal'} a target with a number and a time frame.`);

  // C3 acceptance criteria: 2+ for every must-have
  const musts = spec.requirements.filter((r) => r.priority === 'must');
  const testable = musts.filter((r) => r.acceptance.length >= 2);
  add('C3', 'Every must-have has 2+ acceptance criteria', testable.length, musts.length, musts.length ? `${testable.length} of ${musts.length} must-haves have at least 2 acceptance criteria.` : 'No requirement is marked "must".', musts.length ? `Add acceptance criteria to ${musts.filter((r) => r.acceptance.length < 2).map((r) => r.id).join(', ')}.` : 'Mark the requirements the MVP cannot ship without as "must".');

  // C4 edge cases: at least 4, each saying what the product does (not just naming the case)
  const handled = spec.edgeCases.filter((e) => (e.handling.match(/\S+/g) ?? []).length >= 4);
  add('C4', 'At least 4 edge cases, each with its handling', Math.min(handled.length, 4), 4, `${spec.edgeCases.length} edge cases; ${handled.length} say what the product does.`, spec.edgeCases.length < 4 ? 'Add edge cases until there are at least 4 (failures, timeouts, wrong device, attacks, accessibility).' : 'Say what the product does in each edge case, not just what can go wrong.');

  // C6 enough substance: the minimums the writer was asked for
  const counts: [string, number, number][] = [['user stories', spec.stories.length, 3], ['requirements', spec.requirements.length, 6], ['risks', spec.risks.length, 3], ['edge cases', spec.edgeCases.length, 4], ['non-goals', spec.nonGoals.length, 2]];
  const short = counts.filter(([, n, min]) => n < min);
  add('C6', 'Enough depth: 3+ stories, 6+ requirements, 3+ risks', counts.length - short.length, counts.length, short.length ? `Too few: ${short.map(([k, n, min]) => `${k} ${n} (need ${min})`).join(', ')}.` : 'All sections meet their minimums.', `Add ${short.map(([k, n, min]) => `${min - n} more ${k}`).join(', ')}.`);

  // C7 a guardrail: a goal that must not get worse (safety, fraud, errors, complaints), not only adoption and speed
  const guard = spec.goals.filter((g) => /fraud|takeover|hijack|unauthori[sz]ed|attack|incident|complaint|error|fail|false|abuse|dispute|support ticket|security|breach|chargeback|guardrail|must not|no increase|not (rise|increase|exceed)/i.test(`${g.goal} ${g.metric} ${g.target}`));
  out.push({ id: 'C7', check: 'At least one guardrail goal', result: guard.length ? 'pass' : 'fail', note: guard.length ? `Guardrail: "${guard[0].goal}".` : 'Every goal is about growth or speed; nothing says what must not get worse.', ...(guard.length ? {} : { fix: 'Add a guardrail goal: a safety or quality metric that must not get worse (e.g. account takeovers or wrongly approved logins via this feature), with a threshold.' }), by: 'code' });

  // C8 rules from official sources: a compliance item should rest on the regulator or an official body, not only a blog or forum
  if (spec.compliance.length) {
    const byId = new Map(indexFindings(state).map((f) => [f.id, f]));
    const official = spec.compliance.filter((c) => c.findingIds.some((id) => byId.get(id)?.sources.some((src) => src.type === 'official')) || /verify against the official text/i.test(c.item));
    add('C8', 'Rules rest on official sources', official.length, spec.compliance.length, `${official.length} of ${spec.compliance.length} compliance items cite an official source or are marked to verify.`, `For ${spec.compliance.filter((c) => !official.includes(c)).map((c) => `"${c.item.slice(0, 60)}"`).join(', ')}: cite an official source, or add "(verify against the official text)" and an open question for Compliance.`);
  }

  // C9 numbers match the research: every number in a statement that cites findings must appear in one of them
  {
    const byId = new Map(indexFindings(state).map((f) => [f.id, f]));
    const flat = (t: string) => t.toLowerCase().replace(/,/g, '').replace(/\s*(per ?cent|pc)\b/g, '%');
    const statements: { where: string; text: string; ids: string[] }[] = [
      { where: 'problem', text: spec.problem, ids: spec.problemFindingIds },
      { where: 'persona', text: spec.persona.context, ids: spec.persona.findingIds },
      { where: 'why us', text: spec.whyUs.text, ids: spec.whyUs.findingIds },
      ...spec.requirements.filter((r) => r.basis === 'evidence').map((r) => ({ where: r.id, text: r.text, ids: r.findingIds })),
      ...spec.risks.map((r, i) => ({ where: `risk ${i + 1}`, text: r.risk, ids: r.findingIds })),
      ...spec.compliance.map((c, i) => ({ where: `compliance ${i + 1}`, text: c.item, ids: c.findingIds })),
    ].filter((x) => x.ids.length);
    const bad: string[] = [];
    let total = 0;
    for (const st of statements) {
      const source = flat(st.ids.map((id) => byId.get(id)?.claim ?? '').join(' '));
      for (const n of numbersIn(st.text)) {
        total++;
        if (!source.includes(n)) bad.push(`${n} in ${st.where}`);
      }
    }
    if (total) add('C9', 'Numbers match the research', total - bad.length, total, bad.length ? `Not in the cited findings: ${bad.slice(0, 6).join('; ')}${bad.length > 6 ? '…' : ''}.` : `All ${total} numbers in cited statements appear in their findings.`, `Use the exact figures from the cited findings, or remove the citation and list the number as an assumption: ${bad.slice(0, 4).join('; ')}.`);
  }

  // C10 ready to deliver: the sections engineering, ops and data need beyond requirements
  const parts: [string, boolean][] = [
    ['job to be done', !!spec.jobToBeDone],
    ['current journey (2+ steps)', (spec.currentJourney?.length ?? 0) >= 2],
    ['dependencies', (spec.dependencies?.length ?? 0) >= 1],
    ['non-functional requirements (3+)', (spec.nfrs?.length ?? 0) >= 3],
    ['analytics events (3+)', (spec.analytics?.length ?? 0) >= 3],
    ['rollout phases (2+)', (spec.rollout?.length ?? 0) >= 2],
    ['rollback plan', !!spec.rollback],
  ];
  const lacking = parts.filter(([, ok]) => !ok).map(([k]) => k);
  add('C10', 'Ready to deliver: journey, dependencies, NFRs, analytics, rollout', parts.length - lacking.length, parts.length, lacking.length ? `Missing: ${lacking.join(', ')}.` : 'All delivery sections are there.', `Add ${lacking.join(', ')}.`);

  // C11 traceable: every must-have rests on evidence or names the assumptions it depends on; none on a disproved one
  {
    const asm = new Map((state.synthesis?.assumptions ?? []).map((a) => [a.id, a]));
    const musts = spec.requirements.filter((r) => r.priority === 'must');
    const untraced = musts.filter((r) => r.basis !== 'evidence' && !(r.assumptionIds?.length));
    const onDisproved = spec.requirements.filter((r) => r.assumptionIds?.some((id) => asm.get(id)?.status === 'contradicted'));
    if (musts.length) {
      const ok = musts.length - untraced.length - onDisproved.filter((r) => r.priority === 'must').length;
      add('C11', 'Every must-have is traceable', Math.max(0, ok), musts.length, [untraced.length ? `${untraced.map((r) => r.id).join(', ')} cite no evidence and name no assumption.` : '', onDisproved.length ? `${onDisproved.map((r) => r.id).join(', ')} depend on an assumption the research contradicted.` : ''].filter(Boolean).join(' ') || 'Each must-have cites evidence or the assumptions it depends on.', [untraced.length ? `Give ${untraced.map((r) => r.id).join(', ')} finding ids or the assumption ids they depend on.` : '', onDisproved.length ? `Rework or drop ${onDisproved.map((r) => r.id).join(', ')}: the assumption behind them was contradicted.` : ''].filter(Boolean).join(' '));
    }
  }

  // C5 research risks carried over: each risk the brief raised shows up in the spec (shared words, or the same findings cited)
  const research = state.synthesis?.risks ?? [];
  const specText = [...spec.risks.map((r) => `${r.risk} ${r.mitigation}`), ...spec.openQuestions.map((q) => q.question), ...spec.compliance.map((c) => c.item), ...spec.edgeCases.map((e) => `${e.case} ${e.handling}`)].join(' ').toLowerCase();
  const specIds = new Set([...spec.risks.flatMap((r) => r.findingIds), ...spec.compliance.flatMap((c) => c.findingIds)]);
  const words = (t: string) => t.toLowerCase().match(/[a-z0-9]{4,}/g) ?? [];
  const carried = research.filter((r) => r.findingIds.some((id) => specIds.has(id)) || words(r.risk).filter((w) => specText.includes(w)).length >= Math.min(2, words(r.risk).length));
  const missing = research.filter((r) => !carried.includes(r));
  if (research.length) add('C5', 'Every risk from the research is in the spec', carried.length, research.length, missing.length ? `Missing: ${missing.map((r) => `"${r.risk}"`).join(', ')}.` : `All ${research.length} research risks appear.`, `Add ${missing.map((r) => `"${r.risk}" (${r.severity})`).join(', ')} to risks with a mitigation and an owner.`);
  return out;
}
