export type TermsRelease = {
  version: "2.0";
  documentSha256: string;
  effectiveAt: string;
  effectiveDate: string;
};

// Planned coordinated cutover. Production activation requires the exact effective SQL row.
// Do not deploy early or publish this row after the planned instant.
export const TERMS_V2_RELEASE: TermsRelease | null = {"version":"2.0","documentSha256":"958de8c13284e4416dcb35ac77fbad7d232c1b47e2619f25292f565bdd9430e9","effectiveAt":"2026-12-09T20:15:00.000Z","effectiveDate":"2026-12-09"};

// Always leave the legal, recovery and account-management surfaces available.
// This is an application interaction boundary, not a database authorization grant.
export function termsAccessRemainsAvailable(pathname: string) {
  return ["/terms", "/privacy", "/contact", "/auth", "/auth/reset-password",
    "/settings", "/admin/login"].includes(pathname.replace(/\/$/, "") || "/");
}
