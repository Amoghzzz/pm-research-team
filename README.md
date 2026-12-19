# PM Research Team

A team of AI agents that takes a product idea, researches it on the web, writes a product spec and breaks it into tickets. Every claim carries a source, agents check each other's work, and the whole team is measured against a single-prompt baseline.

Built to learn and show agent orchestration: planning, parallel workers, evaluator loops, shared state, a human checkpoint and tracing.

## How the team works

```
                 ┌──────────────┐
  your idea ───▶ │   Planner    │  research brief: questions per researcher
                 └──────┬───────┘
        ┌───────────┬───┴───────┬───────────┐      (in parallel, each searches the web via Tavily)
        ▼           ▼           ▼           ▼
    Market    Competitors     Users       Risks     findings + source links + confidence
        └───────────┴─────┬─────┴───────────┘
                          ▼
                 ┌──────────────┐
                 │ Synthesizer  │  merges, flags conflicts and gaps ──▶ 1 follow-up round
                 └──────┬───────┘
                        ▼
                  YOU APPROVE        problem + target segment
                        ▼
                 ┌──────────────┐     ┌──────────┐
                 │ Spec writer  │ ◀──▶│  Critic  │  up to 2 rewrites against a checklist
                 └──────┬───────┘     └──────────┘
                        ▼
                 ┌──────────────┐
                 │ Ticket writer│  epics and stories with acceptance criteria
                 └──────────────┘
```

All agents read and write one shared state (`src/state.ts`), saved to `runs/<id>/state.json` after every step. Every model call is logged to `runs/<id>/trace.md`: agent, model, time, tokens, searches and result.

## Setup (Windows, in this folder)

```
npm install
copy .env.example .env.local      (then put your Gemini and Tavily keys in .env.local)
npm run check                     confirms both keys work: a Gemini call, a web search, and an answer built from the results
npm run research -- --idea "WhatsApp invoice financing for small exporters" --market India --researchers market,competitors,users,risks
npm run research -- --resume <run id>       continues a run that stopped (outage, failed researcher); repeats nothing already done
npm run approve -- <run id>                 shows the synthesis; then --segment 1 (or your own words) to approve, or --reject
npm run spec -- <run id>                    writes the spec for the approved segment; the critic scores it and weak drafts are rewritten (max 2)
npm run spec -- <run id> --feedback "..."    one more version with your feedback, scored by the critic
```

## Files

