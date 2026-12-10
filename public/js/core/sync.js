// Library sync rules, kept free of the DOM so they can be tested.

/** The change stamp the server's library list uses for a recipe: updated_at, else created_at (worker recipeSummary). */
export function recipeStamp(r) {
  return (r && (r.updated_at || r.created_at)) || null;
}

/** Library rows whose full recipe is missing from the cache or older than the list says, at most `limit` of them. */
export function staleRecipes(list, cached, limit = 60) {
  return (list || []).filter((row) => {
    const have = cached[row.id];
    return !have || recipeStamp(have) !== recipeStamp(row);
  }).slice(0, limit);
}

/** How long a library sync or a status refresh stays fresh before a new screen asks the server again. */
export const SYNC_FRESH_MS = 60_000;

/** True when the last run at `lastAt` (ms) is older than `freshMs`, or there was none. */
export function isStale(lastAt, now = Date.now(), freshMs = SYNC_FRESH_MS) {
  return !lastAt || now - lastAt >= freshMs;
}

/** The status line's words for a failed /api/me call: a calm line for each real problem. */
export function statusForError(e) {
  if (!e || e.status === undefined) return "Offline: your saved recipes still work.";
  if (e.status === 401) return "This device was unpaired. Ask for a new pairing link.";
  if (e.status === 503) {
    // The Worker's own 503 explains itself; a bare 503 from the edge only says "Server answered 503".
    return e.message && !/^Server answered/.test(e.message) ? e.message : "Saving is paused on the server for now. Reading and cooking still work.";
  }
  return "The server is not answering right now. Your saved recipes still work.";
}
