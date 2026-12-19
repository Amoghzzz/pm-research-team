import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { createHash, timingSafeEqual } from 'node:crypto';
import path from 'node:path';

/**
 * Who may see and change which run.
 *
 * On your own laptop (PUBLIC unset) nothing is restricted: you see and control every run, as before.
 * On a public site (PUBLIC=1 in the host's settings):
 *  - each visitor owns the runs they start (tagged with a one-way fingerprint of their browser cookie) and
 *    only they can see them, act on them or download them;
 *  - example runs are visible to everyone, read-only: any run folder placed in examples/ (committed to git)
 *    is copied into runs/ when the server starts and featured;
 *  - you can see everything with an admin link: open /?admin=<ADMIN_TOKEN> once (it sets a cookie).
 */

export const isPublic = (): boolean => /^(1|true|yes)$/i.test(process.env.PUBLIC ?? '');

/** The owner tag of a visitor: a one-way fingerprint of their cookie id, so the cookie itself isn't stored in runs. */
export const ownerTag = (cookieId: string): string => createHash('sha256').update(`owner:${cookieId}`).digest('hex').slice(0, 20);

const EXAMPLES_DIR = path.resolve('examples');
let featured = new Set<string>();

/** Copies example runs into runs/ (if missing) and remembers them as featured. Call once at startup. */
export function loadExamples(runsDir: string): string[] {
  const ids: string[] = [];
  if (existsSync(EXAMPLES_DIR)) {
    mkdirSync(runsDir, { recursive: true });
    for (const id of readdirSync(EXAMPLES_DIR)) {
      if (!/^[\w-]+$/.test(id) || !existsSync(path.join(EXAMPLES_DIR, id, 'state.json'))) continue;
      const dest = path.join(runsDir, id);
      if (!existsSync(dest)) cpSync(path.join(EXAMPLES_DIR, id), dest, { recursive: true });
      ids.push(id);
    }
  }
  featured = new Set(ids);
  return ids;
}
export const isFeatured = (runId: string): boolean => featured.has(runId);

/** Is this request from you (the admin)? Only on a public site, with ADMIN_TOKEN set and given. */
export function isAdmin(token: string | undefined): boolean {
  const want = process.env.ADMIN_TOKEN?.trim();
  if (!want || !token || want.length < 12) return false;
  const a = Buffer.from(want), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface Viewer {
  owner: string; // this visitor's owner tag
  admin: boolean;
}

/** May this visitor see the run (and download from it)? */
export function canView(run: { id: string; owner?: string }, v: Viewer): boolean {
  if (!isPublic() || v.admin) return true;
  return isFeatured(run.id) || (!!run.owner && run.owner === v.owner);
}

/** May this visitor act on the run (approve, resume, write the spec, spot-check...)? Example runs are read-only. */
export function canEdit(run: { id: string; owner?: string }, v: Viewer): boolean {
  if (!isPublic() || v.admin) return true;
  return !isFeatured(run.id) && !!run.owner && run.owner === v.owner;
}
