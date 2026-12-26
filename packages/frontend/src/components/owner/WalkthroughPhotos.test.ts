// @vitest-environment jsdom
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Simulate } from "react-dom/test-utils";
import { Blob as NodeBlob } from "node:buffer";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
import { WalkthroughPhotos } from "./WalkthroughPhotos";
const state = vi.hoisted(() => ({
  locale: "en",
  begin: vi.fn(),
  cancel: vi.fn(),
  upload: vi.fn(),
  read: vi.fn(),
  prepare: vi.fn(),
  pending: [] as any[],
}));
vi.mock("convex/react", () => ({
  useMutation: (r: any) =>
    getFunctionName(r).endsWith(":begin") ? state.begin : state.cancel,
  useAction: (r: any) =>
    getFunctionName(r).endsWith(":upload") ? state.upload : state.read,
  useQuery: () => state.pending,
}));
vi.mock("@/lib/prepareMicrositeImage", () => ({
  PHOTO_ACCEPT: "image/jpeg,image/png,image/webp",
  prepareMicrositeImage: (...a: any[]) => state.prepare(...a),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      key
        .split(".")
        .reduce<any>((a, p) => a?.[p], state.locale === "es" ? es : en) ?? key,
  }),
}));
let root: Root, container: HTMLDivElement;
const auth = { userId: "owner" as any, sessionToken: "private-session" };
let latest: any[] = [];
const onBusy = vi.fn();
function Host({ initial = [] as any[] }) {
  const [value, setValue] = useState(initial);
  latest = value;
  return createElement(WalkthroughPhotos, {
    auth,
    value,
    disabled: false,
    onChange: setValue,
    onBusyChange: onBusy,
    savedIds: initial.map((p) => p.mediaId),
  });
}
const button = (text: string) =>
  [...container.querySelectorAll("button")].find(
    (b) => b.textContent === text,
  )!;
