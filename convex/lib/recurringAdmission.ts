/** Source-controlled consolidated release decision. Change only in the approved release candidate.
 * No environment flag, company setting, public argument or internal fixture endpoint overrides it.
 * Founder-approved supported recurring workflows; no deployment identity exception or test clock.
 */
export function recurringReleaseApproved(): boolean { return true; }
export function assertRecurringAdmission() {
  if (!recurringReleaseApproved()) throw Error("Recurring invoice admission is closed pending integrated approval");
}
export function assertRecurringReleaseClosed(value: {
  billingIntention?: unknown; financialContract?: unknown; recurringQuote?: unknown;
}) {
  if (value.billingIntention || value.financialContract || value.recurringQuote) {
    assertRecurringAdmission();
  }
}
