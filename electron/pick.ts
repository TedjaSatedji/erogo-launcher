/**
 * Exe selection heuristic for a messy VN library.
 *
 * Kept free of electron/fs on purpose: pure string logic so it can be unit tested.
 * A folder holds 1 real game exe plus 0-4 pieces of junk; we must pick the game.
 */

/** Names never worth launching. Matched case-insensitively without extension. */
const JUNK = [
  "unitycrashhandler64",
  "unitycrashhandler32",
  "unins000",
  "uninst",
  "uninstall",
  "uninstaller",
  "setup",
  "ihsetup",
  "config",
  "setting",
  "settings",
  "envsetting",
  "opensavefolder",
  "resetsconfig",
  "resetconfig",
  "notification_helper",
  "dxwebsetup",
  "vcredist_x86",
  "vcredist_x64",
  "vc_redist.x64",
  "vc_redist.x86",
  "autoupdata",
  "update",
  "updater",
  "crack",
  "quicksfv",
  "sfv",
  "checksum",
  "hasher",
];

/** Subfolder names that never contain the game. */
const JUNK_DIRS = [
  "redist",
  "redistributable",
  "directx",
  "_commonredist",
  "voice editor",
  // Toolkits bundled inside a game folder (KKManager and friends).
  "kkmanager",
  "sb3utility",
  "utils",
  "utilities",
  "tools",
];

/**
 * Japanese/Chinese helper exes that share no words with the English folder name,
 * so scoring cannot reject them. Matched as substrings.
 */
const JUNK_SUBSTRINGS = [
  "エンジン設定", // engine settings
  "設定", // settings
  "ファイル破損", // file corruption check
  "チェックツール", // check tool
  "存档", // save folder (zh)
  "セーブデータ", // save data
  "セーブ", // save
  "readme",
];

export function isJunkExe(fileName: string): boolean {
  const stem = baseStem(fileName).toLowerCase();
  if (JUNK.includes(stem)) return true;
  if (stem.startsWith("unins") || stem.startsWith("vc_redist")) return true;
  // strawberry / misc patch installers: "sweet-home-1.01-patch", bare "patch.exe"
  if (/patch/.test(stem) && !/^\d+$/.test(stem)) return true;
  // cracked-copy shims: "Saimin_Gakushu_crack"
  if (/(^|[^a-z0-9])crack(ed)?($|[^a-z0-9])/.test(stem)) return true;
  // famous-symbol prefix marks bundled installers, not the game
  if (/^[◆◇★☆●○■□※]/.test(stem)) return true;
  if (JUNK_SUBSTRINGS.some((j) => stem.includes(j))) return true;
  return false;
}

export function isJunkDir(segments: string[]): boolean {
  return segments.some((s) => {
    // Folder names often carry tags: "[UTILITY] KKManager".
    const low = s.trim().toLowerCase().replace(/^\[[^\]]*\]\s*/, "");
    return JUNK_DIRS.includes(low);
  });
}

/** Extensions we can launch, in preference order. */
export const LAUNCHABLE_RE = /\.(e?xe|lnk|bat|cmd)$/i;

export function isLaunchableFile(fileName: string): boolean {
  if (LAUNCHABLE_RE.test(fileName)) return !isJunkExe(fileName);
  return /^index\.html?$/i.test(fileName);
}

/** "Game.exe.exe" -> "game.exe"; "GAME.EXE" -> "game"; "x.eXe" -> "x". */
function baseStem(fileName: string): string {
  let n = fileName.replace(/\.(exe|lnk|bat|cmd|html?)$/i, "");
  if (/\.exe$/i.test(n)) n = n.replace(/\.exe$/i, "");
  return n.trim();
}

export function stemOf(fileName: string): string {
  return baseStem(fileName);
}

export interface ExeCandidate {
  abs: string;
  name: string;
  size: number;
}

/**
 * Scores an exe against its game folder. Higher is more likely the real game.
 * Used to rank when a folder has several non-junk exes (e.g. RapeLay.exe + RapeLay English.exe + StartUpRP.exe).
 */
