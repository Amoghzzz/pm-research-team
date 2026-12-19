import { config } from 'dotenv';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { answerClarification, approveRun, isActive, listRuns, liveCalls, workingState, loadState, specMd, spotCheck, startKit, startRebrief, startResume, startSpec, startTeam } from './orchestrator.js';
import { decide } from './scoring.js';
import { specFor, ticketsCsv, ticketsMd } from './tickets.js';
import { pickSegment } from './checkpoint.js';
import { ALL_RESEARCHERS, indexFindings, type ResearcherRole } from './state.js';
import { kitDocx, specDocx } from './docx.js';
import { countRun, isOut, limitStatus } from './limits.js';
import { MODELS } from './llm.js';
import { randomUUID } from 'node:crypto';
import { GoogleGenAI } from '@google/genai';
import { forgetIdleKeys, parseKeys, rememberRunKeys, runKeys, withKeys, type ApiKeys } from './keys.js';
import { webSearch } from './tools/search.js';
import { canEdit, canView, isAdmin, isFeatured, isPublic, loadExamples, ownerTag, type Viewer } from './access.js';
import { RUNS_PATH } from './orchestrator.js';
import type { RunState } from './state.js';

config({ path: '.env.local', quiet: true });

/**
 * The web app: npm run ui, then open http://localhost:4321
 * A small local server (no framework) over the same orchestrator the command line uses.
 *   GET  /api/runs                    the saved runs
 *   GET  /api/runs/:id                one run's full state (+ finding ids, + whether it is running now)
 *   POST /api/runs                    start a run   { idea, market, constraints, researchers }
 *   POST /api/runs/:id/answers        your answers to the clarifier { answers: { c1: "..." } } or { skip: true }
 *   POST /api/runs/:id/resume         continue a stopped run
 *   GET  /api/runs/:id/spec.docx?v=   the spec as a Word document
 *   POST /api/runs/:id/rebrief        rebuild the Discovery Brief from existing findings (no new searches); { verify: true } fact-checks first
 *   POST /api/runs/:id/spotcheck      your check of one finding { key, verdict: right|wrong|unsure, note }
 *   POST /api/runs/:id/approve        your checkpoint   { segment } or { reject: true }, optional note; approving starts the spec
 *   POST /api/runs/:id/spec           write the spec (or continue it); { feedback } writes one more version with your feedback
 *   GET  /api/runs/:id/spec.md?v=2    a spec version as Markdown (default: the best-scoring one)
 *   GET  /api/runs/:id/tickets.csv?v= the spec as an epic, stories and tasks for Jira's CSV importer (.md for Markdown)
 *   POST /api/runs/:id/kit            build the "check first" validation kit; GET /api/runs/:id/kit.docx downloads it
 *   GET  /api/limits                  whether a new run can start now (free limits, daily run caps), and until when not
 *   POST /api/keys/check              checks a visitor's own keys { keys: { gemini, tavily, groq? } } (one tiny Gemini call, one search)
 * Any POST may carry { keys } (bring your own keys, src/keys.ts): the run then uses them, in memory only.
 * With PUBLIC=1 (a public site), each visitor sees and acts on only their own runs, plus read-only examples (src/access.ts).
 * Runs happen in this process, in the background; the page polls the state while a run is working.
 */
const PORT = Number(process.env.PORT ?? 4321);
const PAGE = path.resolve('web', 'index.html');

const send = (res: ServerResponse, code: number, body: unknown) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
};
const body = async (req: IncomingMessage): Promise<Record<string, unknown>> => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  return raw ? JSON.parse(raw) : {};
};

/** Who is asking, for the per-visitor run cap: a cookie set on first visit, plus the IP address (a cleared cookie alone doesn't reset it). */
function visitorKeys(req: IncomingMessage, res: ServerResponse): { keys: string[]; cookieId: string } {
  let v = /(?:^|;\s*)rt_v=([\w-]{8,64})/.exec(req.headers.cookie ?? '')?.[1];
  if (!v) {
    v = randomUUID();
    addCookie(res, `rt_v=${v}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax${secure(req)}`);
  }
  const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
  const ip = fwd || req.socket.remoteAddress || '';
  return { keys: [`c:${v}`, ...(ip ? [`ip:${ip}`] : [])], cookieId: v };
}
const secure = (req: IncomingMessage) => (String(req.headers['x-forwarded-proto'] ?? '').startsWith('https') ? '; Secure' : '');
function addCookie(res: ServerResponse, c: string): void {
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(Array.isArray(prev) ? prev : prev ? [String(prev)] : []), c]);
}
const cookie = (req: IncomingMessage, name: string) => new RegExp(`(?:^|;\\s*)${name}=([^;]+)`).exec(req.headers.cookie ?? '')?.[1];

