// Shared by the Convex inspection lifecycle and the Vercel Node.js worker.
export const PDF_POLICY = "static-pdf-v1";
export const PDF_POLICY_V2 = "business-pdf-v2";
export type PdfPolicy = typeof PDF_POLICY | typeof PDF_POLICY_V2;
export const PDF_INSPECTOR = "qpdf-12.4.2";
export function supportedPdfIdentity(policy: unknown, inspector: unknown): policy is PdfPolicy {
  return (policy === PDF_POLICY || policy === PDF_POLICY_V2) && inspector === PDF_INSPECTOR;
}
export const LEGACY_PUBLIC_PDF_BYTES = 10 * 1024 * 1024;
export const PDF_LIMITS = {
  bytes: 15 * 1024 * 1024, entries: 10, title: 100, description: 320,
  companyHourly: 10, daily: 250, concurrent: 3, attempts: 2,
  leaseMs: 120_000, downloadBytesHourly: 128 * 1024 * 1024,
} as const;
