/**
 * The shared state every agent reads from and writes to.
 * One run = one RunState, saved to runs/<id>/state.json after every step,
 * so you can always open the file and see exactly what each agent knew and produced.
 */

export type ResearcherRole = 'market' | 'competitors' | 'users' | 'risks';
export const ALL_RESEARCHERS: ResearcherRole[] = ['market', 'competitors', 'users', 'risks'];

/** What you give the team. */
export interface RunInput {
  idea: string; // e.g. "WhatsApp-based invoice financing for small exporters"
  market: string; // e.g. "India"
  constraints?: string; // e.g. "B2B only, launch in 6 months"
  researchers: ResearcherRole[]; // which researchers to send out
  // Optional context. Each one the team doesn't have to guess makes the research sharper.
  decision?: string; // the decision this research feeds, e.g. "Should we prioritise this next quarter?"
  company?: string; // who is asking, e.g. "Mid-size private bank, 5M app users"
  problem?: string; // the problem you believe exists (to be tested, not assumed)
  targetUser?: string; // your guess at who it is for
  known?: string; // what you already know, so the team spends its searches on the gaps
  mustCheck?: string; // sources or topics that must be covered, e.g. "RBI digital payment security directions"
  depth?: 'quick' | 'thorough'; // quick: no follow-up round; thorough: one follow-up round
  skipClarify?: boolean; // start planning at once, without the clarifier's questions (used by the benchmark)
  ownKeys?: boolean; // the run uses the visitor's own API keys (the keys themselves are never saved)
}

/** Questions the clarifier asks you before planning, and your answers. */
export interface Clarification {
  questions: { id: string; question: string; why: string; options: string[] }[];
  answers?: Record<string, string>;
  skipped?: boolean; // you chose to start without answering
}

/** Where a source comes from. Set by code from the URL, not by the model. */
export type SourceType = 'official' | 'research' | 'news' | 'company' | 'blog' | 'video' | 'forum' | 'other';

export interface Source {
  url: string;
  title?: string;
  type?: SourceType;
}

/** One fact a researcher found. A finding with no sources is not allowed past the synthesizer. */
export interface Finding {
  claim: string;
  sources: Source[];
  confidence: 'high' | 'medium' | 'low';
  asOf?: string; // the date or year the figure or fact refers to, when the source states it
  stance?: 'for' | 'against' | 'neutral'; // does this finding support the idea, argue against it, or neither
}

/** A question the planner wants answered, and which researcher should answer it. */
export interface ResearchQuestion {
  id: string; // q1, q2, ...
  role: ResearcherRole;
  question: string;
  why: string; // what decision the answer feeds
}

/** Planner output. */
export interface Brief {
  title?: string; // the idea as a short name, at most 8 words, for headings
  summary: string; // the idea restated in one or two sentences
  targetUser: string;
  assumptions: string[]; // what we are assuming and need to test
  assumptionKinds?: AssumptionKind[]; // the kind of each assumption, same order (value, usability, feasibility, viability, rules)
  questions: ResearchQuestion[];
}

export type AssumptionKind = 'value' | 'usability' | 'feasibility' | 'viability' | 'rules';
/** One assumption the idea rests on, and what the research did to it. "proven" needs a confirmed finding behind it (checked in code). */
export interface AssumptionStatus {
  id: string; // A1, A2...
  text: string;
  kind: AssumptionKind;
  status: 'proven' | 'partly' | 'unproven' | 'contradicted';
  why: string;
  findingIds: string[];
}

/** Researcher output. */
export interface ResearchReport {
  role: ResearcherRole;
  answers: { questionId: string; findings: Finding[] }[];
  gaps: string[]; // what it could not find
  conflicts: string[]; // where sources disagree
  searches: string[]; // the queries it ran
  dropped: number; // findings removed because they cited nothing real
  placeholder?: boolean;
  /** competitors only: the players the landscape sweep searched one by one, so "not found" is visible too */
  landscape?: { feature: string; checked: string[] };
}

/** One line per model call: who called, which model, how long, how many tokens, success or not. */
export interface TraceEntry {
  agent: string;
  model: string;
  startedAt: string;
  ms: number;
  inputTokens: number;
  outputTokens: number;
  searchQueries: number;
  ok: boolean;
  error?: string;
}

/** A finding with the short id the synthesizer and the report use to refer to it (M1, C2, U3, R1...). */
export interface IndexedFinding extends Finding {
  id: string;
  key: string; // stable across re-indexing: role|questionId|claim (verification results are stored under it)
  check?: Check;
  role: ResearcherRole;
  questionId: string;
}

