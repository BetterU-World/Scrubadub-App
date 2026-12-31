/** No runtime flag or caller-controlled override can admit the unfinished lifecycle. */
export function assertRecurringReleaseClosed(value: {
  billingIntention?: unknown; financialContract?: unknown; recurringQuote?: unknown;
}) {
  if (value.billingIntention || value.financialContract || value.recurringQuote) {
    throw Error("Recurring service issuance and activation are unavailable pending integrated approval");
  }
}
