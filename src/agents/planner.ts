import { callAgent, parseJsonLoose } from '../llm.js';
import { contextBlock, type AssumptionKind, type Brief, type ResearcherRole, type RunState } from '../state.js';
import { ROLE_BRIEFS } from './researcher.js';

/**
 * PLANNER - the orchestrator's first step.
 *
 * Reads:  state.input (idea, market, optional context, researchers) and your answers to the clarifier
 * Writes: a Brief: the idea restated, the target user, assumptions to test, and 2-3 research
 *         questions for each chosen researcher.
 *
 * It checks its own output in code and, if the plan is broken, asks the model once more with the
 * problems listed (a small evaluator loop).
 */
export async function plan(state: RunState): Promise<Brief> {
  const { researchers } = state.input;
  const roles = researchers.map((r) => `- ${r}: ${ROLE_BRIEFS[r]}`).join('\n');

  const basePrompt = `You are a senior product manager planning discovery research before writing a product spec.

${contextBlock(state)}

You can send questions to these researchers only:
${roles}

Write a research brief. Rules:
- 2 or 3 questions per researcher, each answerable with web research (facts, figures, named players, rules), not opinions.
- Each question must say which decision it feeds ("why").
- Questions must be specific to this idea and market. No generic questions like "What is the market size?" without saying which market, segment and year.
- List the 3-6 riskiest assumptions the idea depends on, each a statement that could turn out false, with its "kind": "value" (people want it and would use or pay for it), "usability" (they can use it and it fits how they work), "feasibility" (it can be built, integrated and run), "viability" (it makes sense for the business: revenue, cost, brand, partners) or "rules" (laws, regulators, platforms or partners allow it for this user group). Always include at least one "value" assumption. Add a "rules" assumption only when the idea itself does something a law, regulator, platform or partner governs: moving, holding or lending money, a new payment or authentication flow, collecting personal, health or children's data, age-limited or licensed activity, or a platform's policies (app stores, WhatsApp, marketplaces). A feature that reuses a flow the product already runs (for example a shortcut into an existing checkout, a new screen, a reminder) needs no "rules" assumption: do not invent compliance worries. Every assumption should be testable by at least one question to the researchers above. If they stated a problem they believe exists, at least one question must test whether that problem is real and how big it is.
- If a decision is stated, every question must feed that decision. If sources or topics must be covered, ask about them.
- Plan for the idea exactly as stated. Do not add prices, fees, business models, payment flows, markets, users or features it does not mention; if one of these matters and is unknown, make it a question.
- Match the research to the size of the idea. If it is a feature inside an existing product ("our app", "add X to Y"), research the feature: how users do this job today and where it is painful, who already ships this feature and how it performs, and adoption or usage figures for it. Do not research the size or economics of the whole industry, or how to launch a new company, for a feature.

Return JSON only, in exactly this shape:
{
  "title": "the idea as a short plain name, at most 8 words, e.g. \"QR-scan login to net banking\"",
  "summary": "the idea restated in 1-2 sentences",
  "targetUser": "who it is for, specifically",
  "assumptions": [ { "text": "...", "kind": "value|usability|feasibility|viability|rules" } ],
  "questions": [ { "id": "q1", "role": "<one of: ${researchers.join(', ')}>", "question": "...", "why": "..." } ]
}`;

  let prompt = basePrompt;
  let lastProblems: string[] = [];
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await callAgent({ agent: attempt === 1 ? 'planner' : 'planner:retry', tier: 'flash', json: true, thinking: 'medium', prompt, trace: state.trace });
    let brief: Brief | undefined;
    try {
      brief = normaliseAssumptions(parseJsonLoose<Brief>(res.text));
    } catch {
      lastProblems = ['The answer was not valid JSON.'];
    }
    if (brief) {
      brief.questions = (brief.questions ?? []).map((q, i) => ({ ...q, id: `q${i + 1}` })); // ids: make unique ourselves
      lastProblems = checkBrief(brief, researchers);
      if (!lastProblems.length) return withLandscape(brief, state);
    }
    prompt = `${basePrompt}\n\nYour previous brief had these problems. Fix them:\n- ${lastProblems.join('\n- ')}`;
  }
  throw new Error(`Planner could not produce a valid brief: ${lastProblems.join('; ')}`);
}

