import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { WkButton } from "@/components/design-system/primitives/Button";
import { useAuthUser } from "@/hooks/useAuthUser";
import { supabase } from "@/lib/supabase";
import { getTermsAcceptance, recordTermsAcceptance } from "@/services/legal/termsAcceptance";
import type { TermsRelease } from "@/services/legal/termsRelease";

type Status = "checking" | "required" | "accepted" | "error";
type Check = { userId: string; status: Status };

// Always leave the legal, recovery and account-management surfaces available.
// This is an application interaction boundary, not a database authorization grant.
export function termsAccessRemainsAvailable(pathname: string) {
  return ["/terms", "/privacy", "/contact", "/auth", "/auth/reset-password",
    "/settings", "/admin/login"].includes(pathname.replace(/\/$/, "") || "/");
}

export function TermsAcceptanceBoundary({ release, children }: { release: TermsRelease; children: ReactNode }) {
  const user = useAuthUser();
  const location = useLocation();
  const [check, setCheck] = useState<Check>({ userId: "", status: "checking" });
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(false);
  const generation = useRef(0);
  const inFlight = useRef(false);

  useEffect(() => {
    const request = ++generation.current;
    const userId = user.id;
    inFlight.current = false;
    setBusy(false);
    setActionError(false);
    setCheck({ userId, status: "checking" });
    if (userId) {
      void getTermsAcceptance(userId, release).then(receipt => {
        if (generation.current === request) setCheck({ userId, status: receipt ? "accepted" : "required" });
      }).catch(() => {
        if (generation.current === request) setCheck({ userId, status: "error" });
      });
    }
    return () => { generation.current += 1; };
  }, [user.id, release, retry]);

  // No guest receipt read, no inferred consent at sign-in or on reload.
  // Existing authentication guards still own protected data access.
  if (termsAccessRemainsAvailable(location.pathname)) return <>{children}</>;
  // A session that is still restoring is not an anonymous visitor. Avoid
  // mounting the application before we know whether a receipt is required.
  if (user.loading) return <div role="status" aria-live="polite" className="flex min-h-[40vh] items-center justify-center px-6 text-sm text-foreground-600">Loading page.</div>;
  if (!user.id) return <>{children}</>;
  const status = check.userId === user.id ? check.status : "checking";
  if (status === "accepted") return <>{children}</>;

  async function accept() {
    if (inFlight.current || status !== "required") return;
    inFlight.current = true;
    setBusy(true);
    setActionError(false);
    const request = generation.current;
    const userId = user.id;
    try {
      await recordTermsAcceptance(userId, release);
      if (generation.current === request) setCheck({ userId, status: "accepted" });
    } catch {
      if (generation.current === request) setActionError(true);
    } finally {
      if (generation.current === request) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  async function signOut() {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setActionError(false);
    const request = generation.current;
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch {
      if (generation.current === request) setActionError(true);
    } finally {
      if (generation.current === request) {
        inFlight.current = false;
        setBusy(false);
      }
    }
  }

  return <main className="min-h-[70vh] bg-[var(--wk-bg)] text-[var(--wk-text)] px-5 py-16">
    <section className="mx-auto max-w-[560px] space-y-5" aria-labelledby="terms-acceptance-heading">
      <h1 id="terms-acceptance-heading" className="text-[32px] font-black tracking-[-0.04em]">Our Terms and Conditions</h1>
      <p className="text-[15px] leading-relaxed text-[var(--wk-text-muted)]">
        Version {release.version} is effective from {release.effectiveDate}. It explains how you may use WAKILISHA, your contributions, data access and reuse, and your rights.
      </p>
      <p className="text-[15px] leading-relaxed">
        Read the <Link className="underline underline-offset-2" to="/terms">Terms and Conditions</Link> and our <Link className="underline underline-offset-2" to="/privacy">Privacy Policy</Link> before deciding.
      </p>
      {status === "checking" && <p role="status">Checking your Terms acceptance.</p>}
      {status === "error" && <p role="alert">We could not verify the current Terms. Please try again.</p>}
      {actionError && <p role="alert">We could not complete your request. Please try again.</p>}
      {status === "required" && <p>By selecting Accept Terms and continue, you agree to this version of the Terms.</p>}
      <div className="flex flex-wrap gap-3">
        {status === "required" && <WkButton disabled={busy} onClick={() => void accept()}>Accept Terms and continue</WkButton>}
        {status === "error" && <WkButton disabled={busy} onClick={() => setRetry(value => value + 1)}>Try again</WkButton>}
        <WkButton variant="ghost" disabled={busy} onClick={() => void signOut()}>Sign out</WkButton>
      </div>
      <p className="text-[14px] text-[var(--wk-text-muted)]">
        You can also access <Link className="underline underline-offset-2" to="/settings">account settings</Link> or <Link className="underline underline-offset-2" to="/contact">contact us</Link>.
      </p>
    </section>
  </main>;
}