/** Synthesizer output. Every statement points at finding ids; code drops any that point at nothing. */
export interface Synthesis {
  round: number; // 1 = first pass, 2 = after the follow-up round
  verdict: 'promising' | 'mixed' | 'weak';
  verdictWhy: string;
  problem: string; // the problem worth solving, as the evidence shows it
  problemFindingIds: string[];
  segments: { name: string; why: string; findingIds: string[]; rules?: 'allowed' | 'unclear' | 'excluded'; rulesWhy?: string; evidence?: 'direct' | 'indirect' }[]; // candidate target segments, strongest first; rules = whether the rules found cover this segment; evidence = whether the findings are about this group itself or a neighbouring one
  keyFacts: { statement: string; findingIds: string[] }[];
  conflicts: { topic: string; note: string; findingIds: string[] }[];
  gaps: string[]; // what the research still doesn't know
  followUps: { role: ResearcherRole; question: string; why: string }[]; // sent back to researchers (round 1 only)
  dropped: number; // statements removed because they cited no real finding
  // The Discovery Brief: the decision-first view. Optional so runs saved before it existed still load.
  recommendation?: 'pursue' | 'investigate' | 'drop';
  headline?: string; // the answer in one short line (max ~14 words)
  bottomLine?: string; // 2-3 sentences: what to do and why, for someone with 30 seconds
  reasons?: { text: string; direction?: 'for' | 'against' | 'unknown'; findingIds: string[] }[]; // the 2-4 reasons behind the recommendation
  demand?: { answer?: 'strong' | 'some' | 'unproven' | 'weak'; summary: string; metrics: { value: string; label: string; findingIds: string[] }[]; findingIds: string[] };
  competition?: { answer?: 'crowded' | 'some' | 'open'; summary: string; players: { name: string; offers: string; gap: string; findingIds: string[]; kind?: 'same' | 'similar'; since?: string }[]; checked?: string[] };
  users?: { answer?: string; summary: string; findingIds: string[] }; // answer: who, in a few words
  risks?: { risk: string; severity: 'blocker' | 'manageable' | 'unclear'; why: string; findingIds: string[] }[];
  nextSteps?: { action: string; owner: string; why: string }[]; // what to check before deciding, and who would check it
  excludedIds?: string[]; // findings left out because the fact-check found them unsupported or off-topic
  // Decision view (Cagan's opportunity assessment and his four product risks). Optional so older runs still load.
  bets?: Record<'value' | 'usability' | 'feasibility' | 'viability', { risk: 'low' | 'medium' | 'high'; why: string; findingIds: string[] }>; // how unsure we are on each of the four bets
  whyNow?: { text: string; findingIds: string[] }; // what makes this the moment, or that nothing does
  successMetric?: { metric: string; why: string }; // the one number that would show it worked (a proposal, not a finding)
  decisionPaths?: { if: string; then: 'pursue' | 'investigate' | 'drop'; action: string }[]; // what would change the answer
  assumptions?: AssumptionStatus[]; // the planner's assumptions, each with what the evidence did to it
  modelRecommendation?: 'pursue' | 'investigate' | 'drop'; // what the synthesizer said before the code gates (recommendation may be held back from it)
}

/** The call as code works it out from the synthesis: two scores, the gates, and the recommendation after them. */
export interface Decision {
  recommendation: Recommendation;
  modelRecommendation?: Recommendation;
  caseScore: number; // 0-100: how good the idea looks, from demand and the four bets
  evidenceScore: number; // 0-100: how far the evidence can be trusted
  caseParts: { label: string; score: number }[];
  evidenceParts: { label: string; score: number; note: string }[];
  gates: { id: string; label: string; passed: boolean; note: string }[];
  heldBack?: string; // why the call was held below what the synthesizer said
  uncovered?: string[]; // assumption ids no researcher on this run could settle (e.g. rules in a quick run): not counted against the evidence
}
export type Recommendation = 'pursue' | 'investigate' | 'drop' | 'insufficient';

/**
 * The verification of one finding. The support check is done by a model from a different company than the
 * one that wrote the finding where possible; the rest is plain code.
 */
