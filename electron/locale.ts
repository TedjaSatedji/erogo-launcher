import { spawn } from "node:child_process";
import { accessSync, constants, promises as fs } from "node:fs";
import path from "node:path";

/** Common install locations, checked in order. */
const CANDIDATES = [
  "C:\\Program Files\\Locale Emulator\\LEProc.exe",
  "C:\\Program Files (x86)\\Locale Emulator\\LEProc.exe",
  path.join(process.env.LOCALAPPDATA ?? "", "Locale Emulator", "LEProc.exe"),
  path.join(process.env.APPDATA ?? "", "Locale Emulator", "LEProc.exe"),
];

function exists(p: string): boolean {
  try {
    accessSync(p, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * Locates LEProc.exe. A configured path wins; otherwise the usual install dirs.
 * Returns null when Locale Emulator is not installed, so callers can warn
 * instead of silently launching without the JP locale.
 */
export function findLocaleEmulator(configured?: string): string | null {
  if (configured && exists(configured)) return configured;
  for (const c of CANDIDATES) if (c && exists(c)) return c;
  return null;
}

/**
 * Searches a few likely spots for a portable (non-installed) copy, e.g. a
 * Downloads folder. Bounded on purpose: no full-drive walk.
 */
export async function findPortableLocaleEmulator(searchRoots: string[]): Promise<string | null> {
  const subdirs = ["Downloads", "Desktop", "Documents", "Softwares", "Tools"];
  for (const root of searchRoots) {
    for (const sub of subdirs) {
      const dir = path.join(root, sub);
      try {
        const entries = await fs.readdir(dir, { withFileTypes: true });
        for (const e of entries) {
          if (!e.isDirectory() || !/locale\.?emulator/i.test(e.name)) continue;
          const direct = path.join(dir, e.name, "LEProc.exe");
          if (exists(direct)) return direct;
          // Google Chrome names it "Locale.Emulator.2.5.0.1 (1)" - one level deeper too.
          for (const inner of await fs.readdir(path.join(dir, e.name), { withFileTypes: true })) {
            if (!inner.isDirectory()) continue;
            const nested = path.join(dir, e.name, inner.name, "LEProc.exe");
            if (exists(nested)) return nested;
          }
        }
      } catch {
        /* no such folder */
      }
    }
  }
  return null;
}

/**
 * Profile GUIDs are generated per install, so a hardcoded one fails silently
 * on any other machine. Read the Japanese profile from LEConfig.xml instead.
 */
export async function findJapaneseProfile(
  leProc: string,
): Promise<{ guid: string; name: string } | null> {
  const profiles = await readProfiles(leProc);
  if (profiles.length === 0) return null;
  return (
    profiles.find((p) => /japanese/i.test(p.name) && !/admin/i.test(p.name)) ??
    profiles.find((p) => /japanese/i.test(p.name)) ??
    profiles[0] ??
    null
  );
}

export interface LocaleLaunchResult {
  ok: boolean;
  error?: string;
}

/**
 * Launches `exe` under Locale Emulator. The profile must exist in LEConfig.xml,
 * and its guid is generated per install, so it is read at call time.
 */
export function launchWithLocale(leProc: string, exe: string, workdir: string, guid: string): LocaleLaunchResult {
  try {
    const child = spawn(leProc, ["-runas", guid, exe], {
      cwd: workdir,
      detached: true,
      stdio: "ignore",
    });
    child.unref();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: (err as Error).message };
  }
}

/** Reads the profile names so the UI can show what will actually run. */
export async function readProfiles(leProc: string): Promise<{ name: string; guid: string }[]> {
  try {
    const xml = await fs.readFile(path.join(path.dirname(leProc), "LEConfig.xml"), "utf8");
    const out: { name: string; guid: string }[] = [];
    const re = /<Profile\s+Name="([^"]+)"\s+Guid="([^"]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(xml))) out.push({ name: m[1]!, guid: m[2]! });
    return out;
  } catch {
    return [];
  }
}
