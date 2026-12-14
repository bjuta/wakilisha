import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { WkButton } from "@/components/design-system/primitives/Button";
import { Modal } from "@/components/design-system/primitives/Modal";
import { useAuthUser } from "@/hooks/useAuthUser";
import { supabase } from "@/lib/supabase";
import { getTermsAcceptance, recordTermsAcceptance } from "@/services/legal/termsAcceptance";
import { termsAccessRemainsAvailable, type TermsRelease } from "@/services/legal/termsRelease";
export { termsAccessRemainsAvailable } from "@/services/legal/termsRelease";

type Status = "checking" | "required" | "accepted" | "error";
type Check = { key: string; status: Status };

export function TermsAcceptanceBoundary({ release, children }: { release: TermsRelease; children: ReactNode }) {
  const user = useAuthUser();
  const location = useLocation();
  const navigate = useNavigate();
  const key = JSON.stringify([user.id, release.version, release.documentSha256, release.effectiveAt]);
  const [check, setCheck] = useState<Check>({ key: "", status: "checking" });
  const [deferred, setDeferred] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(false);
  const generation = useRef(0);
  const inFlight = useRef(false);

  useEffect(() => { setDeferred(null); }, [key]);
  useEffect(() => {
    const request = ++generation.current;
    const userId = user.id;
    inFlight.current = false;
    setBusy(false);
    setActionError(false);
    setCheck({ key, status: "checking" });
    if (userId && !user.loading) {
      void getTermsAcceptance(userId, release).then(receipt => {
        if (generation.current === request) setCheck({ key, status: receipt ? "accepted" : "required" });
      }).catch(() => {
        if (generation.current === request) setCheck({ key, status: "error" });
      });
    }
    return () => { generation.current += 1; };
  }, [key, user.id, user.loading, release, retry]);

  // Existing legal/recovery/account access exceptions remain authoritative.
  // The consent interaction is not a substitute for API authorization.
  if (termsAccessRemainsAvailable(location.pathname)) return <>{children}</>;
  if (!user.loading && !user.id) return <>{children}</>;
  const status = !user.loading && check.key === key ? check.status : "checking";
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
      if (generation.current === request) setCheck({ key, status: "accepted" });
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

  function dismiss() {
    if (inFlight.current) return;
    setDeferred(key);
    setActionError(false);
    // Do not mount restricted account routes, write consent, or sign out on X/Escape.
    navigate("/terms");
  }

  const open = status === "required" && deferred !== key;
  return <>
    <section aria-label="Account access" className="mx-auto max-w-xl space-y-4 px-5 py-8 text-sm text-wk-text">
      {status === "checking" ? <p role="status" aria-live="polite">Loading page.</p> : status === "error" ? <>
        <p role="alert">We could not verify your Terms acceptance. Please try again.</p>
        <WkButton variant="soft" disabled={busy} onClick={() => setRetry(value => value + 1)}>Try again</WkButton>
      </> : <>
        <p>Review the current Terms to continue with your account.</p>
        <WkButton disabled={open || busy} onClick={() => { setDeferred(null); setActionError(false); }}>Review Terms</WkButton>
      </>}
      {status !== "checking" && <>
        {!open && actionError && <p role="alert">We could not complete your request. Please try again.</p>}
        <p className="text-wk-text-muted">You can sign out to continue as a guest, or visit your <Link className="underline underline-offset-2" to="/settings">account settings</Link>.</p>
        <WkButton variant="ghost" disabled={open || busy} onClick={() => void signOut()}>Sign out</WkButton>
      </>}
    </section>
    <Modal open={open} onClose={dismiss} title="Our Terms and Conditions" maxWidth="md"
      dismissable={!busy} showClose={!busy}
      footer={<div className="flex flex-wrap items-center justify-end gap-2">
        <WkButton variant="ghost" disabled={busy} onClick={dismiss}>Not now</WkButton>
        <WkButton variant="ghost" disabled={busy} onClick={() => void signOut()}>Sign out</WkButton>
        <WkButton disabled={busy} onClick={() => void accept()}>{busy ? "Please wait…" : "Accept Terms and continue"}</WkButton>
      </div>}>
      <div className="space-y-4 text-sm leading-relaxed text-wk-text">
        <p className="font-semibold">Version {release.version} · Effective {release.effectiveDate}</p>
        <p className="text-wk-text-muted">The Terms explain how you may use WAKILISHA, your contributions, data access and reuse, and your rights.</p>
        <p>Read the <Link className="underline underline-offset-2" to="/terms">Terms and Conditions</Link> and our <Link className="underline underline-offset-2" to="/privacy">Privacy Policy</Link> before deciding.</p>
        <p>Accepting records your agreement to this version. You can close this notice without accepting, or sign out to continue as a guest.</p>
        {actionError && <p role="alert">We could not complete your request. Please try again.</p>}
        <p className="text-wk-text-muted">You can also access <Link className="underline underline-offset-2" to="/settings">account settings</Link> or <Link className="underline underline-offset-2" to="/contact">contact us</Link>.</p>
      </div>
    </Modal>
  </>;
}
