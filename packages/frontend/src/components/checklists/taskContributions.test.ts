// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { getFunctionName } from "convex/server";
import { TaskContributions } from "./TaskContributions";
import en from "../../i18n/en/common.json";
import es from "../../i18n/es/common.json";
let locale: "en" | "es" = "en",
  data: any,
  item: any;
const mocks = vi.hoisted(() => ({
  add: vi.fn(),
  correct: vi.fn(),
  upload: vi.fn(),
  query: vi.fn(),
  history: vi.fn(),
}));
const t = (key: string, args: any = {}) => {
  let value: any =
    key.split(".").reduce((o: any, k) => o?.[k], locale === "en" ? en : es) ??
    key;
  for (const [k, v] of Object.entries(args))
    value = String(value)
      .split("{{" + k + "}}")
      .join(String(v));
  return value;
};
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t, i18n: { language: locale } }),
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { _id: "A" }, sessionToken: "verified" }),
  getStaffSessionToken: () => "verified",
}));
vi.mock("@/hooks/useAttachmentUpload", () => ({
  useAttachmentUpload: () => mocks.upload,
}));
vi.mock("convex/react", () => ({
  useQuery: (ref: any) => {
    mocks.query(getFunctionName(ref));
    return data;
  },
  useMutation: (ref: any) =>
    getFunctionName(ref) === "collaborativeExecution:correct"
      ? mocks.correct
      : mocks.add,
  usePaginatedQuery: () => {
    mocks.history();
    return { results: [], status: "Exhausted", loadMore: vi.fn() };
  },
}));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  locale = "en";
  item = {
    _id: "item",
    formId: "form",
    section: "Kitchen",
    itemName: "Clean",
    completed: true,
    completionRevision: 3,
    completionConfirmation: {
      confirmedById: "B",
      confirmedByName: "Riley",
      method: "individual",
      confirmedAt: 1,
    },
    isRedFlag: false,
    order: 0,
    notesAllowed: true,
  };
  data = { canWrite: true, canCorrect: false, entries: [] };
  vi.clearAllMocks();
  mocks.add.mockResolvedValue(null);
  mocks.correct.mockResolvedValue(null);
  mocks.upload.mockResolvedValue({
    storageId: "photo",
    uploadIntentId: "intent",
  });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
const render = () =>
  act(async () => root.render(h(TaskContributions, { item })));
const open = async () => {
  await render();
  await act(async () => {
    const d = host.querySelector("details")!;
    d.open = true;
    d.dispatchEvent(new Event("toggle"));
  });
};
const button = (key: string) =>
  Array.from(host.querySelectorAll("button")).find(
    (b) => b.textContent === t(key),
  )!;
