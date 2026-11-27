/**
 * VNDB metadata lookup. No API key required (public Kana API).
 * Matching is scored so "confident" matches can auto-apply and everything else
 * is left for the user to review: a wrong cover is worse than no cover.
 */

export interface VndbMatch {
  id: string;
  title: string;
  alttitle: string | null;
  coverUrl: string | null;
  released: string | null;
  developer: string | null;
  /** 1-10 community average, or null when unrated. */
  rating: number | null;
  votecount: number | null;
  /** Play length in minutes, when enough voters reported it. */
  lengthMinutes: number | null;
  description: string | null;
  tags: string[];
  score: number;
}

interface VndbResult {
  id: string;
  title: string;
  alttitle?: string | null;
  image?: {
    url?: string | null;
    /** VNDB flags explicit art; a cover flag lets us prefer the cleaner one. */
    sexual?: number | null;
    dims?: [number, number] | null;
  } | null;
  released?: string | null;
  developers?: { name: string }[];
  rating?: number | null;
  votecount?: number | null;
  length_minutes?: number | null;
  description?: string | null;
  tags?: { name: string; rating?: number | null; category?: string | null; spoiler?: number | null }[];
}

const API = "https://api.vndb.org/kana/vn";

/** Fields fetched for every lookup; kept in one place so paths cannot drift. */
const FIELDS =
  "id,title,alttitle,image.url,image.sexual,image.dims,released,developers.name,rating,votecount,length_minutes,description,tags.name,tags.rating,tags.category,tags.spoiler";

/** Strips the noise that scene folder names carry and VNDB titles never have. */
export function normalizeTitle(s: string): string {
  return s
    .normalize("NFD") // "café" -> "cafe" so accents do not swallow the letter
    .replace(/[\u0300-\u036f]/g, "")
    // "AnotherChance" -> "Another Chance": scene folders often drop the space,
    // which otherwise makes no token overlap with VNDB's spaced title at all.
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, " ") // [Shiravune]
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(v?\d+(\.\d+)+[a-z]?)\b/g, " ") // versions
    .replace(/\b(eng|en|english|uncensored|censored|pc|final|complete|edition|patch)\b/g, " ")
    .replace(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/g, " ")
    .trim();
}

function tokens(s: string): Set<string> {
  return new Set(normalizeTitle(s).split(" ").filter((t) => t.length >= 2));
}

/**
 * 0..1 similarity between a folder title and a VNDB title (latin or original).
 * Exact normalized equality is 1; heavy overlap scores high enough to auto-apply.
 */
export function similarity(folderTitle: string, vndbTitle: string): number {
  const a = normalizeTitle(folderTitle);
  const b = normalizeTitle(vndbTitle);
  if (!a || !b) return 0;
  if (a === b) return 1;
  // Same title, different spacing/CamelCase ("AnotherChance" vs "Another Chance").
  if (a.replace(/ /g, "") === b.replace(/ /g, "")) return 1;

  // Scene folder names often embed the VNDB title ("aokana four rhythms...").
  if (a.includes(b) || b.includes(a)) {
    const ratio = Math.min(a.length, b.length) / Math.max(a.length, b.length);
    return 0.8 + 0.2 * ratio;
  }

  const ta = tokens(folderTitle);
  const tb = tokens(vndbTitle);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / Math.max(ta.size, tb.size);
}

/** Threshold above which a match is trusted without asking. */
export const CONFIDENT = 0.75;

async function search(term: string): Promise<VndbResult[]> {
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      filters: ["search", "=", term],
      fields: FIELDS,
      results: 5,
    }),
  });
  if (!res.ok) throw new Error(`VNDB ${res.status}`);
  const json = (await res.json()) as { results?: VndbResult[] };
  return json.results ?? [];
}

/** Best VNDB candidate for a folder title, with a confidence score. */
export async function lookupGame(folderTitle: string): Promise<VndbMatch | null> {
  const cleaned = normalizeTitle(folderTitle);
  if (cleaned.length < 3) return null;

  let results: VndbResult[] = [];
  try {
    results = await search(cleaned);
  } catch {
    return null;
  }

  let best: VndbMatch | null = null;
  for (const r of results) {
    // Compare against both the latin and original title, keep the stronger.
    const score = Math.max(similarity(folderTitle, r.title), r.alttitle ? similarity(folderTitle, r.alttitle) : 0);
    if (!best || score > best.score) {
      best = toMatch(r, score);
    }
  }
  return best;
}

