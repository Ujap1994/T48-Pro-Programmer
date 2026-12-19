/**
 * Update notification (never an auto-update): asks the public GitHub Releases
 * API whether a newer version exists. The app only shows the release notes and
 * lets the user cancel, open the download page, or skip that version.
 */

export const RELEASES_REPO = "Ujap1994/T48-Pro-Programmer";
const API = `https://api.github.com/repos/${RELEASES_REPO}`;
const PAGE_PREFIX = "https://github.com/";
const MAX_NOTES = 20_000;

export interface UpdateInfo {
  version: string;
  notes: string;
  url: string;
}

interface Parsed {
  core: [number, number, number];
  pre: string[] | undefined;
}

function parse(text: string): Parsed | undefined {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(text.trim());
  if (!m) return undefined;
  return { core: [Number(m[1]), Number(m[2]), Number(m[3])], pre: m[4]?.split(".") };
}

/** Semantic-version order; `undefined` when either side is not a version. */
export function compareVersions(a: string, b: string): number | undefined {
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return undefined;
  for (let i = 0; i < 3; i++) {
    const d = x.core[i]! - y.core[i]!;
    if (d !== 0) return d;
  }
  if (!x.pre && !y.pre) return 0;
  if (!x.pre) return 1;
  if (!y.pre) return -1;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i];
    const q = y.pre[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    const pn = /^\d+$/.test(p);
    const qn = /^\d+$/.test(q);
    if (pn && qn) {
      if (Number(p) !== Number(q)) return Number(p) - Number(q);
    } else if (pn !== qn) {
      return pn ? -1 : 1;
    } else if (p !== q) {
      return p < q ? -1 : 1;
    }
  }
  return 0;
}

const isPrerelease = (version: string): boolean => parse(version)?.pre !== undefined;

interface Candidate {
  version: string;
  notes: string;
  url: string;
  prerelease: boolean;
}

function candidate(raw: unknown): Candidate | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.tag_name !== "string" || !parse(r.tag_name)) return undefined;
  if (typeof r.html_url !== "string" || !r.html_url.startsWith(PAGE_PREFIX)) return undefined;
  if (r.draft === true) return undefined;
  const version = r.tag_name.replace(/^v/, "");
  return {
    version,
    notes: typeof r.body === "string" ? r.body.slice(0, MAX_NOTES) : "",
    url: r.html_url,
    prerelease: r.prerelease === true || isPrerelease(version),
  };
}

/**
 * Returns the newest release that is newer than `current`, not skipped, and
 * eligible (pre-releases only for users already on a pre-release). Every
 * failure — offline, rate limit, unexpected answer — returns `null`.
 */
export async function checkForUpdate(
  current: string,
  fetchJson: () => Promise<unknown>,
  skipped: readonly string[],
): Promise<UpdateInfo | null> {
  let payload: unknown;
  try {
    payload = await fetchJson();
  } catch {
    return null;
  }
  const onPrerelease = isPrerelease(current);
  const best = (Array.isArray(payload) ? payload : [payload])
    .map(candidate)
    .filter((c): c is Candidate => c !== undefined)
    .filter((c) => onPrerelease || !c.prerelease)
    .filter((c) => !skipped.includes(c.version))
    .filter((c) => (compareVersions(c.version, current) ?? 0) > 0)
    .sort((a, b) => compareVersions(b.version, a.version) ?? 0)[0];
  return best ? { version: best.version, notes: best.notes, url: best.url } : null;
}

/** The real network call: generic User-Agent, no identifiers, short timeout. */
export function releaseFetcher(
  current: string,
  fetchImpl: typeof fetch = fetch,
  apiBase: string = API,
): () => Promise<unknown> {
  const url = isPrerelease(current)
    ? `${apiBase}/releases?per_page=10`
    : `${apiBase}/releases/latest`;
  return async () => {
    const response = await fetchImpl(url, {
      headers: { Accept: "application/vnd.github+json", "User-Agent": "t48-pro-programmer" },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
    return response.json();
  };
}
