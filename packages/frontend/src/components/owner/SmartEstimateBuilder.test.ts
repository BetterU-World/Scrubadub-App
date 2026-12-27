// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { SmartEstimateBuilder } from "./SmartEstimateBuilder";
const state = vi.hoisted(() => ({
  props: undefined as any,
  dialog: undefined as any,
}));
vi.mock("./EstimatingWorkspace", () => ({
  EstimatingWorkspace: (props: any) => {
    state.props = props;
    return createElement("div", null, "Shared workspace");
  },
}));
vi.mock("@/components/ui/DialogShell", () => ({
  DialogShell: (props: any) => {
    state.dialog = props;
    return createElement("div", null, props.children);
  },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
describe("request pricing workspace adapter", () => {
  it("passes request, walkthrough, proposal dirty guard and application callback to the one shared editor", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const root = createRoot(document.createElement("div"));
    const onApplied = vi.fn(),
      onClose = vi.fn();
    try {
      await act(async () =>
        root.render(
          createElement(SmartEstimateBuilder, {
            auth: { userId: "owner" as any, sessionToken: "session" },
            clientRequestId: "request" as any,
            walkthroughId: "walkthrough" as any,
            proposalDirty: true,
            onClose,
            onApplied,
            onReviewAddOns() {},
          }),
        ),
      );
      expect(state.props).toMatchObject({
        requestId: "request",
        walkthroughId: "walkthrough",
        proposalDirty: true,
        onApplied,
      });
      expect(state.dialog.closeOnOutsideClick).toBe(false);
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
      await act(async () => state.props.onDirtyChange(true));
      await act(async () => state.dialog.onOpenChange(false));
      expect(onClose).not.toHaveBeenCalled();
      expect(confirm).toHaveBeenCalledWith("workspace.leave");
      confirm.mockReturnValue(true);
      await act(async () => state.dialog.onOpenChange(false));
      expect(onClose).toHaveBeenCalledOnce();
      confirm.mockRestore();
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  });
});