export interface Check {
  support: 'supported' | 'partly' | 'unsupported' | 'no-text'; // does the saved source text say this? no-text = nothing saved to check against
  note: string; // why, in one sentence (e.g. "the source is a journal article, not RBI")
  quote?: string; // the sentence in the source that backs the claim, copied by the checker
  quoteFound?: boolean; // code: the quote really is in the source text
  relevant: boolean; // does it bear on the idea and the decision?
  scope?: { group: 'same' | 'broader' | 'different' | 'unstated'; place: 'same' | 'different' | 'unstated'; stretched: boolean; note?: string }; // is the source about the same people and place, without stretching what it says
  independent?: number; // code: sites that aren't copies of each other (syndicated or near-identical text counts once)
  undated?: boolean; // code: a rule or price with no date anywhere, so it may be out of date
  relevanceNote?: string;
  numbers: { total: number; found: number }; // code: numbers in the claim that appear in the source text
  sites: number; // code: how many different websites back it
  stale: boolean; // code: the figure is dated more than 2 years ago (18 months for rules, prices and competitors)
  checkedBy: string; // the model that did the support check
  at: string;
  human?: { verdict: 'right' | 'wrong' | 'unsure'; note?: string; at: string }; // your spot-check
}

/** Your decision at the checkpoint: the spec is written only for an approved problem and segment. */
export interface Approval {
  approved: boolean;
  segment?: string;
  note?: string; // anything the spec writer should know
  at: string;
}

/** One requirement in the spec. "evidence" ones cite finding ids; anything the research doesn't back is an "assumption". */
export interface SpecRequirement {
  id: string; // R1, R2...
  text: string;
  priority: 'must' | 'should' | 'could';
  acceptance: string[]; // testable acceptance criteria
  basis: 'evidence' | 'assumption';
  findingIds: string[];
  assumptionIds?: string[]; // the assumptions (A1...) this requirement depends on: if one is disproved, this needs another look
}

/** Spec writer output: a PRD for the approved segment. Statements that rest on the research cite finding ids; code drops ids that don't exist. */
export interface Spec {
  version: number; // 1 = first draft, 2-3 = rewrites after the critic (or your feedback)
  title: string;
  oneLiner: string; // what we're building, one sentence
  problem: string;
  problemFindingIds: string[];
  segment: string; // the segment you approved
  persona: { who: string; context: string; findingIds: string[] };
  whyUs: { text: string; findingIds: string[] }; // how this differs from what competitors already do
  goals: { goal: string; metric: string; target: string; baseline: string; findingIds: string[] }[];
  nonGoals: string[];
  stories: { id: string; asA: string; iWant: string; soThat: string }[];
  requirements: SpecRequirement[];
  flow: { step: string; detail: string }[]; // the main journey, in order
  edgeCases: { case: string; handling: string }[];
  risks: { risk: string; mitigation: string; owner: string; findingIds: string[] }[];
  compliance: { item: string; findingIds: string[] }[];
  openQuestions: { question: string; owner: string }[];
  assumptions: string[];
  scope: { mvp: string[]; later: string[] };
  // Depth added later; optional so older specs still load.
  jobToBeDone?: string; // "When <situation>, I want to <motivation>, so I can <outcome>"
  currentJourney?: { step: string; pain: string }[]; // how they do it today
  dependencies?: { item: string; kind: 'team' | 'system' | 'partner' | 'data' | 'approval'; owner: string }[];
  nfrs?: { area: string; requirement: string }[]; // performance, availability, security, privacy, accessibility, scale
  analytics?: { event: string; when: string; properties: string[] }[];
  rollout?: { phase: string; who: string; exitCriteria: string }[];
  rollback?: string;
  dropped: number; // finding ids removed because they pointed at nothing (or at fact-check failures)
  model: string;
  feedback?: string; // what this version was asked to fix (critic items or your note)
  at: string;
}

/** One line of the critic's checklist. Some lines are checked by plain code, the rest by a model from a different company than the writer. */
export interface ReviewItem {
  id: string;
  check: string;
  result: 'pass' | 'partial' | 'fail';
  note: string;
  fix?: string; // what to change, for the rewrite
  by: 'code' | 'critic';
}

export interface Review {
  version: number; // the spec version reviewed
  score: number; // 0-100: pass = 1, partial = 0.5, fail = 0, averaged over the checklist
  summary: string;
  items: ReviewItem[];
  model: string;
  at: string;
}

export type RunStatus = 'paused' | 'partial' | 'clarifying' | 'awaiting-answers' | 'planning' | 'researching' | 'verifying' | 'synthesizing' | 'following-up' | 'awaiting-approval' | 'approved' | 'rejected' | 'writing' | 'reviewing' | 'spec-ready' | 'ticketing' | 'done' | 'failed';

