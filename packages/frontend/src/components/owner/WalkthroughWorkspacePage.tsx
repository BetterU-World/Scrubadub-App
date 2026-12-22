import { useRoute } from "wouter";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { EstimatingWorkspace } from "./EstimatingWorkspace";
export function WalkthroughWorkspacePage() {
  const [, params] = useRoute("/walkthroughs/:walkthroughId");
  return (
    <EstimatingWorkspace
      key={params?.walkthroughId ?? "start"}
      startWalkthrough
      walkthroughId={
        params?.walkthroughId && params.walkthroughId !== "start"
          ? (params.walkthroughId as Id<"walkthroughs">)
          : undefined
      }
    />
  );
}
