import { callAgent, parseJsonLoose, type AgentCall, type AgentResult } from '../llm.js';
import { contextBlock, indexFindings, type IndexedFinding, type Review, type RunState, type Spec, type SpecRequirement } from '../state.js';
import { excluded } from './verifier.js';

/**
 * SPEC WRITER - turns the approved Discovery Brief into a product spec (PRD) for the segment you approved.
 *
 * Reads:  everything you told the team, your approval (segment + note), the Discovery Brief (problem, demand,
 *         competitors, users, risks, open checks) and every finding that passed the fact-check, with its id.
 *         On a rewrite it also reads its previous version and what the critic (or you) asked it to fix.
 * Writes: a Spec: problem, persona, why us, goals with measurable targets, non-goals, user stories,
 *         requirements with acceptance criteria, the main flow, edge cases, risks with mitigations,
 *         compliance items, open questions with owners, assumptions and the MVP scope.
 *
 * Anything that rests on the research cites finding ids. Code removes ids that don't exist (or that failed
 * the fact-check), and a requirement left with no evidence is marked an "assumption" instead of a fact.
 */
export const OWNERS = ['Product', 'Engineering', 'Design', 'Compliance', 'Legal', 'Risk', 'Security', 'Business', 'Data', 'Operations', 'UX research'];

export type Caller = (call: AgentCall) => Promise<AgentResult>;

