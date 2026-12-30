/** Resolve delivery blockers only after the review dialog has released its focus trap. */
export function focusProposalField(code: string): boolean {
  const field = ({ customer: "customer", location: "propertyAddress", email: "preliminaryEmail", title: "title",
    scope: "scopeOfWork", serviceType: "serviceType", price: "oneTimePrice" } as Record<string, string>)[code];
  if (!field) return false;
  const target = document.querySelector<HTMLElement>(`[data-proposal-field="${field}"]`);
  if (!target || target.matches(":disabled")) return false;
  const details = target.closest("details"); if (details) details.open = true;
  target.scrollIntoView?.({ behavior: "smooth", block: "center" });
  target.focus({ preventScroll: true });
  return document.activeElement === target;
}
