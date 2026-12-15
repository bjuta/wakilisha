import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { artistVerificationKey, artistSlugVerificationKey, readVerifiedArtistIds, readVerifiedArtistSlugs, ARTIST_VERIFICATION_MAX_AGE_MS } from "@/services/artists/verificationBatch";

const EMPTY: ReadonlySet<string> = new Set();

// One bounded collection read per mounted identity surface; never per card.
// Do not persist status. Fail closed on stale data, errors and navigation.
export function useArtistVerification(ids: readonly (string | null | undefined)[]): ReadonlySet<string> {
  return useVerificationSnapshot(artistVerificationKey(ids), "uuid");
}

export function useArtistSlugVerification(slugs: readonly (string | null | undefined)[]): ReadonlySet<string> {
  const key = artistSlugVerificationKey(slugs);
  return useVerificationSnapshot(key === "[]" ? "" : key, "slug");
}

function useVerificationSnapshot(key: string, kind: "uuid" | "slug"): ReadonlySet<string> {
  const [snapshot, setSnapshot] = useState<{ key: string; expiresAt: number; ids: ReadonlySet<string> } | null>(null);
  useEffect(() => {
    setSnapshot(null);
    if (!key) return;
    let stopped = false;
    let active: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastStarted = 0;
    const clear = () => {
      clearTimeout(timer);
      active?.abort();
      active = null;
    };
    const refresh = async () => {
      if (stopped || document.visibilityState === "hidden" || active) return;
      clearTimeout(timer);
      const controller = new AbortController();
      active = controller;
      const started = Date.now();
      lastStarted = started;
      const expiresAt = started + ARTIST_VERIFICATION_MAX_AGE_MS;
      setSnapshot(null);
      const deadline = setTimeout(() => controller.abort(), 10_000);
      try {
        const read = kind === "uuid" ? readVerifiedArtistIds : readVerifiedArtistSlugs;
        const verified = await read(key, async (batch, signal) => {
          const { data, error } = kind === "uuid"
            ? await supabase.rpc("community_get_artist_verification_batch", { p_artist_ids: batch }).abortSignal(signal)
            : await supabase.rpc("community_get_artist_verification_slug_batch", { p_artist_slugs: batch }).abortSignal(signal);
          if (error) throw error;
          return data;
        }, controller.signal);
        if (!stopped && active === controller && !controller.signal.aborted && Date.now() < expiresAt) {
          setSnapshot({ key, expiresAt, ids: verified });
        }
      } catch {
        // Verification is optional presentation; never degrade the base identity list.
        if (!stopped && active === controller) setSnapshot(null);
      } finally {
        clearTimeout(deadline);
        if (!stopped && active === controller) {
          active = null;
          timer = setTimeout(() => { void refresh(); }, Math.max(0, expiresAt - Date.now()));
        }
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") { clear(); setSnapshot(null); }
      else void refresh();
    };
    const onFocus = () => {
      if (Date.now() - lastStarted >= 10_000) void refresh();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("focus", onFocus);
    void refresh();
    return () => {
      stopped = true;
      clear();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("focus", onFocus);
    };
  }, [key, kind]);
  return snapshot?.key === key && Date.now() < snapshot.expiresAt ? snapshot.ids : EMPTY;
}
