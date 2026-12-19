import { callAgent, parseJsonLoose } from '../llm.js';
import { contextBlock, type RunState, type ValidationKit } from '../state.js';

/**
 * VALIDATION KIT - for a "check first" call: turns the assumptions the research could not settle into the
 * material a PM needs to settle them before building: one customer interview script (non-leading questions,
 * aimed at the riskiest open assumption) and one experiment per open assumption, each with pass and fail
 * thresholds set in advance and the decision it feeds.
 *
 * Research tells you what might be true; these tell you what is.
 */
export async function buildKit(state: RunState): Promise<ValidationKit> {
  const syn = state.synthesis;
  if (!syn) throw new Error('This run has no brief yet.');
  const open = (syn.assumptions ?? []).filter((a) => a.status !== 'proven');
  const list = open.length
    ? open.map((a) => `${a.id} [${a.kind}, ${a.status}] ${a.text}: ${a.why}`).join('\n')
    : (state.brief?.assumptions ?? []).map((a, i) => `A${i + 1} ${a}`).join('\n');
  const prompt = `You are a senior product manager. The research team says "check first" on this idea. Write the validation kit that settles the open assumptions BEFORE anything is built.

${contextBlock(state)}
THE CALL: ${syn.headline ?? syn.verdictWhy}
LIKELY USERS: ${syn.segments.map((s) => s.name).join('; ')}
OPEN ASSUMPTIONS (riskiest first is up to you):
${list}
CHECKS THE TEAM ALREADY SUGGESTED:
${(syn.nextSteps ?? []).map((n) => `- ${n.action} (${n.owner})`).join('\n') || '- none'}

1. "interview": a 20-minute customer interview for the riskiest open assumption about users (value or usability).
   - "goal": what this interview must find out, one sentence.
   - "recruit": who to talk to and how many (5-8 is normal), and how to find them.
   - "screener": 2-4 yes/no or multiple-choice questions that make sure you talk to the right people.
   - "questions": 6-9 open questions about their PAST behaviour ("Tell me about the last time you..."). Never pitch the idea, never ask "would you use...?" or "how much would you pay?". Ask about what they do today, what it costs them, what they tried.
   - "listenFor": 3-5 signals that would confirm or kill the assumption.
2. "experiments": one per open assumption (max 5), the cheapest test that would settle it: an interview round, a fake-door or landing-page test, a concierge or manual pilot, a prototype test, a technical spike, a call to the regulator's or partner's team, a data pull. Each with:
   "assumptionId", "hypothesis" (we believe ... ; we'll know we're right if ...), "method", "sample" (who and how many), "success" (a threshold set in advance, with a number where possible), "failure" (the result that would kill or change the idea), "effort" (time and people, e.g. "1 week, 1 PM + 1 designer"), "decides" (what you do next for each outcome).
   For "rules" assumptions the method is a written question to Compliance or Legal citing the exact rule, not a customer test.

Plain words. No invented facts about the market: the kit is about how to find out, not what the answer is.

Return JSON only:
{ "interview": { "goal": "...", "recruit": "...", "screener": ["..."], "questions": ["..."], "listenFor": ["..."] },
  "experiments": [ { "assumptionId": "A1", "hypothesis": "...", "method": "...", "sample": "...", "success": "...", "failure": "...", "effort": "...", "decides": "..." } ] }`;

  let last = '';
  for (let attempt = 1; attempt <= 2; attempt++) {
    const res = await callAgent({ agent: attempt === 1 ? 'kit' : 'kit:retry', tier: 'flash', json: true, thinking: 'low', prompt, trace: state.trace });
    try {
      const raw = parseJsonLoose<any>(res.text);
      const s = (v: unknown) => String(v ?? '').trim();
      const arr = (v: unknown, n: number) => (Array.isArray(v) ? v.map(s).filter(Boolean).slice(0, n) : []);
      const ids = new Set((syn.assumptions ?? []).map((a) => a.id));
      const kit: ValidationKit = {
        interview: { goal: s(raw.interview?.goal), recruit: s(raw.interview?.recruit), screener: arr(raw.interview?.screener, 4), questions: arr(raw.interview?.questions, 9), listenFor: arr(raw.interview?.listenFor, 5) },
        experiments: (Array.isArray(raw.experiments) ? raw.experiments : [])
          .map((e: any) => ({ assumptionId: ids.has(s(e.assumptionId)) ? s(e.assumptionId) : '', hypothesis: s(e.hypothesis), method: s(e.method), sample: s(e.sample), success: s(e.success), failure: s(e.failure), effort: s(e.effort), decides: s(e.decides) }))
          .filter((e: ValidationKit['experiments'][number]) => e.hypothesis && e.method)
          .slice(0, 5),
        model: res.model,
        at: new Date().toISOString(),
      };
      // the script must not pitch: drop "would you" and "how much would you pay" questions in code
      kit.interview.questions = kit.interview.questions.filter((q) => !/\bwould you\b|\bhow much would you pay\b|\bdo you like the idea\b/i.test(q));
      if (kit.interview.questions.length < 4 || !kit.experiments.length) throw new Error('too few interview questions or no experiments');
      return kit;
    } catch (err) {
      last = (err as Error).message;
    }
  }
  throw new Error(`Kit: could not build the validation kit: ${last}`);
}
