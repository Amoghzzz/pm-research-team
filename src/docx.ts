/**
 * The spec as a Word document (.docx), built with no extra packages: a .docx is a zip of a few XML files,
 * so this writes those files and zips them (stored, no compression) with Node's own Buffer and a CRC32.
 */
import { indexFindings, type RunState } from './state.js';

// ---------- a tiny zip writer (store method) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function zip(files: { name: string; data: string }[]): Buffer {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8'), data = Buffer.from(f.data, 'utf8'), crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
    lh.writeUInt16LE(0, 10); lh.writeUInt16LE(0x21, 12); lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(0, 12); ch.writeUInt16LE(0x21, 14); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
    ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
    locals.push(lh, name, data);
    centrals.push(ch, name);
    offset += lh.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6);
  end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16); end.writeUInt16LE(0, 20);
  return Buffer.concat([...locals, cd, end]);
}

// ---------- WordprocessingML helpers ----------
const BRAND = '0F3D3A', MUTED = '6B7775', LINE = 'D6DFDE', SHADE = 'EEF4F3';
const x = (s: unknown) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
type Run = string | { t: string; b?: boolean; i?: boolean; color?: string; size?: number };
function runs(parts: Run[]): string {
  return parts.map((p) => {
    const r = typeof p === 'string' ? { t: p } : p;
    const pr = [r.b && '<w:b/>', r.i && '<w:i/>', r.color && `<w:color w:val="${r.color}"/>`, r.size && `<w:sz w:val="${r.size}"/><w:szCs w:val="${r.size}"/>`].filter(Boolean).join('');
    return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}<w:t xml:space="preserve">${x(r.t)}</w:t></w:r>`;
  }).join('');
}
const para = (parts: Run[], style?: string, extra = '') => `<w:p>${style || extra ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${extra}</w:pPr>` : ''}${runs(parts)}</w:p>`;
const h1 = (t: string) => para([t], 'Heading1');
const h2 = (t: string) => para([t], 'Heading2');
const bullet = (parts: Run[], level = 0) => para(parts, 'ListParagraph', `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="1"/></w:numPr>`);
const numbered = (parts: Run[]) => para(parts, 'ListParagraph', `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>`);
const cite = (ids: string[]): Run[] => (ids?.length ? [{ t: `  [${ids.join(', ')}]`, color: MUTED, size: 18 }] : []);
function table(head: string[], rows: Run[][][], widths: number[]): string {
  const total = widths.reduce((a, b) => a + b, 0);
  const cell = (content: Run[], w: number, header: boolean) =>
    `<w:tc><w:tcPr><w:tcW w:w="${Math.round((w / total) * 9360)}" w:type="dxa"/>${header ? `<w:shd w:val="clear" w:color="auto" w:fill="${SHADE}"/>` : ''}</w:tcPr>${para(header ? content.map((c) => (typeof c === 'string' ? { t: c, b: true, color: BRAND } : { ...c, b: true })) : content, undefined, '<w:spacing w:before="40" w:after="40"/>')}</w:tc>`;
  const border = `<w:top w:val="single" w:sz="4" w:color="${LINE}"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="4" w:color="${LINE}"/><w:right w:val="nil"/><w:insideH w:val="single" w:sz="4" w:color="${LINE}"/><w:insideV w:val="nil"/>`;
  return `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>${border}</w:tblBorders><w:tblCellMar><w:left w:w="100" w:type="dxa"/><w:right w:w="100" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${Math.round((w / total) * 9360)}"/>`).join('')}</w:tblGrid>` +
    (head.some(Boolean) ? `<w:tr><w:trPr><w:tblHeader/></w:trPr>${head.map((h, i) => cell([h], widths[i], true)).join('')}</w:tr>` : '') +
    rows.map((r) => `<w:tr><w:trPr><w:cantSplit/></w:trPr>${r.map((c, i) => cell(c, widths[i], false)).join('')}</w:tr>`).join('') + `</w:tbl>` + para([''], undefined, '<w:spacing w:after="60"/>');
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="Calibri" w:cs="Calibri"/><w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="1C2625"/><w:lang w:val="en-IN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="80"/></w:pPr><w:rPr><w:b/><w:color w:val="${BRAND}"/><w:sz w:val="48"/><w:szCs w:val="48"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="100"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="${LINE}"/></w:pBdr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="${BRAND}"/><w:sz w:val="30"/><w:szCs w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="${BRAND}"/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListParagraph"><w:name w:val="List Paragraph"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="60"/></w:pPr></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;
const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="hybridMultilevel"/>
<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl>
<w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="☐"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="900" w:hanging="360"/></w:pPr></w:lvl>
</w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="360" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';

/** The chosen (or given) spec version as a .docx, or null if there is none. */
export function specDocx(state: RunState, version?: number): { buffer: Buffer; name: string } | null {
  const v = version ?? state.chosenSpec ?? state.specs?.at(-1)?.version;
  const sp = state.specs?.find((s) => s.version === v);
  if (!sp) return null;
  const rv = state.reviews?.find((r) => r.version === sp.version);
  const byId = new Map(indexFindings(state).map((f) => [f.id, f]));
  const b: string[] = [];
  b.push(para([sp.title], 'Title'));
  b.push(para([{ t: sp.oneLiner, i: true, size: 26 }]));
  b.push(para([{ t: `Product spec, version ${sp.version}. For: ${sp.segment}.${rv ? ` Critic score ${rv.score}/100.` : ''} Written ${new Date(sp.at ?? Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}.`, color: MUTED, size: 20 }]));

  b.push(h1('Problem'), para([sp.problem, ...cite(sp.problemFindingIds)]));
  if (sp.jobToBeDone) b.push(h1('Job to be done'), para([{ t: sp.jobToBeDone, i: true }]));
  b.push(h1('Who it is for'), para([{ t: `${sp.persona.who}. `, b: true }, sp.persona.context, ...cite(sp.persona.findingIds)]));
  b.push(h1('Why build it'), para([sp.whyUs.text, ...cite(sp.whyUs.findingIds)]));
  b.push(h1('Goals'), table(['Goal', 'Metric', 'Target', 'Baseline'], sp.goals.map((g) => [[g.goal, ...cite(g.findingIds)], [g.metric], [{ t: g.target, b: true }], [{ t: g.baseline, color: MUTED }]]), [3, 3, 2.4, 1.6]));
  b.push(h1('Scope'), h2('MVP'), ...sp.scope.mvp.map((m) => bullet([m])), h2('Later'), ...sp.scope.later.map((m) => bullet([m])), h2('Not in scope'), ...sp.nonGoals.map((n) => bullet([n])));
  b.push(h1('User stories'), ...sp.stories.map((s) => bullet([{ t: `${s.id}  `, b: true }, `As ${s.asA}, I want ${s.iWant}, so that ${s.soThat.replace(/[.\s]+$/, '')}.`])));
  b.push(h1('Requirements'));
  for (const p of ['must', 'should', 'could'] as const) {
    const rs = sp.requirements.filter((r) => r.priority === p);
    if (!rs.length) continue;
    b.push(h2(p === 'must' ? 'Must have' : p === 'should' ? 'Should have' : 'Could have'));
    for (const r of rs) {
      b.push(bullet([{ t: `${r.id}  `, b: true }, r.text, ...(r.basis === 'evidence' ? cite(r.findingIds) : [{ t: '  (assumption, not backed by the research)', i: true, color: 'A15C00', size: 18 }]), ...(r.assumptionIds?.length ? [{ t: `  depends on ${r.assumptionIds.join(', ')}`, color: MUTED, size: 18 }] : [])]));
      for (const a of r.acceptance) b.push(bullet([a], 1));
    }
  }
  if (sp.currentJourney?.length) b.push(h1('How they do it today'), table(['Step', 'What it costs them'], sp.currentJourney.map((j) => [[{ t: j.step, b: true }], [j.pain]]), [4, 6]));
  b.push(h1(sp.currentJourney?.length ? 'With this feature' : 'Main flow'), ...sp.flow.map((f) => numbered([{ t: `${f.step}: `, b: true }, f.detail])));
  if (sp.nfrs?.length) b.push(h1('Non-functional requirements'), table(['Area', 'Requirement'], sp.nfrs.map((n) => [[{ t: n.area, b: true }], [n.requirement]]), [2.5, 7.5]));
  if (sp.dependencies?.length) b.push(h1('Dependencies'), table(['Dependency', 'Kind', 'Owner'], sp.dependencies.map((d) => [[d.item], [d.kind], [d.owner]]), [6, 2, 2]));
  if (sp.analytics?.length) b.push(h1('Analytics events'), table(['Event', 'When it fires', 'Properties'], sp.analytics.map((e) => [[{ t: e.event, b: true }], [e.when], [e.properties.join(', ')]]), [3, 4, 3]));
  b.push(h1('Edge cases'), table(['Case', 'What happens'], sp.edgeCases.map((e) => [[{ t: e.case, b: true }], [e.handling]]), [4, 6]));
  b.push(h1('Risks'), table(['Risk', 'Mitigation', 'Owner'], sp.risks.map((r) => [[r.risk, ...cite(r.findingIds)], [r.mitigation], [r.owner]]), [4, 4.6, 1.4]));
  if (sp.compliance.length) b.push(h1('Compliance'), ...sp.compliance.map((c) => bullet([c.item, ...cite(c.findingIds)])));
  if (sp.rollout?.length) b.push(h1('Rollout'), table(['Phase', 'Who gets it', 'Move on when'], sp.rollout.map((r) => [[{ t: r.phase, b: true }], [r.who], [r.exitCriteria]]), [2.5, 3.5, 4]), ...(sp.rollback ? [para([{ t: 'Rollback: ', b: true }, sp.rollback])] : []));
  b.push(h1('Open questions'), table(['Question', 'Owner'], sp.openQuestions.map((q) => [[q.question], [q.owner]]), [8, 2]));
  if (sp.assumptions.length) b.push(h1('Assumptions the research did not prove'), ...sp.assumptions.map((a) => bullet([a])));
  if (rv) {
    const open = rv.items.filter((i) => i.result !== 'pass');
    b.push(h1(`Critic's review: ${rv.score}/100`), para([rv.summary]));
    b.push(para([{ t: `${rv.items.length - open.length} of ${rv.items.length} checks pass. Reviewed by ${rv.model.replace(/^groq:(openai\/)?/, '')}; written by ${sp.model}.`, color: MUTED, size: 20 }]));
    if (open.length) b.push(table(['Check', 'Result', 'What to fix'], open.map((i) => [[i.check], [i.result], [i.fix || i.note]]), [3.4, 1.2, 5.4]));
  }
  const ids = [...new Set([sp.problemFindingIds, sp.persona.findingIds, sp.whyUs.findingIds, ...sp.goals.map((g) => g.findingIds), ...sp.requirements.map((r) => r.findingIds), ...sp.risks.map((r) => r.findingIds), ...sp.compliance.map((c) => c.findingIds)].flat())];
  if (ids.length) {
    b.push(h1('Evidence cited'));
    for (const id of ids) {
      const f = byId.get(id);
      if (f) b.push(bullet([{ t: `${id}  `, b: true }, f.claim, { t: `  ${f.sources.map((s) => s.url).join('  ')}`, color: MUTED, size: 16 }]));
    }
  }
  const name = `${sp.title.replace(/[^\w -]+/g, '').trim().replace(/\s+/g, ' ') || 'Spec'} v${sp.version}.docx`;
  return { buffer: packDocx(b), name };
}

/** Wraps body paragraphs into a complete .docx file. */
export function packDocx(b: string[]): Buffer {
  const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${b.join('')}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1270" w:right="1270" w:bottom="1270" w:left="1270" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const files = [
    { name: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>` },
    { name: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>` },
    { name: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/></Relationships>` },
    { name: 'word/document.xml', data: document },
    { name: 'word/styles.xml', data: STYLES },
    { name: 'word/numbering.xml', data: NUMBERING },
  ];
  return zip(files);
}

/** The validation kit for a "check first" call, as a Word document to take into interviews. */
export function kitDocx(state: RunState): { buffer: Buffer; name: string } | null {
  const k = state.kit;
  if (!k) return null;
  const asm = new Map((state.synthesis?.assumptions ?? []).map((a) => [a.id, a]));
  const title = state.brief?.title ?? state.input.idea.slice(0, 60);
  const b: string[] = [];
  b.push(para([`Validation kit: ${title}`], 'Title'));
  b.push(para([{ t: 'What to settle before building. Set the pass and fail lines before you run each test.', color: MUTED, size: 20 }]));
  b.push(h1('Customer interview'), para([{ t: 'Goal: ', b: true }, k.interview.goal]), para([{ t: 'Who to talk to: ', b: true }, k.interview.recruit]));
  b.push(h2('Screener'), ...k.interview.screener.map((q) => bullet([q])));
  b.push(h2('Questions'), ...k.interview.questions.map((q) => numbered([q])));
  b.push(h2('Listen for'), ...k.interview.listenFor.map((q) => bullet([q])));
  b.push(h1('Experiments'));
  for (const e of k.experiments) {
    const a = asm.get(e.assumptionId);
    b.push(h2(a ? `${e.assumptionId}: ${a.text}` : e.hypothesis.slice(0, 80)));
    b.push(table(['', ''], [
      [[{ t: 'Hypothesis', b: true }], [e.hypothesis]],
      [[{ t: 'Method', b: true }], [e.method]],
      [[{ t: 'Sample', b: true }], [e.sample]],
      [[{ t: 'Pass if', b: true }], [e.success]],
      [[{ t: 'Fail if', b: true }], [e.failure]],
      [[{ t: 'Effort', b: true }], [e.effort]],
      [[{ t: 'Then', b: true }], [e.decides]],
    ], [2, 8]));
  }
  return { buffer: packDocx(b), name: `Validation kit ${title.replace(/[^\w -]+/g, '').trim()}.docx` };
}