export interface RunState {
  id: string;
  createdAt: string;
  status: RunStatus;
  paused?: { service: 'gemini' | 'tavily'; resetsAt: string; at: string }; // waiting for a free limit to reset; Resume carries on
  owner?: string; // on a public site: a one-way fingerprint of the visitor who started the run (src/access.ts)
  screen?: { verdict: 'ok' | 'not-an-idea' | 'harmful' | 'skipped'; reason: string }; // the check before any research: is this an idea to research?
  input: RunInput;
  clarification?: Clarification;
  brief?: Brief;
  reports: Partial<Record<ResearcherRole, ResearchReport>>;
  // Later sessions fill these in:
  synthesis?: Synthesis;
  followUpsDone?: boolean; // the one follow-up round has run (the synthesizer may not ask again)
  approval?: Approval;
  specs?: Spec[]; // every version the spec writer produced, oldest first
  reviews?: Review[]; // the critic's review of each version
  chosenSpec?: number; // the version shown as final: the best-scoring one
  tickets?: unknown;
  kit?: ValidationKit; // the "check first" kit: an interview script and experiments for the open assumptions
  // Search results kept per researcher, so a resumed run doesn't pay for the same searches twice.
  searchCache?: Partial<Record<ResearcherRole, { searches: string[]; results: CachedResult[]; landscape?: { feature: string; checked: string[] } }>>;
  checks?: Record<string, Check>; // finding key -> its verification
  followUpResults?: Partial<Record<ResearcherRole, CachedResult[]>>; // what the follow-up searches returned
  trace: TraceEntry[];
  errors: string[];
}

export interface CachedResult {
  title: string;
  url: string;
  content: string;
  score: number;
  type: SourceType;
  published?: string; // the page's publication date when the search API gives it
  retrievedAt?: string; // when this text was fetched: the snapshot a decision rests on
  hash?: string; // sha-256 of the content, so a later change to the page is visible
}

/** Material for the "check first" outcome: how to test the open assumptions before building. */
export interface ValidationKit {
  interview: { goal: string; recruit: string; screener: string[]; questions: string[]; listenFor: string[] };
  experiments: { assumptionId: string; hypothesis: string; method: string; sample: string; success: string; failure: string; effort: string; decides: string }[];
  model: string;
  at: string;
}

export function newRunState(input: RunInput): RunState {
  const now = new Date();
  // date and time to the second, plus 3 random letters so two runs started in the same second never share a folder
  const id = `${now.toISOString().replace(/[:.]/g, '-').slice(0, 19)}-${Math.random().toString(36).slice(2, 5)}`;
  return { id, createdAt: now.toISOString(), status: 'planning', input, reports: {}, trace: [], errors: [] };
}

const ROLE_LETTER: Record<ResearcherRole, string> = { market: 'M', competitors: 'C', users: 'U', risks: 'R' };

/** Every finding in the run with a stable short id (M1, M2, C1...), in report order. Used by the synthesizer and the report. */
export function indexFindings(state: RunState): IndexedFinding[] {
  const out: IndexedFinding[] = [];
  for (const role of state.input.researchers) {
    const r = state.reports[role];
    if (!r) continue;
    let n = 0;
    for (const a of r.answers) for (const f of a.findings) {
      const key = `${role}|${a.questionId}|${f.claim}`;
      out.push({ ...f, sources: f.sources.map((s) => ({ ...s, type: sourceType(s.url) })), id: `${ROLE_LETTER[role]}${++n}`, key, check: state.checks?.[key], role, questionId: a.questionId });
    }
  }
  return out;
}

/**
 * Everything you told the team, as one block every agent's prompt includes: the idea, the market, the optional
 * context fields and your answers to the clarifier. Agents are told to treat your beliefs as things to test.
 */
export function contextBlock(state: RunState): string {
  const i = state.input;
  const lines = [`PRODUCT IDEA: ${i.idea}`, `MARKET: ${i.market}`];
  if (i.decision) lines.push(`DECISION THIS RESEARCH FEEDS: ${i.decision}`);
  if (i.company) lines.push(`WHO IS ASKING: ${i.company}`);
  if (i.problem) lines.push(`PROBLEM THEY BELIEVE EXISTS (test it, don't assume it): ${i.problem}`);
  if (i.targetUser) lines.push(`TARGET USER (their guess): ${i.targetUser}`);
  if (i.known) lines.push(`ALREADY KNOWN (don't spend searches re-proving it; do flag it if evidence contradicts it): ${i.known}`);
  if (i.mustCheck) lines.push(`MUST BE COVERED: ${i.mustCheck}`);
  if (i.constraints) lines.push(`CONSTRAINTS: ${i.constraints}`);
  const c = state.clarification;
  if (c?.answers) {
    for (const q of c.questions) if (c.answers[q.id]?.trim()) lines.push(`CLARIFIED: ${q.question} -> ${c.answers[q.id].trim()}`);
  }
  return lines.join('\n');
}

