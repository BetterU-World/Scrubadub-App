import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { DialogShell } from "@/components/ui/DialogShell";
import { EstimatingWorkspace } from "./EstimatingWorkspace";

export type EstimateAuth = { userId: Id<"users">; sessionToken: string };
type BuilderProps = {
  auth: EstimateAuth;
  clientRequestId: Id<"clientRequests">;
  walkthroughId?: Id<"walkthroughs">;
  proposalDirty: boolean;
  onClose: () => void;
  onReviewAddOns: () => void;
  onApplied: (updatedAt: number) => void;
};

export function SmartEstimateBuilder(props: BuilderProps) {
  const { t } = useTranslation();
  const [dirty, setDirty] = useState(false);
  return (
    <DialogShell
      open
      title={t("smartEstimates.title")}
      className="max-w-6xl"
      onOpenChange={(open) => {
        if (!open && (!dirty || window.confirm(t("workspace.leave"))))
          props.onClose();
      }}
      closeOnOutsideClick={false}
    >
      <EstimatingWorkspace
        requestId={props.clientRequestId}
        walkthroughId={props.walkthroughId}
        onClose={props.onClose}
        onDirtyChange={setDirty}
        proposalDirty={props.proposalDirty}
        onApplied={props.onApplied}
      />
    </DialogShell>
  );
}
