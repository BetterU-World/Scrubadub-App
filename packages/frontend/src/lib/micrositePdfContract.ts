// Shared by the Convex inspection lifecycle and the Vercel Node.js worker.
export const PDF_POLICY = "static-pdf-v1";
export const PDF_POLICY_V2 = "business-pdf-v2";
export const PDF_POLICY_V3 = "business-pdf-v3-c2pa";
export type PdfPolicy = typeof PDF_POLICY | typeof PDF_POLICY_V2 | typeof PDF_POLICY_V3;
export const PDF_INSPECTOR = "qpdf-12.4.2";
export const PDF_INSPECTOR_V3 = "qpdf-12.4.2+cbor2-6.3.0+asn1crypto-1.5.1+c2pa-1";
export const pdfInspector = (policy: PdfPolicy) => policy === PDF_POLICY_V3 ? PDF_INSPECTOR_V3 : PDF_INSPECTOR;
export function supportedPdfIdentity(policy: unknown, inspector: unknown): policy is PdfPolicy {
  return ((policy === PDF_POLICY || policy === PDF_POLICY_V2) && inspector === PDF_INSPECTOR) ||
    (policy === PDF_POLICY_V3 && inspector === PDF_INSPECTOR_V3);
}
export const LEGACY_PUBLIC_PDF_BYTES = 10 * 1024 * 1024;
export const PDF_LIMITS = {
  bytes: 15 * 1024 * 1024, entries: 10, title: 100, description: 320,
  companyHourly: 10, daily: 250, concurrent: 3, attempts: 2,
  leaseMs: 120_000, downloadBytesHourly: 128 * 1024 * 1024,
} as const;
