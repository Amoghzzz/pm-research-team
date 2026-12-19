/**
 * TICKETS - the approved spec as an epic and its work items, built by plain code (no model), so the same spec
 * always gives the same tickets and nothing is added that the spec doesn't say.
 *
 *   Epic:   the feature (title, one-liner, goals, scope)
 *   Story:  one per requirement, with its acceptance criteria, evidence ids and the assumptions it depends on
 *   Task:   non-functional requirements, analytics instrumentation, and each dependency to line up
 *
 * Two formats: CSV that Jira's importer reads (Issue Id / Parent Id link stories to the epic) and Markdown for
 * Linear, GitHub or anywhere else.
 */
import type { RunState, Spec } from './state.js';

interface Ticket {
  id: number;
  parent?: number;
  type: 'Epic' | 'Story' | 'Task';
  summary: string;
  description: string;
  priority: 'Highest' | 'High' | 'Medium' | 'Low';
  labels: string[];
}

const PRIORITY = { must: 'High', should: 'Medium', could: 'Low' } as const;

export function specFor(state: RunState, version?: number): Spec | undefined {
  const v = version ?? state.chosenSpec ?? state.specs?.at(-1)?.version;
  return state.specs?.find((s) => s.version === v);
}

export function buildTickets(sp: Spec): Ticket[] {
  const out: Ticket[] = [];
  const label = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const feature = label(sp.title);
  out.push({
    id: 1,
    type: 'Epic',
    summary: sp.title,
    description: [
      sp.oneLiner,
      '',
      `Problem: ${sp.problem}`,
      `For: ${sp.segment}`,
      ...(sp.jobToBeDone ? [`Job to be done: ${sp.jobToBeDone}`] : []),
      '',
      'Goals:',
      ...sp.goals.map((g) => `* ${g.goal}: ${g.metric}, target ${g.target} (baseline ${g.baseline})`),
      '',
      'MVP:',
      ...sp.scope.mvp.map((m) => `* ${m}`),
      '',
      'Not in scope:',
      ...sp.nonGoals.map((n) => `* ${n}`),
      ...(sp.rollout?.length ? ['', 'Rollout:', ...sp.rollout.map((r) => `* ${r.phase} (${r.who}); exit when: ${r.exitCriteria}`)] : []),
      ...(sp.rollback ? [`Rollback: ${sp.rollback}`] : []),
    ].join('\n'),
    priority: 'High',
    labels: [feature, `spec-v${sp.version}`],
  });
  let n = 1;
  for (const r of sp.requirements) {
    out.push({
      id: ++n,
      parent: 1,
      type: 'Story',
      summary: `${r.id}: ${r.text}`.slice(0, 250),
      description: [
        r.text,
        '',
        'Acceptance criteria:',
        ...r.acceptance.map((a) => `* ${a}`),
        '',
        r.basis === 'evidence' ? `Evidence: ${r.findingIds.join(', ') || 'none'}` : 'Basis: assumption (not backed by the research)',
        ...(r.assumptionIds?.length ? [`Depends on assumptions: ${r.assumptionIds.join(', ')}`] : []),
      ].join('\n'),
      priority: PRIORITY[r.priority],
      labels: [feature, r.priority, ...(r.basis === 'assumption' ? ['assumption'] : [])],
    });
  }
  for (const x of sp.nfrs ?? []) out.push({ id: ++n, parent: 1, type: 'Task', summary: `NFR, ${x.area}: ${x.requirement}`.slice(0, 250), description: x.requirement, priority: 'Medium', labels: [feature, 'nfr'] });
  if (sp.analytics?.length)
    out.push({
      id: ++n,
      parent: 1,
      type: 'Task',
      summary: `Instrument ${sp.analytics.length} analytics events`,
      description: ['Track these events:', ...sp.analytics.map((a) => `* ${a.event}: when ${a.when}; properties: ${a.properties.join(', ')}`)].join('\n'),
      priority: 'Medium',
      labels: [feature, 'analytics'],
    });
  for (const d of sp.dependencies ?? []) out.push({ id: ++n, parent: 1, type: 'Task', summary: `Dependency (${d.kind}): ${d.item}`.slice(0, 250), description: `Owner: ${d.owner}. Line this up before the stories that need it.`, priority: 'High', labels: [feature, 'dependency'] });
  return out;
}

/** CSV for Jira's importer: map Issue Id and Parent Id so the stories sit under the epic. */
export function ticketsCsv(sp: Spec): string {
  const q = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = buildTickets(sp).map((t) => [t.id, t.parent ?? '', t.type, t.summary, t.description, t.priority, t.labels.join(' ')].map(q).join(','));
  return ['Issue Id,Parent Id,Issue Type,Summary,Description,Priority,Labels', ...rows].join('\r\n') + '\r\n';
}

export function ticketsMd(sp: Spec): string {
  const ts = buildTickets(sp);
  const epic = ts[0];
  const o = [`# ${epic.summary}`, '', epic.description, ''];
  for (const t of ts.slice(1)) o.push(`## ${t.type}: ${t.summary}`, '', `Priority: ${t.priority} · Labels: ${t.labels.join(', ')}`, '', t.description, '');
  return o.join('\n');
}
