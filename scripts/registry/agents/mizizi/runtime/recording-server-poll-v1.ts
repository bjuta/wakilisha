// The durable requests and job budgets remain in Supabase. This process only
// discovers authorized requests and runs one at a time on the server.
export const RECORDING_REQUEST_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const RETRY_DELAY_MS = 10 * 60_000;

export async function pollRecordingRequests(input: {
  list: (excluded: string[]) => Promise<unknown>;
  run: (id: string) => Promise<void>;
  retryAfter: Map<string, number>;
  now?: () => number;
  onHeld?: (id: string, code: string) => void;
}): Promise<"idle" | "completed" | "held"> {
  const now = input.now ?? Date.now;
  for (const [id, until] of input.retryAfter) {
    if (until <= now()) input.retryAfter.delete(id);
  }
  const ids = await input.list([...input.retryAfter.keys()].slice(0, 100));
  if (!Array.isArray(ids) || ids.length > 100 ||
      ids.some(id => typeof id !== "string" || !RECORDING_REQUEST_ID.test(id)) ||
      new Set(ids).size !== ids.length) throw new Error("MIZIZI_SERVER_INVALID_REQUEST_LIST");
  const id = ids.find(x => !input.retryAfter.has(x));
  if (!id) return "idle";
  try {
    await input.run(id);
    input.retryAfter.delete(id);
    return "completed";
  } catch (error) {
    // An unconfirmed privilege restoration needs an operator, never a retry.
    if (error instanceof Error && error.message === "MIZIZI_JIT_RESTORE_UNCONFIRMED") throw error;
    // The existing DB receipt and job budgets remain authoritative on retry.
    input.retryAfter.set(id, now() + RETRY_DELAY_MS);
    const code = error instanceof Error && /^MIZIZI_[A-Z0-9_]+$/.test(error.message)
      ? error.message : "MIZIZI_SERVER_REQUEST_UNCONFIRMED";
    input.onHeld?.(id, code);
    return "held";
  }
}
