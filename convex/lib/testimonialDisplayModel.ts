import { testimonialSelection } from "./testimonialSelection";
import { v } from "convex/values";
export const displayTheme = v.union(v.literal("light"), v.literal("dark"));
export const displayLayout = v.union(v.literal("cards"), v.literal("list"));
export const displayFields = {
  displayEnabled: v.optional(v.boolean()),
  displaySelection: v.optional(testimonialSelection),
  displayTheme: v.optional(displayTheme),
  displayLayout: v.optional(displayLayout),
  displayLimit: v.optional(v.number()),
  displayHeight: v.optional(v.number()),
};
export function validateDisplaySize(limit: number, height: number) {
  if (
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 12 ||
    !Number.isInteger(height) ||
    height < 240 ||
    height > 1200
  )
    throw Error("Invalid display size");
}