export async function writeSpec(state: RunState, opts: { previous?: Spec; review?: Review; feedback?: string; call?: Caller } = {}): Promise<Spec> {
  const call = opts.call ?? callAgent;
  const a = state.approval;
  const syn = state.synthesis;
  if (!a?.approved || !a.segment) throw new Error('Spec writer: this run is not approved for a segment yet.');
  if (!syn) throw new Error('Spec writer: this run has no Discovery Brief.');
  const findings = indexFindings(state).filter((f) => !excluded(f));
  const version = (opts.previous?.version ?? 0) + 1;

  const list = findings.map((f) => `${f.id} [${f.role}${f.check ? `, fact-check: ${f.check.support}` : ''}${f.asOf ? `, as of ${f.asOf}` : ''}] ${f.claim}`).join('\n');
  const cite = (ids?: string[]) => (ids?.length ? ` (${ids.join(', ')})` : '');
  const brief = [
    `RECOMMENDATION: ${syn.recommendation ?? syn.verdict}. ${syn.headline ?? ''} ${syn.bottomLine ?? ''}`.trim(),
    `PROBLEM: ${syn.problem}${cite(syn.problemFindingIds)}`,
    syn.demand ? `DEMAND (${syn.demand.answer ?? '?'}): ${syn.demand.summary}${syn.demand.metrics.map((m) => ` | ${m.value} ${m.label}${cite(m.findingIds)}`).join('')}` : '',
    syn.users ? `USERS: ${syn.users.answer ?? ''}. ${syn.users.summary}${cite(syn.users.findingIds)}` : '',
    syn.competition ? `COMPETITION (${syn.competition.answer ?? '?'}): ${syn.competition.summary}\n${syn.competition.players.map((p) => `- ${p.name} [${p.kind ?? 'same'}]: offers ${p.offers}; gap: ${p.gap}${cite(p.findingIds)}`).join('\n')}` : '',
    (() => { const seg = syn.segments.find((g) => g.name.toLowerCase() === String(a.segment).toLowerCase()); return seg ? `APPROVED SEGMENT IN THE RESEARCH: ${seg.name}: ${seg.why}${cite(seg.findingIds)}${seg.rules ? `. Rules for this segment: ${seg.rules}${seg.rulesWhy ? ` (${seg.rulesWhy})` : ''}` : ''}${seg.evidence ? `. Evidence is ${seg.evidence === 'direct' ? 'about this segment itself' : 'about a neighbouring or broader group, not this segment'}` : ''}.` : `APPROVED SEGMENT IN THE RESEARCH: "${a.segment}" is not one of the segments the research proposed (${syn.segments.map((g) => g.name).join('; ')}), so treat evidence about it as indirect.`; })(),
    syn.risks?.length ? `RISKS:\n${syn.risks.map((r) => `- [${r.severity}] ${r.risk}: ${r.why}${cite(r.findingIds)}`).join('\n')}` : '',
    syn.assumptions?.length ? `ASSUMPTIONS AND WHAT THE RESEARCH DID TO THEM (link requirements to the ones they depend on):\n${syn.assumptions.map((x) => `- ${x.id} [${x.kind}, ${x.status}] ${x.text}: ${x.why}${cite(x.findingIds)}`).join('\n')}` : '',
    syn.nextSteps?.length ? `CHECKS STILL OPEN:\n${syn.nextSteps.map((n) => `- ${n.action} (${n.owner}): ${n.why}`).join('\n')}` : '',
    syn.gaps.length ? `STILL UNKNOWN:\n- ${syn.gaps.join('\n- ')}` : '',
    `KEY FACTS:\n${syn.keyFacts.map((k) => `- ${k.statement}${cite(k.findingIds)}`).join('\n')}`,
  ].filter(Boolean).join('\n\n');

  let rewrite = '';
  if (opts.previous) {
    const { dropped: _d, model: _m, at: _a, feedback: _f, version: _v, ...prev } = opts.previous;
    const fixes = (opts.review?.items ?? []).filter((i) => i.result !== 'pass').map((i) => `- [${i.result}] ${i.check}: ${i.note}${i.fix ? ` FIX: ${i.fix}` : ''}`);
    rewrite = `\n\nTHIS IS A REWRITE (version ${version}). Your previous version:\n${JSON.stringify(prev)}\n\n${fixes.length ? `The critic scored it ${opts.review?.score}/100 and found these problems. Fix every one, and keep what was already good:\n${fixes.join('\n')}` : ''}${opts.feedback ? `\n\nTHE PRODUCT MANAGER'S OWN FEEDBACK (this comes first; follow it):\n${opts.feedback}` : ''}`;
  }

  const prompt = `You are a senior product manager writing the product spec (PRD) for a feature your research team has investigated and your lead has approved.

${contextBlock(state)}

APPROVED FOR SEGMENT: ${a.segment}${a.note ? `\nNOTE FROM THE PRODUCT LEAD: ${a.note}` : ''}

THE DISCOVERY BRIEF (what the research concluded):
${brief}

FINDINGS (fact-checked; cite them by id):
${list}${rewrite}

Rules:
- Write for the approved segment only. Engineers, designers and compliance will build from this, so be concrete and testable. Plain words, no buzzwords (no "seamless", "leverage", "robust", "holistic").
- Whenever a statement rests on the research, cite finding ids, e.g. ["C2", "R1"]. Never cite an id that isn't in the list. Never invent a number, competitor or regulation; if the findings don't give it, say it's unknown or put it in openQuestions.
- "whyUs": how this differs from what the competitors in the brief already offer (name them), citing ids. If nothing differs, say so honestly.
- "goals": 2-4, and at least one must be a guardrail: a safety, quality or cost metric that must NOT get worse because of this feature (e.g. fraud or abuse, errors, complaints, losses), with a threshold. Each needs a measurable "metric" and a "target" with a number and a time frame (e.g. "30% of eligible users try it within 6 months of launch"). "baseline": the current number if a finding gives it, else "unknown - measure before launch". Targets are proposals, not facts: don't cite ids for them unless a finding supports the number, and when there is no baseline, list the target in "assumptions" too.
- "nonGoals": 2-5 things deliberately out of scope.
- "stories": 3-6 user stories for the segment.
- "requirements": 6-12, each "must", "should" or "could", each with 2-4 acceptance criteria a tester could check (Given/When/Then or a measurable condition). "basis": "evidence" with findingIds when the research supports it, otherwise "assumption" with []. "assumptionIds": the assumptions above (A1...) the requirement depends on, so that if one is disproved, everyone knows what to revisit.
- "jobToBeDone": one line, "When <situation>, I want to <motivation>, so I can <outcome>".
- "currentJourney": 3-6 steps of how the segment does this today, each with its "pain" (what costs them time, money or risk). "flow" is the future journey with this feature.
- "dependencies": 2-8 things this needs from outside the team: other teams, internal systems, partners or vendors, data, and approvals (regulatory, legal, risk), each with "kind" (team|system|partner|data|approval) and an owner.
- "nfrs": 4-8 non-functional requirements with numbers where they matter: performance (e.g. "p95 response under 2 s"), availability, security, privacy and data retention, accessibility, scale.
- "analytics": 4-8 events to track, each with "when" it fires and its "properties"; they must be enough to measure every goal.
- "rollout": 2-4 phases (internal pilot, limited group, general), each with "who" gets it and "exitCriteria" to move on. "rollback": one or two sentences on how to switch it off safely and what happens to work in flight.
- Failure states: the edge cases must cover what happens when a call times out, a result arrives late or twice, two systems disagree, and a third party is down, wherever the flow has such a step.
- "flow": the main journey, 4-8 steps in order.
- "edgeCases": 4-8: failures, timeouts, wrong device, security attacks, accessibility, poor network, whatever applies.
- Check every requirement against how the segment really works: never add a rule that blocks or frustrates them in normal use.
- Rules must cover the segment. For every rule or limit in the findings, compare who it covers with the approved segment. If it covers a different or narrower group, or the findings don't say, do not assume permission: make it the first open question (owner: Compliance), add it to risks with what the product does if the answer is yes and if it is no, and keep the MVP inside what is clearly allowed.
- Evidence must be about the segment. When the cited findings describe a different or broader group than the approved segment, say so in the problem or persona, and list "the problem is the same for <segment>" in assumptions.
- Get the mechanics right. For every fee, approval, check and settlement step, say which party does it or pays it (our product, the customer, the counterparty, a partner, the network or a regulator), as the findings state. Only write requirements for what our product does; other parties' obligations go in flow, risks or compliance.
- Hard limits. When the findings give limits of the channel or platform (amounts, caps, quotas, sizes, rates), the requirements and edge cases must respect them. When the use case may exceed a limit and no finding gives it, add an open question.
- Fit today's way of working. "persona.context" says how the segment does this job today (tools, channel, volumes). The flow must be realistic for their scale; if most of their volume goes another way, say which part this feature serves.
- Be consistent. A threshold, amount, name or date must be the same everywhere it appears.
- "risks": every risk in the brief (all blockers and unclear ones must appear), plus any the spec itself creates. At least 3. Each with a concrete mitigation (a control or design choice that lowers the risk; \"review\" or \"consult\" alone is not a mitigation, it goes in openQuestions), and for a risk that decides whether the feature is allowed at all, say what the product does in either outcome. Owner from: ${OWNERS.join(', ')}.
- "compliance": the regulations or rules the findings name that this must meet, citing ids. Don't name a rule no finding mentions; put "which rules apply?" in openQuestions instead. When the only source for a rule is a blog, forum or vendor page rather than the regulator or an official body, add "(verify against the official text)" to the item.
- "openQuestions": what must be answered before or during build, each with an owner from the list above. Include the open checks from the brief.
- "assumptions": what this spec assumes but the research did not prove.
- "scope": "mvp" = the smallest version that tests the riskiest assumption and fits the constraints; "later" = the rest.

Return JSON only:
{
  "title": "short feature name",
  "oneLiner": "what we're building and for whom, one sentence",
  "problem": "2-3 sentences", "problemFindingIds": ["..."],
  "persona": { "who": "...", "context": "how they do this job today (tools, channel, volumes) and what bothers them", "findingIds": ["..."] },
  "whyUs": { "text": "...", "findingIds": ["..."] },
  "goals": [ { "goal": "...", "metric": "...", "target": "...", "baseline": "...", "findingIds": [] } ],
  "nonGoals": ["..."],
  "stories": [ { "asA": "...", "iWant": "...", "soThat": "..." } ],
  "jobToBeDone": "When ..., I want to ..., so I can ...",
  "currentJourney": [ { "step": "...", "pain": "..." } ],
  "requirements": [ { "text": "...", "priority": "must|should|could", "acceptance": ["..."], "basis": "evidence|assumption", "findingIds": [], "assumptionIds": [] } ],
  "flow": [ { "step": "...", "detail": "..." } ],
  "edgeCases": [ { "case": "...", "handling": "..." } ],
  "risks": [ { "risk": "...", "mitigation": "...", "owner": "...", "findingIds": [] } ],
  "compliance": [ { "item": "...", "findingIds": ["..."] } ],
  "openQuestions": [ { "question": "...", "owner": "..." } ],
  "assumptions": ["..."],
  "scope": { "mvp": ["..."], "later": ["..."] },
  "dependencies": [ { "item": "...", "kind": "team|system|partner|data|approval", "owner": "..." } ],
  "nfrs": [ { "area": "...", "requirement": "..." } ],
  "analytics": [ { "event": "...", "when": "...", "properties": ["..."] } ],
  "rollout": [ { "phase": "...", "who": "...", "exitCriteria": "..." } ],
  "rollback": "..."
}`;

  let last = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await call({ agent: `spec-writer:v${version}${attempt > 1 ? ':retry' : ''}`, tier: 'flash', json: true, thinking: 'medium', prompt: attempt === 1 ? prompt : `${prompt}\n\nYour previous answer could not be used (${last}). Return the JSON object only.`, trace: state.trace });
    try {
      const raw = parseJsonLoose<Record<string, unknown>>(res.text);
      const spec = clean(raw, findings, { version, segment: a.segment, model: res.model, feedback: opts.feedback, assumptionIds: (syn.assumptions ?? []).map((x) => x.id) });
      if (!spec.requirements.length || !spec.problem) throw new Error('no requirements or no problem statement');
      return spec;
    } catch (err) {
      last = (err as Error).message;
    }
  }
  throw new Error(`Spec writer could not produce a usable spec: ${last}`);
}