export function scoreExe(exePath: string, folderName: string, relativeDepth: number): number {
  const fileName = exePath.split(/[\\/]/).pop() ?? "";
  const stem = baseStem(fileName).toLowerCase();
  const folder = normalize(folderName);
  let score = 0;

  // Shallow wins: the real game is almost always at or near the root.
  score -= relativeDepth * 120;

  // Name similarity to the folder is the strongest signal.
  const stemNorm = normalize(stem);
  if (stemNorm === folder) score += 200;
  else if (folder.includes(stemNorm) && stemNorm.length >= 3) score += 130;
  else if (stemNorm.includes(folder) && folder.length >= 3) score += 110;
  else if (sharedTokens(folder, stemNorm) > 0) score += 40;

  // Engine launchers: a plain "game" is very often the entry point.
  if (["game", "start", "startup", "launch", "main", "play"].includes(stemNorm)) score += 60;

  // Prefer 64-bit / non-"32" builds when both exist.
  if (/(^|[^a-z0-9])32$/.test(stemNorm) || stemNorm.endsWith("-32")) score -= 30;

  // Very short or version-only exe names ("4908210") are usually helpers.
  if (/^\d+$/.test(stemNorm)) score -= 40;

  // Prefer native .exe over wrapper scripts, shortcuts, or HTML5 entrypoints.
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "bat" || ext === "cmd") score -= 15;
  else if (ext === "lnk") score -= 25;
  else if (ext === "html" || ext === "htm") score -= 50;

  return score;
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, " ") // [Shiravune], [Kimochi]
    .replace(/\.(v?\d+(\.\d+)*[a-z]?)$/i, " ") // trailing version
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function sharedTokens(a: string, b: string): number {
  const ta = new Set(a.split(" ").filter((t) => t.length >= 3));
  const tb = b.split(" ").filter((t) => t.length >= 3);
  return tb.filter((t) => ta.has(t)).length;
}

/** Human title from a folder name: strip tags, scene-group prefixes, versions. */
export function titleFromFolder(folder: string): string {
  let t = folder;
  t = t.replace(/^\s*\[[^\]]*\]\s*/g, ""); // leading [250304] [Shiravune]
  t = t.replace(/\[(ENG|EN|R18|English|Final)\]/gi, "");
  // Strip trailing bracket tags BEFORE separators become spaces, so
  // "(2023.01.27)" is still recognisable as one group. Looped because builds
  // and dates stack: "(Build 10364493) (2023.01.27)".
  let prev: string;
  do {
    prev = t;
    t = t.replace(/\s*\(\s*(?:build\s+)?v?\d[\d.]*\s*\)\s*$/gi, "");
    t = t.replace(/\s*\[\s*v?\d[\d.]*\s*\]\s*$/gi, "");
  } while (t !== prev);
  // Scene naming churn: separators become spaces, so version/trailer stripping
  // runs on a spaced copy and tolerates "-v1.33.2-pc", ".v3.3.4.2", "_ver1.11".
  t = t.replace(/[._]+/g, " ");
  // Version stripping on ASCII names only: a fullwidth "３" is part of a JP title,
  // not a version, and stripping it silently renames real games.
  if (!/[^\x00-\x7f]/.test(t)) {
    // Only a dotted version attached by a separator starts a version tail;
    // a bare number ("Class of 09", "Rance 10") is part of the title.
    t = t.replace(/[-_][\s]*(?:ver|v)?\d+(\.\d+)*([-_\s].*)?$/i, "");
    t = t.replace(/[-\s]+(?:ver|v)\d+(\.\d+)*([-\s].*)?$/i, "");
    t = t.replace(/[-\s]+(en|eng|english|pc|final)$/i, "");
    // Download tags that follow a version, e.g. "-pc".
    t = t.replace(/[-\s]+pc$/i, "");
  }
  t = t.replace(/\s+/g, " ").trim();
  return t || folder;
}

/**
 * Final choice among non-junk exes. Scoring alone fails when the game exe is
 * Japanese and the folder is English, so size and folder affinity are combined.
 * `rel` tells how deep the exe sits; shallower wins ties.
 */
export function chooseExe(
  candidates: (ExeCandidate & { rel: string })[],
  folderName: string,
): (ExeCandidate & { rel: string }) | null {
  if (candidates.length === 0) return null;

  const ranked = candidates.map((c) => {
    const depth = c.rel.split("/").length - 1;
    const nameScore = scoreExe(c.abs, folderName, depth);
    // Size is a weak but reliable prior: the game binary dwarfs helpers (10 KB-600 KB).
    // Log-scaled and capped so it never overrides a clear name match.
    const sizeScore = Math.min(90, Math.round(Math.log10(Math.max(c.size, 1024)) * 18));
    return { c, total: nameScore + sizeScore };
  });

  ranked.sort((a, b) => b.total - a.total || b.c.size - a.c.size);
  return ranked[0]!.c;
}
