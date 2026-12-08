export type TermsRelease = {
  version: "2.0";
  documentSha256: string;
  effectiveAt: string;
  effectiveDate: string;
};

// Deliberately inactive. Set only from the accepted enactment record, and
// bind the same version, digest, operator and effective instant in SQL.
export const TERMS_V2_RELEASE: TermsRelease | null = null;