function toMatch(r: VndbResult, score: number): VndbMatch {
  return {
    id: r.id,
    title: r.title,
    alttitle: r.alttitle ?? null,
    coverUrl: pickCoverUrl(r),
    released: r.released ?? null,
    developer: r.developers?.[0]?.name ?? null,
    rating: r.rating ?? null,
    votecount: r.votecount ?? null,
    lengthMinutes: r.length_minutes ?? null,
    description: summary(r.description),
    tags: topTags(r.tags),
    score,
  };
}

/** VNDB descriptions are BBCode; keep the first sentence or two as plain text. */
function summary(desc: string | null | undefined): string | null {
  if (!desc) return null;
  const plain = desc
    .replace(/\[\/?(?:url|spoiler|quote|b|i|u|s)(?:=[^\]]*)?\]/gi, "")
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= 240) return plain;
  const cut = plain.slice(0, 240);
  const lastStop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
  return (lastStop > 120 ? cut.slice(0, lastStop + 1) : cut.trimEnd() + "…");
}

/** Highest-rated non-spoiler tags, which describe a VN best. */
function topTags(tags: VndbResult["tags"]): string[] {
  if (!tags) return [];
  return tags
    .filter((t) => !t.spoiler && t.rating != null && t.rating >= 2)
    .sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0))
    .slice(0, 6)
    .map((t) => t.name);
}

/**
 * VNDB cover art is inconsistent: posters, wide banners, and tiny thumbs.
 * Portrait is preferred, but landscape art is still better than no art at all:
 * the CSS box crops it. Only genuinely unusable thumbnails are rejected.
 */
export function pickCoverUrl(r: VndbResult): string | null {
  const url = r.image?.url ?? null;
  if (!url) return null;

  const dims = r.image?.dims;
  if (dims && dims[0] > 0 && dims[1] > 0) {
    // Too small to fill a cover box without turning to mush.
    if (dims[0] < 150) return null;
  }
  return url;
}

/**
 * Manual search for games auto-matching missed. Returns the raw candidates so
 * the user picks, instead of guessing which one they meant.
 */
export async function searchVndb(term: string): Promise<VndbMatch[]> {
  const cleaned = normalizeTitle(term);
  if (cleaned.length < 2) return [];
  try {
    const results = await search(cleaned);
    return results.map((r) => toMatch(r, similarity(term, r.title)));
  } catch {
    return [];
  }
}

/**
 * Route names for a VN, taken from its cast rather than its prose.
 *
 * VNDB has no route field, but it does mark each character's role in the VN:
 * "primary" is the cast the player actually routes through, "main" is the
 * protagonist, "side" is everyone else. On a romance VN the primaries are the
 * routes, which beats any guess made from staff notes.
 */
export async function fetchRoutes(vndbId: string): Promise<string[]> {
  if (!/^v\d+$/.test(vndbId)) return [];
  try {
    const res = await fetch("https://api.vndb.org/kana/character", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filters: ["vn", "=", ["id", "=", vndbId]],
        fields: "id,name,vns{id,role}",
        // A big cast is normal; the cap only guards a runaway response.
        results: 100,
      }),
    });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: CharacterResult[] };
    const out: string[] = [];
    const seen = new Set<string>();
    for (const c of data.results ?? []) {
      // A character can appear in several VNs; judge only its role in this one.
      const role = c.vns?.find((v) => v.id === vndbId)?.role;
      if (role !== "primary") continue;
      const name = c.name?.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      out.push(name);
    }
    return out;
  } catch {
    return [];
  }
}

interface CharacterResult {
  id: string;
  name?: string;
  vns?: { id: string; role?: string }[];
}

/** Direct lookup by id, used to backfill details for already-matched games. */
export async function lookupById(vndbId: string): Promise<VndbMatch | null> {
  try {
    const res = await fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        filters: ["id", "=", vndbId],
        fields: FIELDS,
        results: 1,
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { results?: VndbResult[] };
    const r = json.results?.[0];
    return r ? toMatch(r, 1) : null;
  } catch {
    return null;
  }
}