// example runs (examples/<run id>/) are copied into runs/ and shown to every visitor, read-only
const EXAMPLES = loadExamples(RUNS_PATH);
if (EXAMPLES.length) console.log(`Example runs: ${EXAMPLES.join(', ')}`);
/** A key check's result in plain words, with the key itself never echoed back. */
function keyVerdict(err: unknown, secret: string): string {
  const msg = (err instanceof Error ? err.message : String(err)).split(secret).join('[key]');
  if (/API_KEY_INVALID|API key not valid|invalid api key|invalid_api_key|\b401\b|\b403\b|unauthori[sz]ed|PERMISSION_DENIED/i.test(msg)) return "This key was rejected. Check you copied all of it.";
  if (/\b429\b|RESOURCE_EXHAUSTED|quota|rate.?limit|\b43[23]\b|usage limit/i.test(msg)) return 'The key works, but its free limit is used up right now.';
  return `Couldn't check this key: ${msg.slice(0, 140)}`;
}
async function checkKeys(keys: ApiKeys): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  await Promise.all([
    (async () => {
      try {
        await new GoogleGenAI({ apiKey: keys.gemini }).models.generateContent({ model: MODELS.lite[0], contents: 'Reply with the single word OK.', config: { maxOutputTokens: 16, abortSignal: AbortSignal.timeout(25_000) } });
        out.gemini = 'ok';
      } catch (err) { out.gemini = keyVerdict(err, keys.gemini); }
    })(),
    (async () => {
      try {
        await withKeys(keys, () => webSearch('product management', { agent: 'key-check', trace: [], maxResults: 1 }));
        out.tavily = 'ok';
      } catch (err) { out.tavily = keyVerdict(err, keys.tavily); }
    })(),
    (async () => {
      if (!keys.groq) return;
      try {
        // lists Groq's models: proves the key without using any of its allowance
        const r = await fetch('https://api.groq.com/openai/v1/models', { headers: { Authorization: `Bearer ${keys.groq}` }, signal: AbortSignal.timeout(15_000) });
        if (!r.ok) throw new Error(`Groq ${r.status}`);
        out.groq = 'ok';
      } catch (err) { out.groq = keyVerdict(err, keys.groq); }
    })(),
  ]);
  return out;
}

// a visitor's keys are dropped from memory within a minute of their run stopping
setInterval(() => forgetIdleKeys(isActive), 60_000).unref();