/** Normalises the model's answer: real finding ids only, ids for stories and requirements, owners from the list. */
export function clean(raw: any, findings: IndexedFinding[], meta: { version: number; segment: string; model: string; feedback?: string; assumptionIds?: string[] }): Spec {
  const knownAsm = new Set(meta.assumptionIds ?? []);
  const valid = new Set(findings.map((f) => f.id));
  let dropped = 0;
  const ids = (list: unknown): string[] => {
    if (!Array.isArray(list)) return [];
    const all = list.map(String);
    const ok = all.filter((i) => valid.has(i));
    dropped += all.length - ok.length;
    return [...new Set(ok)];
  };
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());
  const arr = (v: unknown): any[] => (Array.isArray(v) ? v : []);
  const owner = (v: unknown) => OWNERS.find((o) => o.toLowerCase() === str(v).toLowerCase()) ?? (str(v) || 'Product');
  const requirements: SpecRequirement[] = arr(raw.requirements).filter((r) => str(r?.text)).map((r, i) => {
    const f = ids(r.findingIds);
    return {
      id: `R${i + 1}`,
      text: str(r.text),
      priority: (['must', 'should', 'could'] as const).includes(r.priority) ? r.priority : 'should',
      acceptance: arr(r.acceptance).map(str).filter(Boolean),
      basis: r.basis === 'evidence' && f.length ? 'evidence' : 'assumption',
      findingIds: f,
      assumptionIds: [...new Set(arr(r.assumptionIds).map(str).filter((x) => knownAsm.has(x)))],
    };
  });
  return {
    version: meta.version,
    title: str(raw.title) || 'Untitled spec',
    oneLiner: str(raw.oneLiner),
    problem: str(raw.problem),
    problemFindingIds: ids(raw.problemFindingIds),
    segment: meta.segment,
    persona: { who: str(raw.persona?.who), context: str(raw.persona?.context), findingIds: ids(raw.persona?.findingIds) },
    whyUs: { text: str(raw.whyUs?.text ?? raw.whyUs), findingIds: ids(raw.whyUs?.findingIds) },
    goals: arr(raw.goals).filter((g) => str(g?.goal)).map((g) => ({ goal: str(g.goal), metric: str(g.metric), target: str(g.target), baseline: str(g.baseline) || 'unknown - measure before launch', findingIds: ids(g.findingIds) })),
    nonGoals: arr(raw.nonGoals).map(str).filter(Boolean),
    stories: arr(raw.stories).filter((s) => str(s?.iWant)).map((s, i) => ({ id: `S${i + 1}`, asA: str(s.asA), iWant: str(s.iWant), soThat: str(s.soThat).replace(/[.\s]+$/, '') })),
    requirements,
    flow: arr(raw.flow).filter((f) => str(f?.step)).map((f) => ({ step: str(f.step), detail: str(f.detail) })),
    edgeCases: arr(raw.edgeCases).filter((e) => str(e?.case)).map((e) => ({ case: str(e.case), handling: str(e.handling) })),
    risks: arr(raw.risks).filter((r) => str(r?.risk)).map((r) => ({ risk: str(r.risk), mitigation: str(r.mitigation), owner: owner(r.owner), findingIds: ids(r.findingIds) })),
    compliance: arr(raw.compliance).filter((c) => str(c?.item)).map((c) => ({ item: str(c.item), findingIds: ids(c.findingIds) })),
    openQuestions: arr(raw.openQuestions).filter((q) => str(q?.question)).map((q) => ({ question: str(q.question), owner: owner(q.owner) })),
    assumptions: arr(raw.assumptions).map(str).filter(Boolean),
    scope: { mvp: arr(raw.scope?.mvp).map(str).filter(Boolean), later: arr(raw.scope?.later).map(str).filter(Boolean) },
    jobToBeDone: str(raw.jobToBeDone),
    currentJourney: arr(raw.currentJourney).filter((j) => str(j?.step)).map((j) => ({ step: str(j.step), pain: str(j.pain) })),
    dependencies: arr(raw.dependencies).filter((d) => str(d?.item)).map((d) => ({ item: str(d.item), kind: (['team', 'system', 'partner', 'data', 'approval'] as const).find((k) => k === str(d.kind)) ?? 'system', owner: owner(d.owner) })),
    nfrs: arr(raw.nfrs).filter((n) => str(n?.requirement)).map((n) => ({ area: str(n.area) || 'General', requirement: str(n.requirement) })),
    analytics: arr(raw.analytics).filter((e) => str(e?.event)).map((e) => ({ event: str(e.event), when: str(e.when), properties: arr(e.properties).map(str).filter(Boolean) })),
    rollout: arr(raw.rollout).filter((r) => str(r?.phase)).map((r) => ({ phase: str(r.phase), who: str(r.who), exitCriteria: str(r.exitCriteria) })),
    rollback: str(raw.rollback),
    dropped,
    model: meta.model,
    ...(meta.feedback ? { feedback: meta.feedback } : {}),
    at: new Date().toISOString(),
  };
}
