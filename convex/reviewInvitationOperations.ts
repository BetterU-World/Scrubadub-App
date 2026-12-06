import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import {
  currentInvitationOperation,
  OPERATION_KEY,
} from "./lib/reviewInvitationOperations";
/** Admin/internal only. Each explicit transition appends a durable, fresh fence; never rewrites queues. */
export const establish = internalMutation({
  args: {
    mode: v.union(
      v.literal("pilot"),
      v.literal("general"),
      v.literal("disabled"),
    ),
    pilotCompanyId: v.optional(v.id("companies")),
    pilotEmail: v.optional(v.string()),
    confirmed: v.literal(true),
    generalAvailabilityConfirmation: v.optional(
      v.literal("AUTHORIZE_GENERAL_REVIEW_INVITATIONS"),
    ),
  },
  returns: v.object({ epoch: v.string(), cutoff: v.number() }),
  handler: async (ctx, args) => {
    if (
      args.mode === "pilot" &&
      (!args.pilotCompanyId ||
        !args.pilotEmail ||
        /[\x00-\x1f\x7f]/.test(args.pilotEmail) ||
        args.pilotEmail !== args.pilotEmail.trim().toLowerCase() ||
        !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(args.pilotEmail) ||
        args.pilotEmail.length > 254)
    )
      throw Error("Explicit normalized pilot company and mailbox required");
    if (args.mode !== "pilot" && (args.pilotCompanyId || args.pilotEmail))
      throw Error("Pilot restrictions cannot be silently removed");
    if (
      args.mode === "general" &&
      args.generalAvailabilityConfirmation !==
        "AUTHORIZE_GENERAL_REVIEW_INVITATIONS"
    )
      throw Error("Separate general availability authorization required");
    if (args.mode === "pilot" && !(await ctx.db.get(args.pilotCompanyId!)))
      throw Error("Pilot company unavailable");
    const prior = await currentInvitationOperation(ctx),
      cutoff = Math.max(Date.now(), (prior?.cutoff ?? 0) + 1),
      epoch = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");
    await ctx.db.insert("reviewInvitationOperations", {
      key: OPERATION_KEY,
      mode: args.mode,
      epoch,
      cutoff,
      ...(args.mode === "pilot"
        ? { pilotCompanyId: args.pilotCompanyId, pilotEmail: args.pilotEmail }
        : {}),
      ...(args.mode === "general"
        ? { generalAvailabilityConfirmed: true }
        : {}),
      recordedAt: Date.now(),
    });
    return { epoch, cutoff };
  },
});
