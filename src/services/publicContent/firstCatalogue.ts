import { supabase } from "@/lib/supabase";

// A single short-lived in-flight anonymous prefetch, never persisted or shared
// with a signed-in identity. Signed-in reads use the existing caller client.
type Warm = { at: number; request: Promise<unknown | undefined> };
let warmed: Warm | undefined;
export async function currentCatalogueScope() {
  const { data, error } = await supabase.auth.getSession();
  if (error) throw error;
  return data.session?.access_token ?? null;
}
async function requestFirst(token: string | null): Promise<unknown> {
  const { data, error } = await supabase.rpc("wk_public_release_catalogue_first_v1");
  if (error) throw error;
  if (await currentCatalogueScope() !== token) throw new Error("Catalogue identity changed during request.");
  return data;
}
export function warmFirstCatalogue() {
  if (warmed && Date.now() - warmed.at < 15000) return;
  const request = (async () => {
    const token = await currentCatalogueScope();
    return token === null ? requestFirst(null) : undefined;
  })();
  // A prefetch error is delivered to the consumer, not an unhandled rejection.
  void request.catch(() => {});
  warmed = { at: Date.now(), request };
}
export async function takeFirstCatalogue(): Promise<unknown> {
  const token = await currentCatalogueScope();
  const entry = warmed;
  warmed = undefined;
  if (token === null && entry && Date.now() - entry.at < 15000) {
    const result = await entry.request;
    if (await currentCatalogueScope() !== null) throw new Error("Catalogue identity changed during prefetch.");
    if (result !== undefined) return result;
  }
  return requestFirst(token);
}
