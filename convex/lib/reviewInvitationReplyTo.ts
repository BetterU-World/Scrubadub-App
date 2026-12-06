import type { QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
/** Existing owner-controlled company business contact, never a personal-owner or SCRUB fallback. */
export async function invitationBusinessReplyTo(
  ctx: Pick<QueryCtx, "db">,
  companyId: Id<"companies">,
) {
  const company = await ctx.db.get(companyId),
    raw = company?.contactEmail;
  if (typeof raw !== "string" || /[\x00-\x1f\x7f<>"(),;:\[\]\\]/.test(raw))
    return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? email
    : null;
}
