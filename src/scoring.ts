/**
 * THE CALL, IN CODE - turns the synthesis into two scores and a gated recommendation, with no model involved,
 * so the same evidence always gives the same answer and every number can be explained.
 *
 *   Case score (0-100): how good the idea looks if the evidence holds - demand, and the four bets
 *     (value, usability, feasibility, viability).
 *   Evidence score (0-100): how far that evidence can be trusted - per cited claim: source authority,
 *     independent corroboration, the fact-check, freshness and whether the source is about the right
 *     group and place; plus how many of the idea's assumptions the research settled.
 *
 *   Gates: hard rules a good case can't outweigh. A blocker risk, rules not shown to allow it for these users,
 *   or no shown demand hold "Build it" back to "Check first"; too little evidence makes the call
 *   "Not enough evidence" (unless the evidence clearly points against the idea).
 *
 * The weights below are judgement, written down so they can be argued with; the benchmark (npm run bench)
 * is how to check them.
 */
import { excluded } from './agents/verifier.js';
import { indexFindings, type Decision, type IndexedFinding, type Recommendation, type RunState, type Synthesis } from './state.js';

const AUTHORITY: Record<string, number> = { official: 1, research: 0.9, news: 0.7, company: 0.6, other: 0.4, blog: 0.35, video: 0.3, forum: 0.3 };
const CONFIDENCE = { high: 1, medium: 0.65, low: 0.35 };
const VERIFIED = { supported: 1, partly: 0.6, unsupported: 0, 'no-text': 0.5 };
const DEMAND = { strong: 90, some: 65, unproven: 40, weak: 15 };
const BET = { low: 90, medium: 55, high: 20 };
const SETTLED = { proven: 1, contradicted: 1, partly: 0.5, unproven: 0 };
export const ENOUGH_EVIDENCE = 40;

/** Which researchers can settle each kind of assumption. One with none of them on the run is "not covered", not "unproven". */
const COVERS: Record<string, string[]> = {
  value: ['market', 'users', 'competitors'],
  usability: ['users'],
  feasibility: ['competitors', 'risks'],
  viability: ['market', 'risks'],
  rules: ['risks'],
};

/** Every finding id the synthesis rests on. */
export function citedIds(syn: Synthesis): Set<string> {
  return new Set([
    ...syn.problemFindingIds,
    ...syn.segments.flatMap((s) => s.findingIds),
    ...syn.keyFacts.flatMap((k) => k.findingIds),
    ...(syn.reasons ?? []).flatMap((r) => r.findingIds),
    ...(syn.demand?.findingIds ?? []),
    ...(syn.demand?.metrics ?? []).flatMap((m) => m.findingIds),
    ...(syn.competition?.players ?? []).flatMap((p) => p.findingIds),
    ...(syn.users?.findingIds ?? []),
    ...(syn.risks ?? []).flatMap((r) => r.findingIds),
    ...(syn.assumptions ?? []).flatMap((a) => a.findingIds),
    ...Object.values(syn.bets ?? {}).flatMap((b) => b.findingIds),
  ]);
}

/** How far one claim can be trusted, 0-1. */
export function claimTrust(f: IndexedFinding): number {
  const c = f.check;
  const authority = Math.max(...f.sources.map((s) => AUTHORITY[s.type ?? 'other'] ?? 0.4));
  const independent = c?.independent ?? c?.sites ?? new Set(f.sources.map((s) => s.url)).size;
  const base = 0.45 * authority + 0.2 * (independent > 1 ? 1 : 0.6) + 0.35 * CONFIDENCE[f.confidence];
  const verified = c ? VERIFIED[c.support] : 0.5;
  const fresh = c?.stale ? 0.6 : c?.undated ? 0.8 : 1;
  const scope = c?.scope && (c.scope.group === 'broader' || c.scope.group === 'different' || c.scope.place === 'different') ? 0.7 : 1;
  return base * verified * fresh * scope;
}

