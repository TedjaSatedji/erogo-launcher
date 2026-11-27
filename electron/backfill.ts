/** One game as far as the backfill cares: matched to VNDB, details not fetched yet. */
interface StoredGame {
  id: string;
  vndbId?: string | null;
  vndb?: { developer: string | null; rating: number | null } | null;
}

/**
 * Fills developer/score/tags for games that matched VNDB but never had their
 * detail pass. Only these feed the developer/tag filters and the score sort,
 * so this is what makes that data actually usable.
 */
export async function backfillDetails<T extends StoredGame>(
  games: T[],
  lookupById: (vndbId: string) => Promise<{ developer: string | null; rating: number | null } | null>,
  apply: (game: T, match: { developer: string | null; rating: number | null }) => void,
  onProgress: (done: number, total: number) => void,
  shouldStop: () => boolean,
  delayMs = 320,
): Promise<number> {
  // Any detail block counts as fetched: a game can genuinely have no developer.
  const pending = games.filter((g) => g.vndbId && !g.vndb);
  let done = 0;
  onProgress(0, pending.length);

  for (const game of pending) {
    if (shouldStop()) break;
    let match: Awaited<ReturnType<typeof lookupById>> = null;
    try {
      match = await lookupById(game.vndbId!);
    } catch {
      /* a transient error must not abort the whole pass */
    }
    if (match) apply(game, match);
    done++;
    onProgress(done, pending.length);
    // VNDB allows 200 req/min; same gap as the metadata pass keeps us well inside.
    await new Promise((r) => setTimeout(r, delayMs));
  }
  return done;
}
