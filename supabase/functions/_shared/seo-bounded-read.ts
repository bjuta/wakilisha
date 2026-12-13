// Shared by the SEO collector and its existing contract test. No I/O except
// the injected page loader; an exact count is a completeness check, not a
// substitute for the independently governed source epoch.
const PAGE_SIZE = 500;
const MAX_ROWS = 20_000;

type SeoRow = Record<string, any>;
type Page = { data: unknown; error?: { message?: string } | null; count?: number | null };

export async function fetchAllPages(
  label: string,
  loadPage: (from: number, to: number) => PromiseLike<Page>,
  key = "id",
): Promise<{ data: SeoRow[] }> {
  const rows: SeoRow[] = [];
  const seen = new Set<string>();
  let expected: number | undefined;
  for (let from = 0; from <= MAX_ROWS; from += PAGE_SIZE) {
    const { data, error, count } = await loadPage(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(`${label} pagination failed: ${error.message || "source error"}`);
    if (typeof count !== "number" || !Number.isSafeInteger(count) || count < 0 || count > MAX_ROWS ||
        (expected !== undefined && count !== expected)) {
      throw new Error(`${label} pagination count missing, changed or over budget`);
    }
    expected = count;
    if (!Array.isArray(data) || data.length !== Math.min(PAGE_SIZE, expected - from)) {
      throw new Error(`${label} pagination incomplete`);
    }
    for (const row of data) {
      const id = row?.[key];
      if (typeof id !== "string" || !id.trim() || seen.has(id)) {
        throw new Error(`${label} pagination duplicate or missing identity`);
      }
      seen.add(id);
      rows.push(row);
    }
    if (rows.length === expected) return { data: rows };
  }
  throw new Error(`${label} pagination exceeded budget`);
}

export function requireExactSeoIds(label: string, ids: string[], data: unknown): SeoRow[] {
  const expected = new Set(ids);
  if (!Array.isArray(data) || data.length !== expected.size) {
    throw new Error(`SEO metadata lookup failed closed for ${label}: incomplete identity set`);
  }
  for (const row of data) {
    if (typeof row?.id !== "string" || !expected.delete(row.id)) {
      throw new Error(`SEO metadata lookup failed closed for ${label}: unexpected or duplicate identity`);
    }
  }
  if (expected.size) throw new Error(`SEO metadata lookup failed closed for ${label}: missing identity`);
  return data;
}