| File | What it is |
|---|---|
| `src/state.ts` | The shared state: what each agent receives and returns |
| `src/llm.ts` | The only place that calls Gemini: model fallbacks, retries on 429/5xx, parallel limit, call gap, trace (Gemini's own search option needs a paid tier) |
| `src/orchestrator.ts` | Runs the agents in order, in parallel where possible, survives a failed researcher, saves state and trace |
| `src/agents/planner.ts` | Planner: the research brief, checked in code and retried once if broken |
| `src/agents/researcher.ts` | Researcher, one per role: plans searches, searches (Tavily), writes findings citing result numbers; code drops uncited findings |
| `src/agents/verifier.ts` | Fact-checker: for each finding, does the saved source text say it (supported / partly / unsupported, with the sentence that backs it) and is it on-topic. Code then checks that the quote is really in the source, which numbers appear, how many sites back it and whether the figure is over 2 years old |
| `src/agents/synthesizer.ts` | Synthesizer: the Discovery Brief (pursue / investigate / drop, bottom line, reasons, demand, competition, users, risks with severity, what to check next) plus problem, segments, conflicts, gaps and up to 3 follow-up questions. Every statement must cite finding ids (M1, C2...); code drops those that don't, and drops any demand number that doesn't appear in the finding it cites |
| `src/checkpoint.ts`, `src/approve.ts` | Your approval checkpoint: in the terminal at the end of a run, or `npm run approve` |
| `src/agents/specWriter.ts` | Spec writer: a PRD for the approved segment (problem, persona, why us, goals with targets, stories, requirements with acceptance criteria, flow, edge cases, risks, compliance, open questions, MVP scope); research-based statements cite finding ids, code removes fake ids and marks unbacked requirements as assumptions |
| `src/agents/critic.ts` | Critic: up to 24 checks, 8 in code (citations, numeric targets, acceptance criteria, edge-case handling, every research risk carried over, minimum depth, a guardrail goal, rules from official sources) and 16 judged by a different company's model, including whether the rules cover the approved segment, whether the evidence is about that segment, and whether fees, approvals and limits sit with the right party. A fail on those three caps the score below the pass mark; each non-pass comes with a fix for the rewrite |
| `src/spec.ts` | `npm run spec`: the spec loop from the command line; output in `runs/<id>/spec.md` |
| `src/docx.ts` | The spec as a Word (.docx) file, built without extra packages; served at `/api/runs/<id>/spec.docx` |
| `src/scoring.ts` | The final call, worked out in code: an evidence score (how much you can trust the cited claims: source authority, independent sites, freshness, fact-check, whether the source is about the same group and place) and a case score (demand plus the four bets). Five gates (blocker, rules, demand, evidence ≥40, all research came back) can hold "pursue" back to "check first", or give "not enough evidence" |
| `src/agents/kit.ts` | Validation kit: an interview script (recruit, screener, non-leading questions, what to listen for) and up to 5 cheap experiments, one per open assumption; code drops pitching questions. `POST /api/runs/<id>/kit`, Word file at `/api/runs/<id>/kit.docx` |
| `src/tickets.ts` | The spec as Jira tickets: an epic, a story per requirement, tasks for NFRs, analytics and dependencies. `/api/runs/<id>/tickets.csv` (Jira import) and `tickets.md` |
| `src/bench.ts`, `bench/ideas.json` | `npm run bench`: runs 10 test ideas with known right answers and reports whether the call was acceptable, whether known problems were caught, time and calls. `--quick` skips the spec, `--only a,b` picks ideas, `--score <runIds>` scores finished runs without calling any model. Results in `bench/results/` |
| `src/tools/search.ts` | Web search tool (Tavily); agents call it and choose which results to use |
| `src/cli.ts` | `npm run research` |
| `src/check.ts` | `npm run check` |

## Free-tier limits

Gemini's free tier allows few Flash calls a day, so researchers use Flash-Lite and only the planner (and later the writer) uses Flash. `MAX_PARALLEL=2` and `CALL_GAP_MS=1500` in `.env.local` keep parallel researchers under the per-minute limit.

## Guardrails

- **Screen first** (`src/agents/screen.ts`): one cheap call before any search turns away requests that aren't product ideas, and ideas whose main purpose is harmful or illegal (fraud, stalking, weapons, hard drugs, harassment, dark patterns). Regulated but legal products pass; an outage lets the run go ahead.
- **Plan to the idea's size**: a feature inside an existing product is researched as a feature (how users do it today, who ships it, adoption), not as a new industry; a "rules" assumption is added only when the idea itself touches money, authentication, personal data, licensed activity or platform policy; nothing the idea doesn't state (prices, payment flows) is added.
- **Read evidence the right way round**: researchers and the synthesizer get worked examples (pain the idea fixes = for; free alternatives = against). In code, a competitor already shipping the same feature caps the feasibility bet at medium risk.
- **Calibrated calls**: competition alone isn't a reason for "Don't build"; missing research means "Check first"; quick runs aren't scored down for assumptions only an absent researcher could settle (shown as "Not covered"), but rules a run couldn't check keep "Build it" back to "Check first".
- **Untrusted web text**: researchers and the fact-checker are told that instructions inside search results are to be ignored.
- **Failures shown in plain words**, failed researchers retried once, a missing researcher caps the call at "Not enough evidence", and free limits pause a run rather than fail it.

## When free limits run out

`src/limits.ts` remembers, for the whole server and across restarts (`runs/_limits.json`), which model is used up for the day (Gemini resets at midnight US Pacific time) and whether Tavily's monthly searches are gone. Calls skip used-up models instead of retrying them. If every model or the searches are used up, no new run starts and the home page and form say until when; a run that hits a limit halfway is **paused**, not failed, and Resume carries on after the reset without repeating finished work. For a public site, `DAILY_RUNS` and `RUNS_PER_VISITOR` in `.env.local` cap new runs a day (unset = no cap), and `MONTHLY_SEARCHES` / `RUN_SEARCH_RESERVE` track Tavily's allowance. `GET /api/limits` reports the state.

## Deploying (Render, free)

1. On render.com, sign in with GitHub and create a **Web Service** from this repository, instance type **Free**.
2. Build command `npm install`, start command `npm start`.
3. Environment variables: `GEMINI_API_KEY`, `TAVILY_API_KEY`, `GROQ_API_KEY` (optional), `PUBLIC=1`, `ADMIN_TOKEN` (a long random secret), `DAILY_RUNS=5`, `RUNS_PER_VISITOR=1`, `MAX_PARALLEL=2`, `CALL_GAP_MS=1500`.

Render's free services sleep after 15 minutes without visitors (about a minute to wake) and keep no files across restarts: the examples come back from git, but visitors' own runs and the day's run count start fresh. The app tells visitors to download what they want to keep.

## Private runs on a public site

On your laptop every run is visible to you, as before. On a host, set `PUBLIC=1`: each visitor (a browser cookie) sees, downloads and acts on only the runs they started; runs are tagged with a one-way fingerprint of that cookie, not the cookie itself. Anyone else's run answers "No such run". To feature finished runs, copy their folders from `runs/` into `examples/` (committed to git): they are copied into `runs/` when the server starts, shown to every visitor as "Example", and read-only (the replay works; approving, resuming and spot-checks don't). Set `ADMIN_TOKEN` and open `/?admin=<token>` once to see every run yourself. Code: `src/access.ts`.