export function decide(state: RunState): Decision | undefined {
  const syn = state.synthesis;
  if (!syn) return undefined;
  const all = indexFindings(state);
  const cited = citedIds(syn);
  const used = all.filter((f) => cited.has(f.id) && !excluded(f));
  const wrongCited = all.filter((f) => cited.has(f.id) && f.check?.human?.verdict === 'wrong');

  // ---- evidence score
  const claims = used.length ? used.reduce((s, f) => s + claimTrust(f), 0) / used.length : 0;
  // a quick run sends only some researchers: assumptions only the others could settle are left out of the score
  // (a settled one still counts: a finding from another researcher may have settled it anyway)
  const asmAll = syn.assumptions ?? [];
  const onRun = new Set<string>(state.input.researchers);
  const isCovered = (a: (typeof asmAll)[number]) => a.status !== 'unproven' || (COVERS[a.kind] ?? ['market']).some((r) => onRun.has(r));
  const uncovered = asmAll.filter((a) => !isCovered(a));
  const asm = asmAll.filter(isCovered);
  const coverage = asm.length ? asm.reduce((s, a) => s + SETTLED[a.status], 0) / asm.length : undefined;
  const missingRoles = state.input.researchers.filter((r) => !state.reports[r]);
  const missing = missingRoles.length;
  const evidenceParts: Decision['evidenceParts'] = [
    { label: 'Trust in the cited claims', score: Math.round(claims * 100), note: `${used.length} claims, weighted by source type, independent sources, the fact-check, freshness and whether the source is about the right group and place` },
  ];
  if (coverage != null) evidenceParts.push({ label: 'Assumptions settled', score: Math.round(coverage * 100), note: `${asm.filter((a) => a.status === 'proven' || a.status === 'contradicted').length} of ${asm.length} settled, ${asm.filter((a) => a.status === 'partly').length} partly${uncovered.length ? `; ${uncovered.length} not covered by the researchers on this run, so not counted` : ''}` });
  let evidenceScore = coverage != null ? 0.6 * claims * 100 + 0.4 * coverage * 100 : claims * 100;
  if (missing) {
    evidenceScore -= 10 * missing;
    evidenceParts.push({ label: 'Missing research', score: -10 * missing, note: `${missing} researcher${missing === 1 ? '' : 's'} returned nothing` });
  }
  if (wrongCited.length) evidenceParts.push({ label: 'Claims you marked wrong', score: 0, note: `${wrongCited.length} left out; rebuild the brief so the call stops relying on them` });
  evidenceScore = clamp(evidenceScore);

  // ---- case score
  const valueContradicted = asm.some((a) => a.kind === 'value' && a.status === 'contradicted');
  const demand = valueContradicted ? DEMAND.weak : DEMAND[syn.demand?.answer ?? 'unproven'];
  const caseParts: Decision['caseParts'] = [{ label: 'Demand', score: demand }];
  if (syn.bets) for (const k of ['value', 'usability', 'feasibility', 'viability'] as const) caseParts.push({ label: k[0].toUpperCase() + k.slice(1), score: BET[syn.bets[k].risk] });
  const caseScore = clamp(caseParts.reduce((s, p) => s + p.score, 0) / caseParts.length);

  // ---- gates
  const rulesAsm = asm.filter((a) => a.kind === 'rules');
  const rulesUnchecked = uncovered.filter((a) => a.kind === 'rules');
  const rulesOpen = rulesAsm.filter((a) => a.status === 'unproven' || a.status === 'contradicted');
  const topSeg = syn.segments[0];
  const blockers = (syn.risks ?? []).filter((r) => r.severity === 'blocker');
  const valueAsm = asm.filter((a) => a.kind === 'value');
  const demandShown = syn.demand?.answer === 'strong' || syn.demand?.answer === 'some' || valueAsm.some((a) => a.status === 'proven');
  const gates: Decision['gates'] = [
    { id: 'blocker', label: 'No blocker risk', passed: !blockers.length, note: blockers.length ? `Blocker: ${blockers.map((b) => b.risk).join('; ')}` : 'No risk the research rated a blocker.' },
    {
      id: 'rules',
      label: 'Rules allow it for these users',
      // "unclear" only fails when rules matter for this idea (a rules assumption the run could check); a rule that excludes the segment always fails
      passed: !rulesOpen.length && topSeg?.rules !== 'excluded' && !(topSeg?.rules === 'unclear' && rulesAsm.length > 0),
      note: rulesOpen.length ? `Not shown: ${rulesOpen.map((a) => `${a.id} ${a.text}`).join('; ')}` : rulesUnchecked.length ? `Not checked: no rules researcher on this run (${rulesUnchecked.map((a) => a.id).join(', ')}). Check before building.` : topSeg?.rules === 'excluded' ? `A rule may exclude ${topSeg.name}: ${topSeg.rulesWhy ?? ''}` : topSeg?.rules === 'unclear' && rulesAsm.length ? `Unclear for ${topSeg.name}${topSeg.rulesWhy ? `: ${topSeg.rulesWhy}` : ''}` : rulesAsm.length || topSeg?.rules ? 'The rules found cover the target users.' : 'No rule question came up in the research.',
    },
    { id: 'demand', label: 'Demand shown', passed: demandShown && !valueContradicted, note: valueContradicted ? 'A finding contradicts that people want this.' : demandShown ? 'Evidence that people want this.' : 'No direct evidence that these users want this.' },
    { id: 'evidence', label: `Enough evidence (${ENOUGH_EVIDENCE}+)`, passed: evidenceScore >= ENOUGH_EVIDENCE, note: `Evidence score ${evidenceScore}.` },
    { id: 'complete', label: 'All research came back', passed: !missingRoles.length, note: missingRoles.length ? `No report from: ${missingRoles.join(', ')}. Resume the run to retry ${missingRoles.length === 1 ? 'it' : 'them'}.` : 'Every researcher on this run reported.' },
  ];

  const modelRecommendation = (syn.modelRecommendation ?? syn.recommendation ?? 'investigate') as Recommendation;
  let recommendation: Recommendation = modelRecommendation;
  let heldBack: string | undefined;
  const failed = (id: string) => !gates.find((g) => g.id === id)!.passed;
  if (recommendation === 'pursue' && (failed('blocker') || failed('rules') || failed('demand'))) {
    recommendation = 'investigate';
    heldBack = gates.filter((g) => g.id !== 'evidence' && !g.passed).map((g) => g.label.toLowerCase()).join(', ');
  }
  // rules that this run couldn't check: never "Build it" on them, but no reason for "not enough evidence" either
  if (recommendation === 'pursue' && rulesUnchecked.length) {
    recommendation = 'investigate';
    heldBack = [heldBack, 'rules not checked on this run'].filter(Boolean).join(', ');
  }
  // too little evidence: say so, unless what evidence there is clearly argues against the idea
  const clearlyAgainst = recommendation === 'drop' && (blockers.length > 0 || asm.some((a) => a.status === 'contradicted'));
  if (failed('evidence') && !clearlyAgainst) {
    heldBack = [heldBack, 'not enough evidence'].filter(Boolean).join(', ');
    recommendation = 'insufficient';
  }
  // a researcher is missing: don't give a confident build or don't-build call on part of the research.
  // A "don't build" survives only if it rests on a blocker or contradiction AND the evidence that is in holds up.
  if (failed('complete') && recommendation !== 'insufficient' && !(clearlyAgainst && !failed('evidence'))) {
    heldBack = [heldBack, `research missing (${missingRoles.join(', ')})`].filter(Boolean).join(', ');
    recommendation = 'insufficient';
  }
  return { recommendation, ...(recommendation !== modelRecommendation ? { modelRecommendation, heldBack } : {}), caseScore, evidenceScore, caseParts, evidenceParts, gates, ...(uncovered.length ? { uncovered: uncovered.map((a) => a.id) } : {}) };
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