/** Regulators, governments and standards bodies: the sources a rule should come from. Extend for new markets. */
const OFFICIAL = /\.gov\.in$|\.nic\.in$|\.gov$|\.gov\.[a-z]{2}$|\.gob\.[a-z]{2}$|\.gouv\.fr$|\.bund\.de$|\.gc\.ca$|\.go\.(jp|kr|id|th|ke)$|\.govt\.nz$|\.mil$|\.europa\.eu$|^europa\.eu$|^eur-lex\.europa\.eu$|^legislation\.gov\.uk$|^rbi\.org\.in$|^npci\.org\.in$|^sebi\.gov\.in$|^irdai\.gov\.in$|^trai\.gov\.in$|^pfrda\.org\.in$|^ifsca\.gov\.in$|^fca\.org\.uk$|^bankofengland\.co\.uk$|^ico\.org\.uk$|^mas\.gov\.sg$|^centralbank\.ae$|^bis\.org$|^fatf-gafi\.org$|^iso\.org$|^w3\.org$|^pcisecuritystandards\.org$|^emvco\.com$|^swift\.com$|^ecb\.europa\.eu$|^eba\.europa\.eu$|^consumerfinance\.gov$|^federalreserve\.gov$|^ftc\.gov$|^sec\.gov$|^finra\.org$|^occ\.gov$|^fdic\.gov$/;

/** Labels a source by its address. Deliberately simple and visible; extend the lists as you see new sites. */
export function sourceType(url: string): SourceType {
  let host = '';
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return 'other';
  }
  if (OFFICIAL.test(host)) return 'official';
  if (/youtube\.com$|youtu\.be$|vimeo\.com$|instagram\.com$|facebook\.com$/.test(host)) return 'video';
  if (/reddit\.com$|quora\.com$|stackexchange\.com$|x\.com$|twitter\.com$|linkedin\.com$/.test(host)) return 'forum';
  if (/\.edu$|\.ac\.in$|\.ac\.uk$|usenix\.org$|ieee\.org$|acm\.org$|springer\.com$|sciencedirect\.com$|nature\.com$|nber\.org$|owasp\.org$|bis\.org$|oecd\.org$/.test(host)) return 'research';
  if (/medium\.com$|substack\.com$|blogspot\.com$|wordpress\.com$/.test(host) || /\/blog\//.test(url)) return 'blog';
  if (/statista\.com$|mckinsey\.com$|bcg\.com$|pwc\.|deloitte\.com$|kpmg\.|gartner\.com$|idc\.com$|redseer\.com$|bain\.com$|worldbank\.org$|imf\.org$|arxiv\.org$|nist\.gov$|ssrn\.com$/.test(host)) return 'research';
  if (/economictimes|livemint|business-standard|moneycontrol|thehindu|hindustantimes|indianexpress|reuters|bloomberg|financialexpress|medianama|inc42|entrackr|techcrunch|ft\.com|cnbc|ndtv|businesstoday|timesofindia|businessinsider|forbes|bbc\.|cnn\.com|wsj\.com|nytimes|theguardian|theprint|scroll\.in|zeebiz|thehindubusinessline|theverge|wired\.com/.test(host) || /^(finance|news)\.yahoo\.com$/.test(host)) return 'news';
  // a company describing its own product: banks, fintechs, product help pages
  if (/\.bank\.in$|hdfcbank|icicibank|axisbank|kotak|sbi\.co\.in|onlinesbi|yesbank|indusind|idfcfirstbank|paytm|phonepe|cred\.club|razorpay|whatsapp\.com$|google\.com$|apple\.com$|microsoft\.com$|ibm\.com$/.test(host) || /^(faq|help|support|docs)\./.test(host)) return 'company';
  return 'other';
}

/** Every saved search result for a run (first round and follow-ups), by URL: the text the verifier checks against. */
export function sourceTexts(state: RunState): Map<string, CachedResult> {
  const out = new Map<string, CachedResult>();
  const all = [...Object.values(state.searchCache ?? {}).flatMap((c) => c?.results ?? []), ...Object.values(state.followUpResults ?? {}).flatMap((r) => r ?? [])];
  for (const r of all) if (!out.has(r.url)) out.set(r.url, r);
  return out;
}