async function mount(initial: any[] = []) {
  await act(async () => root.render(createElement(Host, { initial })));
}
async function choose(count = 1) {
  const input = container.querySelector(
    "input[type=file][multiple]",
  ) as HTMLInputElement;
  await act(async () => {
    Object.defineProperty(input, "files", {
      configurable: true,
      value: Array.from(
        { length: count },
        (_, n) =>
          new File(["jpeg"], "kitchen" + n + ".jpg", { type: "image/jpeg" }),
      ),
    });
    Simulate.change(input);
  });
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  state.locale = "en";
  state.pending = [];
  for (const f of [
    state.begin,
    state.cancel,
    state.upload,
    state.read,
    state.prepare,
    onBusy,
  ])
    f.mockReset();
  state.begin.mockResolvedValue("media");
  state.cancel.mockResolvedValue(null);
  state.upload.mockResolvedValue("media");
  state.read.mockResolvedValue({
    data: new Uint8Array([1, 2]).buffer,
    mime: "image/jpeg",
  });
  state.prepare.mockResolvedValue({
    blob: new NodeBlob(["prepared"]),
    mime: "image/jpeg",
  });
  vi.stubGlobal(
    "confirm",
    vi.fn(() => true),
  );
  URL.createObjectURL = vi.fn(() => "blob:private-local");
  URL.revokeObjectURL = vi.fn();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
describe("integrated private photos", () => {
  it.each(["en", "es"])(
    "offers camera/gallery and saves private references with editable captions and area (%s)",
    async (locale) => {
      state.locale = locale;
      const c = locale === "es" ? es : en;
      await mount();
      expect(
        container.querySelector("input[capture=environment]"),
      ).toBeTruthy();
      expect(container.querySelector("input[multiple]")).toBeTruthy();
      await choose();
      expect(latest).toEqual([{ mediaId: "media" }]);
      expect(state.upload).toHaveBeenCalledWith(
        expect.objectContaining({ mediaId: "media", data: expect.anything() }),
      );
      expect(state.upload.mock.calls[0][0].data.byteLength).toBe(8);
      expect(container.querySelector("img")?.src).toContain(
        "blob:private-local",
      );
      expect(container.textContent).toContain(c.walkthroughPhotos.ready);
      const input = [...container.querySelectorAll("label")]
        .find((l) => l.textContent === c.workspace.caption)!
        .querySelector("input")!;
      await act(async () => {
        input.value = "Kitchen condition";
        Simulate.change(input);
      });
      expect(latest[0].caption).toBe("Kitchen condition");
      const area = [...container.querySelectorAll("label")]
        .find((l) => l.textContent === c.walkthroughPhotos.area)!
        .querySelector("input")!;
      await act(async () => {
        area.value = "Kitchen";
        Simulate.change(area);
      });
      expect(latest[0].area).toBe("Kitchen");
      expect(container.textContent).not.toMatch(
        /QA|Phase 02|fixture|staging|_storage|session/,
      );
      await act(async () => button(c.workspace.remove).click());
      expect(latest).toEqual([]);
      expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:private-local");
    },
  );
  it("retains existing captions and retries a failed individual upload with its original operation identity", async () => {
    state.upload.mockRejectedValueOnce(Error("response discarded"));
    await mount([{ mediaId: "existing", caption: "Keep this note" }]);
    await choose();
    expect(latest).toEqual([
      { mediaId: "existing", caption: "Keep this note" },
    ]);
    expect(container.textContent).toContain(en.walkthroughPhotos.failed);
    expect(state.begin).toHaveBeenCalledTimes(1);
    await act(async () => button(en.walkthroughPhotos.retry).click());
    expect(state.begin).toHaveBeenCalledTimes(1);
    expect(state.upload.mock.calls.map((c) => c[0].mediaId)).toEqual([
      "media",
      "media",
    ]);
    expect(latest).toHaveLength(2);
    expect(latest[0].caption).toBe("Keep this note");
  });
  it("does not attach an upload when cancelled before its initiation response returns", async () => {
    let resolve!: (id: string) => void;
    state.begin.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    await mount();
    await choose();
    expect(onBusy).toHaveBeenLastCalledWith(true);
    await act(async () => button(en.common.cancel).click());
    expect(onBusy).toHaveBeenLastCalledWith(false);
    await act(async () => resolve("media"));
    expect(state.upload).not.toHaveBeenCalled();
    expect(state.cancel).toHaveBeenCalledWith({ ...auth, mediaId: "media" });
    expect(latest).toEqual([]);
  });
  it("recovers ready uploads explicitly and keeps saved-photo removal local until workspace Save", async () => {
    state.pending = [
      { mediaId: "ready", state: "ready", expiresAt: Date.now() + 3600000 },
    ];
    await mount([{ mediaId: "saved", caption: "Saved note" }]);
    expect(latest).toHaveLength(1);
    await act(async () => button(en.walkthroughPhotos.recover).click());
    expect(latest.map((p) => p.mediaId)).toEqual(["saved", "ready"]);
    await act(async () => button(en.workspace.remove).click());
    expect(state.cancel).not.toHaveBeenCalled();
    expect(latest.map((p) => p.mediaId)).toEqual(["ready"]);
  });
  it("keeps all images from multi-selection and shows indeterminate progress without dropping concurrent caption edits", async () => {
    state.begin.mockResolvedValueOnce("first").mockResolvedValueOnce("second");
    let finish!: (value: string) => void;
    state.upload
      .mockImplementationOnce(
        () =>
          new Promise((r) => {
            finish = r;
          }),
      )
      .mockResolvedValue("second");
    await mount([{ mediaId: "existing", caption: "Before" }]);
    await choose(2);
    expect(container.querySelector("progress")).toBeTruthy();
    const input = container.querySelector(
      'input[maxlength="1000"]',
    ) as HTMLInputElement;
    await act(async () => {
      input.value = "Retained while uploading";
      Simulate.change(input);
    });
    await act(async () => finish("first"));
    expect(latest.map((p) => p.mediaId)).toEqual([
      "existing",
      "first",
      "second",
    ]);
    expect(latest[0].caption).toBe("Retained while uploading");
    expect(onBusy).toHaveBeenLastCalledWith(false);
  });
});
