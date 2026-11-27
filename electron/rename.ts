/**
 * Folder renaming for a library named by scene releases.
 *
 * Renaming is destructive (breaks the stored exe path), so this module is pure
 * logic only: it computes a safe name and reports why a rename is refused.
 * The caller applies it and re-scans.
 */

/** Characters Windows forbids in a file/folder name. */
const ILLEGAL = /[<>:"/\\|?*\x00-\x1f]/g;

/** Names Windows reserves regardless of extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/** Leaves room for the path; Windows caps a component at 255. */
const MAX_LEN = 120;

export interface RenamePlan {
  gameId: string;
  currentFolder: string;
  proposedFolder: string;
  /** Refused renames still appear in the plan so the UI can explain why. */
  reason?: string;
}

/** Makes a title safe to use as a folder name. */
export function sanitizeFolderName(title: string): string {
  let name = title
    .replace(ILLEGAL, " ")
    .replace(/\s+/g, " ")
    .trim()
    // Windows silently strips a trailing dot, which would leave a different name.
    .replace(/[. ]+$/, "");

  if (name.length > MAX_LEN) {
    name = name.slice(0, MAX_LEN);
    // Drop a trailing partial word / unclosed group so the result reads cleanly.
    name = name.replace(/[(\[][^)\]]*$/, "").replace(/[\s\-_.]+$/, "").trim();
    // Still unbalanced (a "(" that lost its ")"): keep only up to the last "(".
    if ((name.match(/\(/g) || []).length !== (name.match(/\)/g) || []).length) {
      name = name.slice(0, name.lastIndexOf("(")).trim();
    }
    if ((name.match(/\[/g) || []).length !== (name.match(/\]/g) || []).length) {
      name = name.slice(0, name.lastIndexOf("[")).trim();
    }
    if (!name) name = title.slice(0, MAX_LEN).trim();
    name = name.replace(/[. ]+$/, "");
  }

  if (!name) return "";
  if (RESERVED.test(name)) name = `${name}_game`;
  return name;
}

/** True when a folder name carries scene junk worth removing. */
function looksMachineNamed(folder: string): boolean {
  return (
    /[._]/.test(folder) || // AnotherChance-v1.33.2-pc, Beat.Banger.v3.3.4.2
    /\[[^\]]*\]/.test(folder) || // [Shiravune], [Kimochi]
    /\bv?\d+(\.\d+)+/i.test(folder) || // v1.0, 0.18.0
    /-pc$|-en$|-win|\(finished\)/i.test(folder) || // download tags
    /^\d+$/.test(folder) || // 4908210
    /^\s|\s$/.test(folder)
  );
}

/**
 * Decides whether a game's folder should be renamed to its official title.
 * `taken` holds lowercased folder names already present in the category,
 * so two games matching the same VN cannot collide.
 */
export function planRename(
  gameId: string,
  currentFolder: string,
  officialTitle: string,
  taken: Set<string>,
): RenamePlan | null {
  const proposed = sanitizeFolderName(officialTitle);
  if (!proposed) {
    return { gameId, currentFolder, proposedFolder: "", reason: "Title is empty after cleaning" };
  }
  if (proposed === currentFolder) return null; // nothing to do
  if (taken.has(proposed.toLowerCase())) {
    return { gameId, currentFolder, proposedFolder: proposed, reason: "Another folder already has this name" };
  }

  // Only fix names that are actually machine-made. A readable English title
  // must not be replaced by a romanized one just because VNDB lists that first.
  if (!looksMachineNamed(currentFolder)) {
    return {
      gameId,
      currentFolder,
      proposedFolder: proposed,
      reason: "Folder name already reads fine — rename by hand if you want it",
    };
  }

  return { gameId, currentFolder, proposedFolder: proposed };
}
