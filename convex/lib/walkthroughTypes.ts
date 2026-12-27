import { v } from "convex/values";
export const serviceType = v.union(
  v.literal("commercial"),
  v.literal("residential"),
  v.literal("str"),
  v.literal("move_in_out"),
  v.literal("post_construction"),
  v.literal("inspection"),
  v.literal("custom"),
);
