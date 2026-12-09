export type TermsRelease = {
  version: "2.0";
  documentSha256: string;
  effectiveAt: string;
  effectiveDate: string;
};

// Deliberately inactive. Set only from the accepted enactment record, and
// bind the same version, digest, operator and effective instant in SQL.
export const TERMS_V2_RELEASE: TermsRelease | null = null;

// Always leave the legal, recovery and account-management surfaces available.
// This is an application interaction boundary, not a database authorization grant.
export function termsAccessRemainsAvailable(pathname: string) {
  return ["/terms", "/privacy", "/contact", "/auth", "/auth/reset-password",
    "/settings", "/admin/login"].includes(pathname.replace(/\/$/, "") || "/");
}