const click = (key: string) => act(async () => button(key).click());
const text = async (value: string, index = 0) =>
  act(async () => {
    const el = host.querySelectorAll("textarea")[index];
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
it.each(["en", "es"] as const)(
  "lazily opens and appends an attributed note without overwriting peer work (%s)",
  async (lang) => {
    locale = lang;
    await render();
    expect(mocks.query).not.toHaveBeenCalled();
    expect(host.textContent).toContain(
      t("collaboration.completedBy", { name: "Riley" }),
    );
    await open();
    await click("collaboration.addNote");
    await text("My independent note");
    await click("common.save");
    expect(mocks.add).toHaveBeenCalledWith(
      expect.objectContaining({
        itemId: "item",
        sessionToken: "verified",
        kind: "note",
        note: "My independent note",
        operationId: expect.any(String),
      }),
    );
    expect(host.querySelector("form")).toBeNull();
  },
);
it("does not offer ordinary peer edit controls", async () => {
  data.entries = [
    {
      id: "peer",
      kind: "note",
      authorName: "Riley",
      own: false,
      revision: 0,
      note: "Peer note",
      photoUrl: null,
    },
  ];
  await open();
  expect(host.textContent).toContain("Peer note");
  expect(button("collaboration.editOwn")).toBeUndefined();
  expect(button("collaboration.correct")).toBeUndefined();
});
it("pins the original revision, preserves a conflicted draft and warns before discarding", async () => {
  data.entries = [
    {
      id: "own",
      kind: "note",
      authorName: "Avery",
      own: true,
      revision: 4,
      note: "Original",
      photoUrl: null,
    },
  ];
  await open();
  await click("collaboration.editOwn");
  await text("My unsaved draft");
  data = {
    ...data,
    entries: [
      { ...data.entries[0], revision: 5, note: "Newer reviewer version" },
    ],
  };
  await render();
  mocks.add.mockRejectedValue({ data: "collaboration.errors.conflict" });
  await click("common.save");
  expect(mocks.add).toHaveBeenCalledWith(
    expect.objectContaining({ expectedRevision: 4, note: "My unsaved draft" }),
  );
  expect(host.querySelector("textarea")?.value).toBe("My unsaved draft");
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  await click("collaboration.reload");
  expect(host.querySelector("textarea")).not.toBeNull();
  confirm.mockReturnValue(true);
  await click("collaboration.reload");
  expect(host.querySelector("form")).toBeNull();
  await click("collaboration.editOwn");
  expect(host.querySelector("textarea")?.value).toBe("Newer reviewer version");
});
it("requires an explicit reason in the reviewer correction workflow", async () => {
  data.canCorrect = true;
  data.canWrite = false;
  data.entries = [
    {
      id: "peer",
      kind: "note",
      authorName: "Riley",
      editedByName: "Morgan",
      own: false,
      revision: 2,
      note: "Peer note",
      photoUrl: null,
    },
  ];
  await open();
  expect(host.textContent).toContain(
    t("collaboration.correctedBy", { name: "Morgan" }),
  );
  await click("collaboration.correct");
  expect(host.querySelectorAll("textarea")).toHaveLength(2);
  await text("Reviewed correction");
  await text("Verified with Riley", 1);
  await click("common.save");
  expect(mocks.correct).toHaveBeenCalledWith(
    expect.objectContaining({
      kind: "note",
      contributionId: "peer",
      expectedRevision: 2,
      reason: "Verified with Riley",
      note: "Reviewed correction",
    }),
  );
  expect(mocks.add).not.toHaveBeenCalled();
});
it("keeps the same staged photo and request ID across a retry", async () => {
  await open();
  await click("collaboration.addPhoto");
  await act(async () => {
    const input = host.querySelector("input[type=file]")!;
    Object.defineProperty(input, "files", {
      value: [new File(["image"], "example.png", { type: "image/png" })],
      configurable: true,
    });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  mocks.add.mockRejectedValueOnce({ data: "collaboration.errors.conflict" });
  await click("common.save");
  expect(host.querySelector("form")).not.toBeNull();
  await click("common.save");
  expect(mocks.upload).toHaveBeenCalledTimes(1);
  expect(mocks.add.mock.calls[0][0]).toEqual(mocks.add.mock.calls[1][0]);
  expect(mocks.upload.mock.calls[0][0]).toEqual({
    kind: "formItemPhoto",
    itemId: "item",
  });
});
it("loads history only on request and keeps legacy authors unknown", async () => {
  item.note = "Historical note";
  item.completionConfirmation = undefined;
  await open();
  expect(host.textContent).toContain(t("collaboration.legacy"));
  expect(host.textContent).toContain(t("collaboration.earlierContributor"));
  expect(mocks.history).not.toHaveBeenCalled();
  await click("collaboration.history");
  expect(mocks.history).toHaveBeenCalled();
});
it("preserves an unsaved draft when its disclosure is closed and reopened", async () => {
  await open();
  await click("collaboration.addNote");
  await text("Keep this draft");
  await act(async () => {
    const d = host.querySelector("details")!;
    d.open = false;
    d.dispatchEvent(new Event("toggle"));
  });
  await act(async () => {
    const d = host.querySelector("details")!;
    d.open = true;
    d.dispatchEvent(new Event("toggle"));
  });
  expect(host.querySelector("textarea")?.value).toBe("Keep this draft");
});