/** The models a run can't do without: if all are used up for today, no run can start. */
const RUN_MODELS = [...new Set([...MODELS.lite, ...MODELS.flash].filter((m) => !m.startsWith('groq:')))];

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const vk = visitorKeys(req, res);
    const visitor = vk.keys;
    const viewer: Viewer = { owner: ownerTag(vk.cookieId), admin: isAdmin(cookie(req, 'rt_admin')) };
    // read a POST body once; it may carry the visitor's own API keys
    let b: Record<string, unknown> = {};
    if (req.method === 'POST') {
      try { b = await body(req); } catch { return send(res, 400, { error: 'The request could not be read.' }); }
    }
    let keys: ApiKeys | undefined;
    try { keys = parseKeys(b.keys); } catch (err) { return send(res, 400, { error: (err as Error).message, badKeys: true }); }
    if (req.method === 'POST' && url.pathname === '/api/keys/check') {
      if (!keys) return send(res, 400, { error: 'Add your Gemini and Tavily keys first.', badKeys: true });
      return send(res, 200, await checkKeys(keys));
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      // the admin link (/?admin=<ADMIN_TOKEN>) sets a cookie so you can see every run on a public site
      const t = url.searchParams.get('admin');
      if (t && isAdmin(t)) addCookie(res, `rt_admin=${t}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Strict${secure(req)}`);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(await readFile(PAGE, 'utf8'));
    }
    if (req.method === 'GET' && url.pathname === '/api/limits') return send(res, 200, limitStatus(RUN_MODELS, visitor));
    if (parts[0] !== 'api' || parts[1] !== 'runs') return send(res, 404, { error: 'Not found' });
    const id = parts[2];
    // who may see and change this run: on a public site, its owner (and you); examples are read-only for everyone
    let st0: RunState | undefined;
    if (id) {
      try { st0 = await loadState(id); } catch { return send(res, 404, { error: 'No such run.' }); }
      if (!canView(st0, viewer)) return send(res, 404, { error: 'No such run.' });
      if (req.method === 'POST' && !canEdit(st0, viewer)) {
        return send(res, 403, { error: isFeatured(id) ? "This is an example run, so it's read-only. Start your own research to try the team." : 'Only the person who started this run can change it.', readOnly: true });
      }
    }
    // a step on an existing run uses the keys it started with; a run on the server's keys stays on them
    let runK: ApiKeys | undefined;
    if (req.method === 'POST' && id && st0) {
      if (st0.input.ownKeys) {
        runK = keys ?? runKeys(id);
        if (!runK) return send(res, 400, { error: "This run uses your own API keys, and the server doesn't keep them. Add your keys again under New research → Use your own API keys, then retry.", needKeys: true });
        rememberRunKeys(id, runK);
      }
    }
    const k = <T,>(fn: () => T): T => withKeys(runK, fn);
    if (req.method === 'GET' && !id) {
      const runs = (await listRuns())
        .filter((r) => canView(r, viewer))
        .map(({ owner, ...r }) => ({ ...r, featured: isFeatured(r.id), mine: !isPublic() || (!!owner && owner === viewer.owner) }));
      return send(res, 200, { runs, public: isPublic() });
    }
    const download = (name: string, type: string, data: string | Buffer) => {
      res.writeHead(200, { 'Content-Type': type, 'Content-Disposition': `attachment; filename="${name.replace(/[^\w .-]+/g, '')}"; filename*=UTF-8''${encodeURIComponent(name)}` });
      res.end(data);
    };
    if (req.method === 'GET' && id && (parts[3] === 'tickets.csv' || parts[3] === 'tickets.md')) {
      const sp = specFor(await loadState(id), Number(url.searchParams.get('v')) || undefined);
      if (!sp) return send(res, 404, { error: 'No spec yet.' });
      const base = `${sp.title.replace(/[^\w -]+/g, '').trim() || 'Spec'} v${sp.version} tickets`;
      return parts[3] === 'tickets.csv' ? download(`${base}.csv`, 'text/csv; charset=utf-8', '\ufeff' + ticketsCsv(sp)) : download(`${base}.md`, 'text/markdown; charset=utf-8', ticketsMd(sp));
    }
    if (req.method === 'GET' && id && parts[3] === 'kit.docx') {
      const doc = kitDocx(await loadState(id));
      if (!doc) return send(res, 404, { error: 'No validation kit yet.' });
      return download(doc.name, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', doc.buffer);
    }
    if (req.method === 'POST' && id && parts[3] === 'kit') {
      await k(() => startKit(id));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'GET' && id && parts[3] === 'spec.docx') {
      const state = await loadState(id);
      const doc = specDocx(state, Number(url.searchParams.get('v')) || undefined);
      if (!doc) return send(res, 404, { error: 'No spec yet.' });
      res.writeHead(200, { 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'Content-Disposition': `attachment; filename="${doc.name.replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(doc.name)}` });
      return res.end(doc.buffer);
    }
    if (req.method === 'GET' && id && parts[3] === 'spec.md') {
      const state = await loadState(id);
      const v = Number(url.searchParams.get('v')) || undefined;
      const md = specMd(state, v);
      if (!md) return send(res, 404, { error: 'No spec yet.' });
      const name = `${(state.specs?.find((x) => x.version === (v ?? state.chosenSpec))?.title ?? 'spec').replace(/[^\w -]+/g, '').trim().replace(/\s+/g, '-') || 'spec'}-v${v ?? state.chosenSpec}.md`;
      res.writeHead(200, { 'Content-Type': 'text/markdown; charset=utf-8', 'Content-Disposition': `attachment; filename="${name}"` });
      return res.end(md);
    }
    if (req.method === 'GET' && id) {
      const state = workingState(id) ?? (await loadState(id));
      const excerpts: Record<string, { content: string; title: string; published?: string; retrievedAt?: string; hash?: string }> = {};
      const all = [...Object.values(state.searchCache ?? {}).flatMap((c) => c?.results ?? []), ...Object.values(state.followUpResults ?? {}).flatMap((r) => r ?? [])];
      for (const r of all) if (!excerpts[r.url]) excerpts[r.url] = { content: r.content.slice(0, 2500), title: r.title, ...(r.published ? { published: r.published } : {}), ...(r.retrievedAt ? { retrievedAt: r.retrievedAt, hash: r.hash } : {}) };
      const { searchCache: _omit, followUpResults: _omit2, owner: _owner, ...lean } = state;
      return send(res, 200, { state: lean, findings: indexFindings(state), decision: state.synthesis?.bottomLine ? decide(state) : undefined, excerpts, running: isActive(id), live: liveCalls(id), now: Date.now(), canEdit: canEdit(state, viewer), featured: isFeatured(id) });
    }
    if (req.method === 'POST' && !id) {
      const idea = String(b.idea ?? '').trim();
      if (idea.length < 10) return send(res, 400, { error: 'Describe the product idea in a sentence.' });
      const lim = withKeys(keys, () => limitStatus(RUN_MODELS, visitor));
      if (!lim.canStart) return send(res, 429, { error: lim.message, limit: lim, ownKeys: !!keys });
      const depth = b.depth === 'quick' ? 'quick' : 'thorough';
      const defaults: ResearcherRole[] = depth === 'quick' ? ['market', 'competitors'] : [...ALL_RESEARCHERS];
      const researchers = (Array.isArray(b.researchers) ? b.researchers : defaults).filter((r): r is ResearcherRole => (ALL_RESEARCHERS as unknown[]).includes(r));
      const text = (k: string) => String(b[k] ?? '').trim();
      const extra: Record<string, string> = {};
      for (const k of ['constraints', 'decision', 'company', 'problem', 'targetUser', 'known', 'mustCheck']) if (text(k)) extra[k] = text(k).slice(0, 600);
      const state = await withKeys(keys, () => startTeam({
        idea: idea.slice(0, 600),
        market: text('market') || 'India',
        researchers: researchers.length ? researchers : defaults,
        depth,
        ...extra,
        ...(keys ? { ownKeys: true } : {}),
      }, isPublic() ? viewer.owner : undefined));
      if (keys) rememberRunKeys(state.id, keys);
      else countRun(visitor);
      return send(res, 200, { id: state.id });
    }
    if (req.method === 'POST' && id && parts[3] === 'answers') {
      const answers: Record<string, string> = {};
      if (b.answers && typeof b.answers === 'object') for (const [k, v] of Object.entries(b.answers as Record<string, unknown>)) if (String(v ?? '').trim()) answers[k] = String(v).trim().slice(0, 400);
      await answerClarification(id, b.skip ? 'skip' : answers);
      await k(() => startResume(id));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && id && parts[3] === 'resume') {
      // a paused run waits for its limit: resuming early would only pause it again
      const st = await loadState(id);
      if (st.status === 'paused' && st.paused) {
        const stillOut = k(() => (st.paused!.service === 'tavily' ? isOut('tavily') : RUN_MODELS.every((m) => isOut(m))));
        if (stillOut) return send(res, 429, { error: "The free limit hasn't reset yet. Try again after the time shown on this run.", resetsAt: st.paused.resetsAt });
      }
      await k(() => startResume(id));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && id && parts[3] === 'rebrief') {
      await k(() => startRebrief(id, { verify: !!b.verify || !!b.recheck, recheck: !!b.recheck }));
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && id && parts[3] === 'spotcheck') {
      const verdict = String(b.verdict);
      if (!['right', 'wrong', 'unsure'].includes(verdict)) return send(res, 400, { error: 'verdict must be right, wrong or unsure' });
      await spotCheck(id, String(b.key ?? ''), verdict as 'right', String(b.note ?? '').trim().slice(0, 400) || undefined);
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && id && parts[3] === 'approve') {
      const state = await loadState(id);
      const note = String(b.note ?? '').trim();
      if (b.reject) await approveRun(id, { approved: false, ...(note ? { note } : {}) });
      else {
        const segment = pickSegment(String(b.segment ?? ''), state.synthesis?.segments ?? []);
        if (!segment) return send(res, 400, { error: 'Pick a segment or type your own.' });
        const after = await approveRun(id, { approved: true, segment, ...(note ? { note } : {}) });
        if (!after.specs?.length) await k(() => startSpec(id));
      }
      return send(res, 200, { ok: true });
    }
    if (req.method === 'POST' && id && parts[3] === 'spec') {
      const feedback = String(b.feedback ?? '').trim().slice(0, 1500);
      await k(() => startSpec(id, feedback || undefined));
      return send(res, 200, { ok: true });
    }
    send(res, 404, { error: 'Not found' });
  } catch (err) {
    send(res, 500, { error: (err as Error).message });
  }
}).listen(PORT, () => console.log(`PM Research Team: open http://localhost:${PORT}  (Ctrl+C to stop)`));