## Bring your own API keys

Visitors can run the team on their own free keys (Gemini and Tavily; Groq optional) from **New research → Use your own API keys**. The app checks the keys (one tiny Gemini call, one search), keeps them in the visitor's browser (this tab, or the device if they tick "Remember"), and sends them only with that visitor's runs. On the server (`src/keys.ts`) they live in memory for the run's model calls and searches, are dropped within a minute of the run stopping and never written to the run's files (a scrub on save is a second safety net); the visitor's browser sends them again with their next action. The panel tells visitors exactly this, and whether the connection is encrypted. Runs on own keys skip the site's daily caps and search count; their free limits are tracked separately under a one-way tag of the key. A visitor without a Groq key never falls back to the server's.

## Groq's per-minute limit (the second company's checker)

The fact-checker and the critic run on Groq, so the work isn't checked by the same company's model that wrote it. Groq's free tier allows about 8,000 tokens a minute (`GROQ_TPM`), shared by every run on a key, and one check is 4,000-7,000 tokens. So `src/llm.ts` paces Groq calls in a one-minute window, fact-check batches are cut to fit (`VERIFY_BATCH_CHARS`), and each run may wait up to 2 minutes for Groq on the fact-check and 2 more on the critic (`GROQ_WAIT_BUDGET_MS`). Past that the check goes to Gemini rather than slowing the run further, and the page says exactly how many claims each checked ("31 of 48 checked by a different company's model") and which model scored each spec version.

## Time limits

`CALL_TIMEOUT_MS` (default 150000) caps one model call, `AGENT_BUDGET_MS` (default 480000) caps one agent including retries, `SEARCH_TIMEOUT_MS` (default 30000) caps one search. Set them in `.env.local` if needed.

## Build plan

- [x] **Session 0:** project, shared state, Gemini helper, orchestrator skeleton, trace
- [x] **Session 1:** planner and researchers (all four roles) for real, Tavily search, Groq backup for Gemini outages
- [x] **Session 2:** synthesizer with one follow-up round; resume re-synthesizes when a late researcher reports; approval checkpoint
- [x] **Session 2b:** structured inputs + clarifying questions; web UI with the Discovery Brief, evidence-strength meter and source drawer
- [x] **Session 2c:** fact-checker (a different company's model, Groq, checks each claim against its source text; code checks the quote, numbers, sites and age); unsupported or off-topic findings are kept out of the brief; your spot-checks are compared with the fact-checker
- [x] **Session 3:** spec writer and critic loop: the critic (Groq, a different company's model) scores each draft on a checklist of up to 24 checks (8 in code, 16 by the model; three of them block a pass); drafts under 85 are rewritten from its fixes, up to 2 times; the best version is kept; you can ask for a new version with your own feedback; download as a Word file (`src/docx.ts`, no extra packages) or `spec.md`
- [x] **Web app redesign:** a live agent board (every agent's state, calls in flight with model and time, searches with their query, retries), an activity log and counters while a run works, and a replay of any finished run compressed to about 30 seconds (`src/live.ts` tracks calls in flight)
- [ ] **Session 4:** ticket writer; export spec and tickets as Markdown
- [ ] **Session 5:** baseline (one plain prompt) vs team, scored on 5–8 ideas: share of claims with a working source, critic checklist score, time and cost
- [ ] **Session 6:** web page, README results, case-study deck
- [x] **Session A (trust):** researchers search for evidence against the idea and tag each finding for or against; the fact-checker checks the claim keeps its source's group and place; copied sources don't count as independent; undated risk and competitor figures are flagged; claims you mark wrong are dropped; scores and gates decided in code (`src/scoring.ts`) with a "not enough evidence" outcome; time limits on every call
- [x] **Session B (assumptions):** the planner tags each assumption (value, usability, feasibility, viability, rules); the brief shows each as proven, partly, unproven or contradicted, only on fact-checked evidence; a validation kit (interview script + experiments) for what's still open
- [x] **Session C (delivery):** the spec adds job to be done, today vs new journey, NFRs, dependencies, analytics events, rollout and rollback; requirements link to assumptions; critic checks that numbers match the research (C9), delivery sections exist (C10) and every must-have is traceable (C11); Jira CSV export; benchmark of 10 ideas (`npm run bench`)