/**
 * Every run asks the most basic competitor question, whatever the model planned: who already offers this?
 * Added in code because a planner can drift into narrow questions (fallbacks, security) and skip it, which is
 * how an existing competitor gets missed.
 */
function withLandscape(brief: Brief, state: RunState): Brief {
  const roles = state.input.researchers, user = brief.targetUser || 'the target users';
  const standing = [
    roles.includes('risks') && {
      id: 'r0',
      role: 'risks' as const,
      question: `In ${state.input.market}, who do the rules allow to use or offer this (by type of customer, business or product), and what hard limits apply to the channel it runs on (amount or usage caps, quotas, fees and who pays them)?`,
      why: 'A rule or limit that excludes the target users, or caps the use case, decides whether this can be built for them at all.',
    },
    roles.includes('users') && {
      id: 'u0',
      role: 'users' as const,
      question: `How do ${user} get this job done today: which tools or channels, how many steps, at what volume or frequency, and what would make them switch?`,
      why: 'Shows whether the new way fits how they actually work, and what it has to beat.',
    },
  ].filter(Boolean) as Brief['questions'];
  brief = { ...brief, questions: [...brief.questions.filter((q) => !['r0', 'u0'].includes(q.id)), ...standing] };
  if (!roles.includes('competitors')) return brief;
  const c0 = {
    id: 'c0',
    role: 'competitors' as const,
    question: `Who in ${state.input.market} already offers this exact feature, or the closest version of it? For each: the company, the product or feature name, how it works, and since when.`,
    why: 'Tells us whether we would be first, a follower or late, and what users already expect.',
  };
  return { ...brief, questions: [c0, ...brief.questions.filter((q) => q.id !== 'c0')] };
}

/** Assumptions come back as { text, kind }; the brief keeps the texts (as before) and their kinds alongside. */
function normaliseAssumptions(b: Brief): Brief {
  const kinds: AssumptionKind[] = ['value', 'usability', 'feasibility', 'viability', 'rules'];
  const list = (Array.isArray(b.assumptions) ? b.assumptions : []) as unknown[];
  const items = list
    .map((a) => (typeof a === 'string' ? { text: a, kind: 'value' as AssumptionKind } : { text: String((a as any)?.text ?? '').trim(), kind: kinds.includes((a as any)?.kind) ? ((a as any).kind as AssumptionKind) : 'value' }))
    .filter((a) => a.text)
    .slice(0, 6);
  return { ...b, assumptions: items.map((a) => a.text), assumptionKinds: items.map((a) => a.kind) };
}

function checkBrief(b: Brief, researchers: ResearcherRole[]): string[] {
  const problems: string[] = [];
  if (!b.summary?.trim()) problems.push('summary is empty');
  if (!b.targetUser?.trim()) problems.push('targetUser is empty');
  if (!Array.isArray(b.assumptions) || b.assumptions.length < 2) problems.push('list at least 2 assumptions');
  if (b.assumptionKinds && !b.assumptionKinds.includes('value')) problems.push('include at least one "value" assumption: that people want this and would use it');
  for (const q of b.questions) {
    if (!researchers.includes(q.role)) problems.push(`question "${q.question?.slice(0, 50)}" has role "${q.role}", which is not one of ${researchers.join(', ')}`);
    if (!q.question?.trim() || !q.why?.trim()) problems.push(`question ${q.id} is missing its text or its "why"`);
  }
  for (const r of researchers) {
    const n = b.questions.filter((q) => q.role === r).length;
    if (n < 2 || n > 3) problems.push(`researcher "${r}" has ${n} questions; it needs 2 or 3`);
  }
  return problems;
}
