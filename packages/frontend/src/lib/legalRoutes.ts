/** Only public legal routes; never a recovery, financial or operational gate. */
export function isLegalRoute(path: string) { return path === "/terms" || path === "/privacy" || path.startsWith("/legal/"); }
/** Review candidates are available only to an explicitly opted-in local development server, never a production build. */
export function candidatePreviewAllowed(dev: boolean, flag: unknown) { return dev && flag === "true"; }
