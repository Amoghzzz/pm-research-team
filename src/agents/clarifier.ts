import { callAgent, parseJsonLoose } from '../llm.js';
import { contextBlock, type Clarification, type RunState } from '../state.js';

/**
 * CLARIFIER - the step before planning, and your first checkpoint.
 *
 * Reads:  everything you gave the team.
 * Writes: up to 3 questions whose answers would change what gets researched (scope, user, channel, the
 *         decision), each with 2-4 short answer options. If your input is already clear, no questions:
 *         the run goes straight to the planner.
 * The run then waits for your answers (or for you to skip), and every later agent sees them.
 */
export async function clarify(state: RunState): Promise<Clarification> {
  const res = await callAgent({
    agent: 'clarifier',
    json: true,
    thinking: 'low',
    trace: state.trace,
    prompt: `You are a senior product manager about to plan discovery research for a colleague. Before spending effort, decide whether anything in the request is ambiguous in a way that would change WHAT gets researched.

${contextBlock(state)}

Ask at most 3 questions, and only ones whose answer changes the research: the exact scope of the idea, which users, which channel or product line, what decision it feeds, or what is out of bounds. Never ask for things the research itself should find out (market size, competitors, rules). Never ask about something the request already states.
Each question gets 2-4 short answer options (the person can also type their own).
If the request is clear enough, return no questions.

Return JSON only: { "questions": [ { "question": "...", "why": "what it changes in the research, one short sentence", "options": ["...", "..."] } ] }`,
  });
  const raw = parseJsonLoose<{ questions?: { question?: string; why?: string; options?: unknown[] }[] }>(res.text);
  const questions = (raw.questions ?? [])
    .filter((q) => String(q.question ?? '').trim())
    .slice(0, 3)
    .map((q, i) => ({
      id: `c${i + 1}`,
      question: String(q.question).trim(),
      why: String(q.why ?? '').trim(),
      options: (Array.isArray(q.options) ? q.options : []).map(String).filter(Boolean).slice(0, 4),
    }));
  return { questions };
}
