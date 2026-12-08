import { supabase } from "@/lib/supabase";
import document from "@/pages/terms/documents/terms-v2.0.json";
import documentBytes from "@/pages/terms/documents/terms-v2.0.json?raw";

export type TermsRelease = {
  version: "2.0";
  documentSha256: string;
  effectiveAt: string;
  effectiveDate: string;
};

// Deliberately inactive. Set only from the accepted enactment record, and
// bind the same version, digest, operator and effective instant in SQL.
export const TERMS_V2_RELEASE: TermsRelease | null = null;

export type TermsReceipt = {
  user_id: string;
  version: string;
  document_sha256: string;
  accepted_at: string;
};

async function verifyRelease(release: TermsRelease): Promise<void> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(documentBytes));
  const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  if (release.version !== document.version || release.documentSha256 !== hex) {
    throw new Error("Terms document does not match the approved release.");
  }
  const { data, error } = await supabase.from("wk_legal_terms_versions")
    .select("version,document_sha256,operator_name,effective_at")
    .order("effective_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw error;
  if (!data || data.version !== release.version ||
      data.document_sha256 !== release.documentSha256 ||
      data.operator_name !== document.operator ||
      !Number.isFinite(Date.parse(release.effectiveAt)) ||
      Date.parse(data.effective_at) !== Date.parse(release.effectiveAt)) {
    throw new Error("Terms release is not available.");
  }
}

function exactReceipt(row: unknown, userId: string, release: TermsRelease): TermsReceipt {
  const value = row as TermsReceipt | null;
  if (!value || value.user_id !== userId || value.version !== release.version ||
      value.document_sha256 !== release.documentSha256 ||
      !Number.isFinite(Date.parse(value.accepted_at)) ||
      Date.parse(value.accepted_at) < Date.parse(release.effectiveAt)) {
    throw new Error("Terms acceptance receipt does not match.");
  }
  return value;
}

async function readReceipt(userId: string, release: TermsRelease): Promise<TermsReceipt | null> {
  const { data, error } = await supabase.from("wk_legal_terms_acceptances")
    .select("user_id,version,document_sha256,accepted_at")
    .eq("user_id", userId).eq("version", release.version).maybeSingle();
  if (error) throw error;
  return data === null ? null : exactReceipt(data, userId, release);
}

export async function getTermsAcceptance(userId: string, release: TermsRelease) {
  await verifyRelease(release);
  return readReceipt(userId, release);
}

export async function recordTermsAcceptance(userId: string, release: TermsRelease) {
  await verifyRelease(release);
  const existing = await readReceipt(userId, release);
  if (existing) return existing;
  // Explicit click only; never call from a session event or a page load.
  // Bind the displayed account to the insert. RLS checks the actual JWT
  // subject even if the session changes while the request is in flight.
  const { data, error } = await supabase.from("wk_legal_terms_acceptances")
    .insert({ user_id: userId, version: release.version, document_sha256: release.documentSha256 })
    .select("user_id,version,document_sha256,accepted_at").single();
  if (error) {
    if (error.code === "23505") {
      const concurrent = await readReceipt(userId, release);
      if (concurrent) return concurrent;
    }
    throw error;
  }
  return exactReceipt(data, userId, release);
}
