import { callAgent, parseJsonLoose } from '../llm.js';
import { contextBlock, indexFindings, type IndexedFinding, type ResearcherRole, type RunState, type Synthesis } from '../state.js';
import { ROLE_BRIEFS } from './researcher.js';
import { excluded } from './verifier.js';

/**
 * SYNTHESIZER - reads every researcher's findings and turns them into one picture.
 *
 * Reads:  the brief, every finding (with an id like M1 or C3, its sources' types, confidence and date),
 *         and each researcher's gaps and conflicts.
 * Writes: a Synthesis: a verdict, the problem worth solving, candidate target segments, key facts,
 *         where sources disagree, what is still unknown, and (first round only) up to 3 follow-up
 *         questions sent back to the researchers.
 *
 * Every statement must point at finding ids. Code checks them: a statement citing no real finding is
 * dropped, and if the problem statement or the segments end up with no evidence, the model is asked
 * once more with the problems listed (the same small evaluator loop as the planner).
 */
export async function synthesize(state: RunState, round: number, opts: { noFollowUps?: boolean } = {}): Promise<Synthesis> {
  const all = indexFindings(state);
  // Findings the fact-check found unsupported or off-topic are left out entirely, so nothing can cite them.
  const findings = all.filter((f) => !excluded(f));
  const left = all.filter(excluded);
  if (!findings.length) throw new Error(all.length ? 'Synthesizer: every finding failed the fact-check (unsupported or off-topic), so there is nothing to build on.' : 'Synthesizer: the researchers returned no findings with sources, so there is nothing to synthesize.');
  const { researchers } = state.input;
  const b = state.brief;
  const missing = researchers.filter((r) => !state.reports[r]);
  const canFollowUp = round === 1 && !state.followUpsDone && !opts.noFollowUps && state.input.depth !== 'quick';

  const list = findings
    .map((f) => {
      const c = f.check;
      const tags = [
        `${f.role}, ${f.confidence}${f.asOf ? `, as of ${f.asOf}` : ''}`,
        f.stance === 'against' ? 'argues AGAINST the idea' : '',
        `sources: ${[...new Set(f.sources.map((s) => s.type ?? 'other'))].join('/')}${c?.independent != null ? `, ${c.independent} independent` : ''}`,
        c ? `fact-check: ${c.support}${c.support === 'partly' ? ` (${c.note})` : ''}` : '',
        c?.scope && (c.scope.group === 'broader' || c.scope.group === 'different') ? `source is about a ${c.scope.group} group${c.scope.note ? `: ${c.scope.note}` : ''}` : '',
        c?.stale ? 'OUT OF DATE' : '',
        c?.undated ? 'no date: may be out of date' : '',
      ].filter(Boolean);
      return `${f.id} [${tags.join('; ')}] ${f.claim}`;
    })
    .join('\n');
  const notes = researchers
    .map((r) => {
      const rep = state.reports[r];
      if (!rep) return `${r}: NO REPORT (this researcher failed)`;
      return `${r}: gaps: ${rep.gaps.join('; ') || 'none'} | conflicts: ${rep.conflicts.join('; ') || 'none'}`;
    })
    .join('\n');

  const basePrompt = `You are the lead product manager. Your researchers have finished. Turn their findings into one honest picture before anyone writes a spec.

${contextBlock(state)}
${b ? `TARGET USER (planner's guess): ${b.targetUser}\nASSUMPTIONS THE IDEA RESTS ON (judge each one below):\n${b.assumptions.map((a, i) => `A${i + 1} [${b.assumptionKinds?.[i] ?? 'value'}] ${a}`).join('\n')}\n` : ''}
FINDINGS (each has an id; confidence and source types are shown):
${list}

RESEARCHERS' OWN NOTES:
${notes}
${left.length ? `\n${left.length} finding(s) were removed by the fact-check (their source doesn't say it, or they're off-topic). Don't rely on what they claimed.\n` : ''}${missing.length ? `\nMissing research: ${missing.join(', ')}. Say what that leaves unknown.\n` : ''}
Rules:
- Use ONLY the findings above. Every statement must cite the finding ids it rests on, e.g. ["M1", "C3"]. No ids, no statement.
- Low-confidence findings (blogs, videos, forums) may support a statement but must not be its only basis for a figure.
- Each finding was fact-checked against its source. "partly" means something is off (see the note): use it with care, say what is off if it matters, and never take a number from it as exact. "no-text" means it couldn't be checked. Figures older than 2 years must be described as dated.
- Be honest: if the evidence is thin or points against the idea, say so in the verdict. Findings marked "argues AGAINST the idea" must be weighed, not skipped.
- Read evidence the right way round: proof that the problem this idea solves is common or painful supports the idea (it is demand), even when the finding sounds negative or a researcher tagged it "against". Count it against the idea only if it shows the idea itself cannot work or would not be wanted. Examples: idea "one-tap reorder" + "users find reordering clumsy" = FOR. Idea "app showing working EV chargers" + "half of chargers are broken" = FOR. Idea "paid reminder app" + "free reminder apps are everywhere" = AGAINST.
- Competitors that already ship the same feature prove it can be built (feasibility is then "low" or "medium" risk, never "high") and that some users use it (partial evidence for value). They argue against the idea only if users are already well served and the idea adds nothing; for a feature inside an existing product, catching up with competitors is often a reason to build.
- Calibrate the call. "drop" needs evidence that the idea cannot work or won't be wanted (a blocker, users clearly well served by free or bundled options, falling demand), not just that competitors exist. "pursue" fits a cheap, proven pattern with demand evidence and no blocker, even if some details still need testing. Missing research is a reason for "investigate", not "drop".
- Judge the idea exactly as stated. Do not add features, prices, business models or users it did not mention (for example, do not call it "paid" if no price was given). If something like pricing matters and is unknown, make it an open question.
- Evidence about a wider or different group, or another place, does not prove the claim for the target users: say so where it matters. Out-of-date or undated rules and prices must not be the only basis for a conclusion.
- "assumptions": one entry per assumption above (A1, A2...), with "status": "proven" (a confirmed finding about this very group shows it), "partly" (some evidence, or evidence about a neighbouring group), "unproven" (no finding settles it) or "contradicted" (a finding shows it is false), "why" in at most 20 words, and the findingIds. Demand for the parts (the channel is popular, the product type exists) does not prove demand for this combination: that is "partly" at best.
- "segments": 1-3 candidate target segments, strongest evidence first. A segment needs evidence that these people have the problem or want a solution (pain, demand, usage, willingness to pay). Technical fit alone (for example "the technology works best for them") is not enough: mention it in "why" only as support. If no segment has demand evidence, give the most plausible one and say in "why" that demand is unproven. For each segment also give "rules": "allowed" if the rule findings clearly cover this group, "excluded" if a rule's stated scope leaves this group out (e.g. a rule written for individuals, when the segment is companies), "unclear" if no finding settles it; with "rulesWhy" in one sentence. And "evidence": "direct" if the cited findings are about this group itself, "indirect" if they are about a neighbouring or broader group.
- "conflicts": where findings disagree, and what that changes.
- "recommendation": "pursue" only if there is evidence of demand AND no blocker risk AND no "rules" assumption is unproven or contradicted; "drop" if the evidence points against the idea or a blocker cannot realistically be removed; otherwise "investigate". Match it to the evidence, not to optimism.
- Write for a busy executive who reads for 30 seconds. Short, plain words, no jargon, no hedging stacks. Say the concrete thing ("HDFC and ICICI already let customers do this"), not the abstraction ("competitor presence shows market viability"). Avoid words like viability, addressable, leverage, robust, synergy, ecosystem.
- "headline": the answer in ONE line of at most 14 words, e.g. "Worth exploring, but RBI's login rules must be cleared first."
- "bottomLine": at most 40 words: what to do, the main reason, and the biggest thing that could change it.
- "reasons": 3 reasons, each at most 18 words, each citing finding ids, each with "direction": "for" (supports doing it), "against" (argues against) or "unknown" (an open question that could swing it). Include at least one "against" or "unknown".
- "demand": how big the need is. "answer": "strong" (clear evidence people want this), "some" (indirect evidence), "unproven" (no direct evidence either way) or "weak" (evidence people don't want it). "summary" at most 30 words. "metrics": up to 3 numbers copied exactly as a finding states them (value like "262M", label like "mobile banking users, Mar 2025"). Never compute, round or invent a number. Use [] if no finding gives a number.
- "competition": who already offers this or something close. One row per company a finding names, never leaving one out. "kind": "same" = offers this feature in this market and industry; "similar" = a close version, or the same idea in another industry (e.g. a messaging app's web login). "offers" = what they do, in plain words; "since" = when it launched if a finding says so, else ""; "gap" = what they do NOT do that this idea would (our opening), or "none found". "answer" counts only "same" rows: "crowded" (3+), "some" (1-2), "open" (none). "summary" at most 25 words and must name the "same" companies. Use [] if no finding names a company.
- "users": "answer" = who would use it, in at most 6 words (e.g. "Customers who bank on desktop and app"); "summary" (at most 30 words) = what the evidence says about their pain, behaviour or objections, citing finding ids. If there is no user evidence, say so plainly.
- "risks": 1-5 risks, each "risk" at most 8 words and "why" at most 20 words. severity "blocker" = stops launch until resolved and no known way around it (e.g. a regulation that forbids it), "manageable" = a finding names a fix or mitigation (even if it still has to be built and tested), "unclear" = not enough evidence to judge. A serious risk with a documented mitigation is "manageable", not "blocker". Competition, saturation, commoditization or price pressure is never a blocker (it is "manageable": it calls for a differentiator). A rule that allows the product under conditions (consent, audits, licences, disclosures, data localisation) is "manageable"; only a rule that forbids it for these users, with no known way around, is a "blocker".
- "nextSteps": 2-4 concrete checks, each "action" at most 15 words, that would most change the decision, each with an owner (one of: Compliance, Legal, UX research, Engineering, Business, Data) and why it matters. These are things a person does (call, test, read a regulation), not more web searches.
- "gaps": what is still unknown that matters for the decision.
- "bets": the four bets every product makes (Marty Cagan's four risks). For each, "risk": "low" (evidence says this bet is safe), "medium" (some evidence, some doubt) or "high" (no evidence, or evidence against); "why" at most 18 words; findingIds ([] if no evidence, which usually means "high"). value = people want it and would use it; usability = they can figure it out and it fits how they work; feasibility = it can be built and secured with known technology; viability = it works for the business: regulation, legal, cost, brand. Be honest: desk research rarely makes value or usability "low". Judge feasibility from what has been built: if competitors already ship this, it is not "high".
- "whyNow": what makes this the right moment (a regulation, a competitor move, a technology or usage shift), at most 25 words, citing findingIds. If no finding gives a timing reason, say "No timing pressure found in the research." with [].
- "successMetric": the one number that would show this worked for the business (e.g. "share of desktop logins done by QR"), and in "why" at most 15 words on why that number. A proposal, not a finding: no ids.
- "decisionPaths": 2-3 lines on what would change the answer, each tied to an open check: "if" (at most 14 words, e.g. "Compliance confirms a QR scan from the app counts as a login factor"), "then" (pursue|investigate|drop) and "action" (at most 12 words, what to do next in that case).
${canFollowUp ? `- "followUps": at most 3 questions worth one more round of web research, only for gaps that would change the decision. Each goes to one researcher: ${researchers.filter((r) => state.reports[r]).join(', ')} (${researchers.filter((r) => state.reports[r]).map((r) => `${r} = ${ROLE_BRIEFS[r]}`).join('; ')}). Use [] if none are needed.` : '- "followUps": [] (the follow-up round has already been used).'}

Return JSON only:
{
  "verdict": "promising|mixed|weak",
  "verdictWhy": "1-2 sentences",
  "problem": "the problem worth solving, as the evidence shows it, 2-3 sentences",
  "problemFindingIds": ["..."],
  "segments": [ { "name": "...", "why": "...", "findingIds": ["..."], "rules": "allowed|unclear|excluded", "rulesWhy": "...", "evidence": "direct|indirect" } ],
  "keyFacts": [ { "statement": "...", "findingIds": ["..."] } ],
  "conflicts": [ { "topic": "...", "note": "...", "findingIds": ["..."] } ],
  "gaps": ["..."],
  "followUps": [ { "role": "market|competitors|users|risks", "question": "...", "why": "..." } ],
  "recommendation": "pursue|investigate|drop",
  "headline": "...",
  "bottomLine": "...",
  "reasons": [ { "text": "...", "direction": "for|against|unknown", "findingIds": ["..."] } ],
  "demand": { "answer": "strong|some|unproven|weak", "summary": "...", "metrics": [ { "value": "...", "label": "...", "findingIds": ["..."] } ], "findingIds": ["..."] },
  "competition": { "answer": "crowded|some|open", "summary": "...", "players": [ { "name": "...", "kind": "same|similar", "offers": "...", "since": "...", "gap": "...", "findingIds": ["..."] } ] },
  "users": { "answer": "...", "summary": "...", "findingIds": ["..."] },
  "risks": [ { "risk": "...", "severity": "blocker|manageable|unclear", "why": "...", "findingIds": ["..."] } ],
  "nextSteps": [ { "action": "...", "owner": "...", "why": "..." } ],
  "bets": { "value": { "risk": "low|medium|high", "why": "...", "findingIds": [] }, "usability": { ... }, "feasibility": { ... }, "viability": { ... } },
  "whyNow": { "text": "...", "findingIds": [] },
  "successMetric": { "metric": "...", "why": "..." },
  "decisionPaths": [ { "if": "...", "then": "pursue|investigate|drop", "action": "..." } ],
  "assumptions": [ { "id": "A1", "status": "proven|partly|unproven|contradicted", "why": "...", "findingIds": ["..."] } ]
}`;

  let prompt = basePrompt;
  let problems: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await callAgent({ agent: attempt === 1 ? `synthesizer:r${round}` : `synthesizer:r${round}:retry`, tier: 'flash', json: true, thinking: 'medium', prompt, trace: state.trace });
    let raw: Partial<Synthesis> | undefined;
    try {
      raw = parseJsonLoose<Partial<Synthesis>>(res.text);
    } catch {
      problems = ['The answer was not valid JSON.'];
    }
    if (raw) {
      const out = check(raw, findings, researchers, state, round, canFollowUp);
      problems = out.problems;
      if (!problems.length) return { ...out.synthesis, modelRecommendation: out.synthesis.recommendation, excludedIds: left.map((f) => f.id) };
    }
    prompt = `${basePrompt}\n\nYour previous answer had these problems. Fix them:\n- ${problems.join('\n- ')}`;
  }
  throw new Error(`Synthesizer could not produce a grounded synthesis: ${problems.join('; ')}`);
}

/** Keeps only statements that cite real finding ids; reports what is still broken. */
function check(
  raw: Partial<Synthesis>,
  findings: IndexedFinding[],
  researchers: ResearcherRole[],
  state: RunState,
  round: number,
  canFollowUp: boolean,
): { synthesis: Synthesis; problems: string[] } {
  const ids = new Set(findings.map((f) => f.id));
  let dropped = 0;
  const real = (list: unknown): string[] => (Array.isArray(list) ? list.map(String).filter((id) => ids.has(id)) : []);
  const keep = <T extends { findingIds: string[] }>(items: T[]): T[] =>
    items.filter((it) => {
      if (it.findingIds.length) return true;
      dropped++;
      return false;
    });

  const segments = keep(
    (raw.segments ?? [])
      .map((s) => ({
        name: String(s.name ?? '').trim(),
        why: String(s.why ?? '').trim(),
        findingIds: real(s.findingIds),
        ...(['allowed', 'unclear', 'excluded'].includes(String(s.rules)) ? { rules: s.rules as 'allowed' | 'unclear' | 'excluded', rulesWhy: String(s.rulesWhy ?? '').trim() } : {}),
        ...(['direct', 'indirect'].includes(String(s.evidence)) ? { evidence: s.evidence as 'direct' | 'indirect' } : {}),
      }))
      .filter((s) => s.name),
  ).slice(0, 3);
  const keyFacts = keep((raw.keyFacts ?? []).map((k) => ({ statement: String(k.statement ?? '').trim(), findingIds: real(k.findingIds) })).filter((k) => k.statement));
  const conflicts = keep((raw.conflicts ?? []).map((c) => ({ topic: String(c.topic ?? '').trim(), note: String(c.note ?? '').trim(), findingIds: real(c.findingIds) })).filter((c) => c.topic));
  const available = researchers.filter((r) => state.reports[r]);
  const followUps = canFollowUp
    ? (raw.followUps ?? [])
        .filter((f) => available.includes(f.role) && String(f.question ?? '').trim())
        .map((f) => ({ role: f.role, question: String(f.question).trim(), why: String(f.why ?? '').trim() }))
        .slice(0, 3)
    : [];
  const verdict = (['promising', 'mixed', 'weak'] as const).includes(raw.verdict as Synthesis['verdict']) ? (raw.verdict as Synthesis['verdict']) : 'mixed';

  const synthesis: Synthesis = {
    round,
    verdict,
    verdictWhy: String(raw.verdictWhy ?? '').trim(),
    problem: String(raw.problem ?? '').trim(),
    problemFindingIds: real(raw.problemFindingIds),
    segments,
    keyFacts,
    conflicts,
    gaps: (raw.gaps ?? []).map(String).filter(Boolean),
    followUps,
    dropped,
    ...briefFields(raw, real, keep, findings, state),
  };
  const problems: string[] = [];
  if (!synthesis.problem) problems.push('"problem" is empty.');
  else if (!synthesis.problemFindingIds.length) problems.push('"problemFindingIds" must list the ids of the findings the problem statement rests on.');
  if (!segments.length) problems.push('Give at least one segment, each citing the finding ids behind it.');
  if (!keyFacts.length) problems.push('Give the key facts, each citing finding ids.');
  if (!synthesis.bottomLine) problems.push('"bottomLine" is empty.');
  if (!synthesis.reasons?.length) problems.push('Give 2-4 "reasons", each citing finding ids.');
  return { synthesis, problems };
}

type Real = (list: unknown) => string[];
type Keep = <T extends { findingIds: string[] }>(items: T[]) => T[];
const str = (v: unknown) => String(v ?? '').trim();

/**
 * The Discovery Brief fields, checked the same way: every reason, metric, player and risk must cite a real finding.
 * Metric values must appear word for word in a cited finding's claim, so a number can't be invented or rounded.
 */
function briefFields(raw: Partial<Synthesis>, real: Real, keep: Keep, findings: IndexedFinding[], state?: RunState): Partial<Synthesis> {
  const byId = new Map(findings.map((f) => [f.id, f]));
  const norm = (t: string) => t.toLowerCase().replace(/[\s,]/g, '');
  const rec = (['pursue', 'investigate', 'drop'] as const).includes(raw.recommendation as 'pursue')
    ? raw.recommendation
    : raw.verdict === 'promising' ? 'pursue' : raw.verdict === 'weak' ? 'drop' : 'investigate';
  const d = raw.demand;
  const c = raw.competition;
  const u = raw.users;
  const metrics = keep((d?.metrics ?? []).map((m) => ({ value: str(m.value), label: str(m.label), findingIds: real(m.findingIds) })).filter((m) => m.value))
    .filter((m) => {
      // the number in the value (e.g. "262" from "262M") must appear in a cited finding's claim
      const num = m.value.match(/\d[\d,.]*/)?.[0]?.replace(/,/g, '').replace(/\.$/, '');
      return m.findingIds.some((id) => {
        const claim = norm(byId.get(id)?.claim ?? '');
        return claim.includes(norm(m.value)) || (!!num && claim.includes(num));
      });
    })
    .slice(0, 3);
  const sev = (v: unknown): 'blocker' | 'manageable' | 'unclear' => ((['blocker', 'manageable', 'unclear'] as const).includes(v as 'blocker') ? (v as 'blocker') : 'unclear');
  // guardrail in code: competition is a market risk, never a launch blocker (a blocker can hold a "Don't build" on thin evidence)
  const MARKET_RISK = /compet|saturat|commodit|crowded|incumbent|rival|market share|price war|pricing pressure|bundl|me-too|undifferentiat/i;
  const severityOf = (r: { risk?: string; why?: string; severity?: unknown }) => {
    const s = sev(r.severity);
    return s === 'blocker' && MARKET_RISK.test(`${r.risk ?? ''}`) ? 'manageable' : s;
  };
  return {
    recommendation: rec,
    headline: str(raw.headline),
    bottomLine: str(raw.bottomLine),
    reasons: keep((raw.reasons ?? []).map((r) => ({ text: str(r.text), direction: pick(r.direction, ['for', 'against', 'unknown'] as const, 'unknown'), findingIds: real(r.findingIds) })).filter((r) => r.text)).slice(0, 4),
    demand: d ? { answer: pick(d.answer, ['strong', 'some', 'unproven', 'weak'] as const, metrics.length ? 'some' : 'unproven'), summary: str(d.summary), metrics, findingIds: real(d.findingIds) } : undefined,
    competition: c ? competitionOf(c, keep, real, state) : undefined,
    users: u ? { answer: str(u.answer), summary: str(u.summary), findingIds: real(u.findingIds) } : undefined,
    risks: keep((raw.risks ?? []).map((r) => ({ risk: str(r.risk), severity: severityOf(r), why: str(r.why), findingIds: real(r.findingIds) })).filter((r) => r.risk)).slice(0, 5),
    nextSteps: (raw.nextSteps ?? []).map((n) => ({ action: str(n.action), owner: str(n.owner) || 'Business', why: str(n.why) })).filter((n) => n.action).slice(0, 5),
    ...withShippedFeasibility(decisionFields(raw, real), c ? competitionOf(c, keep, real, state) : undefined),
    ...(state?.brief?.assumptions.length ? { assumptions: assumptionsOf(raw, real, findings, state) } : {}),
  };
}

/**
 * Guardrail in code: if a cited competitor already offers this same feature, building it is proven possible,
 * so the feasibility bet can't be "high" risk, whatever the model said.
 */
export function withShippedFeasibility(d: Partial<Synthesis>, comp: Synthesis['competition']): Partial<Synthesis> {
  const same = (comp?.players ?? []).filter((p) => p.kind === 'same' && p.findingIds.length);
  if (!d.bets || !same.length || d.bets.feasibility.risk !== 'high') return d;
  const names = same.slice(0, 3).map((p) => p.name).join(', ');
  return { ...d, bets: { ...d.bets, feasibility: { risk: 'medium', why: `${names} already offer this, so it can be built; integration effort is the open question.`, findingIds: [...new Set([...d.bets.feasibility.findingIds, ...same.flatMap((p) => p.findingIds)])] } } };
}

/**
 * Each planner assumption with what the evidence did to it. Code holds the model to its words: "proven" needs a
 * cited finding the fact-check confirmed; "contradicted" and "partly" need cited findings; anything the model
 * skipped is "unproven".
 */
function assumptionsOf(raw: Partial<Synthesis>, real: Real, findings: IndexedFinding[], state: RunState): NonNullable<Synthesis['assumptions']> {
  const b = state.brief!;
  const byId = new Map(findings.map((f) => [f.id, f]));
  const got = new Map(((raw as any).assumptions ?? []).map((a: any) => [String(a?.id), a]));
  return b.assumptions.map((text, i) => {
    const id = `A${i + 1}`;
    const a: any = got.get(id) ?? {};
    const ids = real(a.findingIds);
    let status = pick(a.status, ['proven', 'partly', 'unproven', 'contradicted'] as const, 'unproven');
    let why = str(a.why) || 'Not addressed by the research.';
    const confirmed = ids.some((x) => byId.get(x)?.check?.support === 'supported');
    if (status === 'proven' && !confirmed) {
      status = ids.length ? 'partly' : 'unproven';
      why = `${why} (Held at ${status}: no cited finding is confirmed by its source.)`;
    }
    if ((status === 'partly' || status === 'contradicted') && !ids.length) {
      status = 'unproven';
      why = `${why} (No finding cited.)`;
    }
    return { id, text, kind: b.assumptionKinds?.[i] ?? 'value', status, why, findingIds: ids };
  });
}

/** The decision view: the four bets, why now, the success metric and what would change the answer. Unbacked bets count as high risk. */
function decisionFields(raw: Partial<Synthesis>, real: Real): Partial<Synthesis> {
  const out: Partial<Synthesis> = {};
  const b = raw.bets as Partial<NonNullable<Synthesis['bets']>> | undefined;
  if (b && typeof b === 'object') {
    const one = (x: any) => {
      const ids = real(x?.findingIds);
      const risk = pick(x?.risk, ['low', 'medium', 'high'] as const, 'high');
      // a "low risk" claim needs evidence behind it
      return { risk: risk === 'low' && !ids.length ? ('medium' as const) : risk, why: str(x?.why), findingIds: ids };
    };
    out.bets = { value: one(b.value), usability: one(b.usability), feasibility: one(b.feasibility), viability: one(b.viability) };
  }
  if (raw.whyNow) out.whyNow = { text: str((raw.whyNow as any).text ?? raw.whyNow), findingIds: real((raw.whyNow as any).findingIds) };
  if (raw.successMetric && str((raw.successMetric as any).metric)) out.successMetric = { metric: str((raw.successMetric as any).metric), why: str((raw.successMetric as any).why) };
  const paths = (raw.decisionPaths ?? []).map((p: any) => ({ if: str(p?.if), then: pick(p?.then, ['pursue', 'investigate', 'drop'] as const, 'investigate'), action: str(p?.action) })).filter((p) => p.if && p.action).slice(0, 3);
  if (paths.length) out.decisionPaths = paths;
  return out;
}

function pick<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}

/** Competitor rows, with "same" (this feature, this market) apart from "similar"; the crowded/some/open answer is counted in code. */
function competitionOf(c: any, keep: <T extends { findingIds: string[] }>(xs: T[]) => T[], real: (ids: unknown) => string[], state?: RunState): NonNullable<Synthesis['competition']> {
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
  const players = keep(
    ((c.players ?? []) as any[])
      .map((p) => ({ name: str(p.name), kind: (p.kind === 'similar' ? 'similar' : 'same') as 'same' | 'similar', offers: str(p.offers), since: str(p.since), gap: str(p.gap), findingIds: real(p.findingIds) }))
      .filter((p) => p.name),
  ).slice(0, 10);
  const same = players.filter((p) => p.kind === 'same').length;
  return {
    answer: same >= 3 ? 'crowded' : same ? 'some' : 'open',
    summary: str(c.summary),
    players: [...players.filter((p) => p.kind === 'same'), ...players.filter((p) => p.kind === 'similar')],
    checked: state?.reports.competitors?.landscape?.checked ?? [],
  };
}
