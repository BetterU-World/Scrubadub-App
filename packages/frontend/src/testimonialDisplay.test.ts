// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { getFunctionName } from "convex/server";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import {
  TestimonialDisplay,
  TestimonialPublicPage,
  TestimonialPublicQuery,
} from "./TestimonialDisplay";
import { ConnectTestimonials } from "./components/owner/ConnectTestimonials";
import {
  parseTestimonialOptions,
  testimonialUrls,
  testimonialEmbedCode,
} from "../../../shared/testimonialDisplay";
import i18n from "@/i18n";
const state = vi.hoisted(() => ({
  role: "owner",
  configuration: null as any,
  publicData: null as any,
  mutate: vi.fn(),
  query: vi.fn(),
}));
vi.mock("convex/react", () => ({
  useQuery: (ref: any, args: any) => {
    state.query(getFunctionName(ref), args);
    return getFunctionName(ref) === "testimonialDisplays:getConfiguration"
      ? state.configuration
      : state.publicData;
  },
  useMutation: () => state.mutate,
}));
vi.mock("@/hooks/useAuth", () => ({
  useAuth: () => ({ user: { role: state.role }, sessionToken: "owner" }),
}));
const id = "a".repeat(40);
let host: HTMLDivElement, root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  state.role = "owner";
  state.configuration = {
    publicId: id,
    enabled: false,
    eligible: true,
    theme: "light",
    layout: "cards",
    limit: 6,
    height: 640,
  };
  state.publicData = null;
  state.query.mockClear();
  state.mutate.mockReset().mockResolvedValue({ publicId: id });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  await i18n.changeLanguage("en");
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe("display options and safe rendering", () => {
  it("expires disconnected content and refreshes without session arguments", async () => {
    vi.useFakeTimers();
    state.publicData = {
      companyName: "Synthetic",
      companyLogoUrl: null,
      theme: "light",
      layout: "cards",
      refreshAt: Date.now() + 30000,
      testimonials: [
        { rating: 5, comment: "Withdrawable", displayName: "A. Customer" },
      ],
    };
    await act(async () =>
      root.render(
        createElement(TestimonialPublicQuery, {
          publicId: id,
          options: { lang: "en" },
        }),
      ),
    );
    expect(host.querySelectorAll("article")).toHaveLength(1);
    const original = state.query.mock.lastCall![1].refreshKey;
    await act(async () => vi.advanceTimersByTime(30001));
    expect(host.querySelectorAll("article")).toHaveLength(0);
    expect(state.query.mock.lastCall![1].refreshKey).toBeGreaterThan(original);
    expect(state.query.mock.lastCall![1]).not.toHaveProperty("sessionToken");
  });
  it.each([
    "theme=evil",
    "layout=grid",
    "limit=13",
    "limit=0",
    "limit=1.5",
    "lang=fr",
    "theme=dark&theme=light",
    "css=alert(1)",
    "limit=01",
  ])("rejects %s", (q) => expect(parseTestimonialOptions(q)).toBeNull());
  it("generates bounded iframe markup with no executable or unnecessary permissions", () => {
    const urls = testimonialUrls(id, {
      theme: "dark",
      layout: "list",
      limit: 12,
      lang: "es",
    });
    const html = testimonialEmbedCode(urls.embed, 800, "es");
    const doc = new DOMParser().parseFromString(html, "text/html");
    const frame = doc.querySelector("iframe")!;
    expect(frame.title).toBe("Testimonios de clientes seleccionados");
    expect(frame.width).toBe("100%");
    expect(frame.getAttribute("loading")).toBe("lazy");
    expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
    expect(frame.src).toBe(urls.embed);
    expect(html).not.toMatch(/allow=|onload|script|postMessage/);
    for (const url of [
      "https://evil.test/c/testimonials-embed/" + id,
      urls.embed + "&css=bad",
    ])
      expect(() => testimonialEmbedCode(url, 640, "en")).toThrow();
    for (const height of [0, 1201, 500.5])
      expect(() => testimonialEmbedCode(urls.embed, height, "en")).toThrow();
  });
  it.each(["en", "es"] as const)(
    "escapes user content and renders clear empty and unavailable states in %s",
    (lang) => {
      const data = {
        companyName: "<script>bad()</script>",
        companyLogoUrl: null,
        theme: "light" as const,
        layout: "cards" as const,
        refreshAt: Date.now() + 30000,
        testimonials: [
          {
            rating: 4,
            comment: "<img src=x onerror=bad()>",
            displayName: "<b>A. Customer</b>",
          },
        ],
      };
      const html = renderToStaticMarkup(
        createElement(TestimonialDisplay, { data, lang }),
      );
      const doc = new DOMParser().parseFromString(html, "text/html");
      expect(doc.querySelectorAll("script,img,form,input,button")).toHaveLength(
        0,
      );
      expect(doc.body.textContent).toContain("<img src=x onerror=bad()>");
      expect(doc.querySelectorAll("article")).toHaveLength(1);
      expect(
        doc.querySelector("[role=img]")?.getAttribute("aria-label"),
      ).toContain("4");
      for (const empty of [null, { ...data, testimonials: [] }])
        expect(
          renderToStaticMarkup(
            createElement(TestimonialDisplay, { data: empty, lang }),
          ),
        ).toContain('role="status"');
    },
  );
  it("invalid public routes and options never query the backend", async () => {
    history.replaceState({}, "", "/c/testimonials-embed/invalid?theme=evil");
    await act(async () => root.render(createElement(TestimonialPublicPage)));
    expect(state.query).not.toHaveBeenCalled();
    expect(host.querySelector("[role=status]")).not.toBeNull();
  });
});
describe("owner Configure → Preview → Copy", () => {
  it.each(["en", "es"])(
    "enables, disables, previews, opens and copies with localized states in %s",
    async (lang) => {
      await i18n.changeLanguage(lang);
      const write = vi.fn().mockResolvedValue(undefined);
      Object.defineProperty(navigator, "clipboard", {
        value: { writeText: write },
        configurable: true,
      });
      await act(async () => root.render(createElement(ConnectTestimonials)));
      const click = async (key: string) => {
        await act(async () =>
          Array.from(host.querySelectorAll("button"))
            .find(
              (b) => b.textContent === i18n.t("connectTestimonials." + key),
            )!
            .click(),
        );
      };
      await click("enable");
      expect(state.mutate).toHaveBeenLastCalledWith({
        sessionToken: "owner",
        enabled: true,
        theme: "light",
        layout: "cards",
        limit: 6,
        height: 640,
        selection:null,
      });
      expect(
        host.querySelector("a[target=_blank]")?.getAttribute("href"),
      ).toContain("/c/testimonials/" + id);
      await click("copyLink");
      expect(write.mock.lastCall?.[0]).toContain("lang=" + lang);
      await click("copyEmbed");
      expect(write.mock.lastCall?.[0]).toContain("<iframe");
      expect(host.textContent).toContain(i18n.t("connectTestimonials.copied"));
      expect(state.query).toHaveBeenCalledWith(
        "testimonialDisplays:getPublic",
        expect.objectContaining({ publicId: id }),
      );
      state.configuration = { ...state.configuration, enabled: true };
      await act(async () => root.render(createElement(ConnectTestimonials)));
      await click("disable");
      expect(state.mutate.mock.lastCall?.[0].enabled).toBe(false);
    },
  );
  it("does not expose owner controls to managers, and blocks ineligible activation", async () => {
    state.role = "manager";
    await act(async () => root.render(createElement(ConnectTestimonials)));
    expect(host.textContent).toBe("");
    expect(state.query.mock.calls[0][1]).toBe("skip");
    state.role = "owner";
    state.configuration.eligible = false;
    await act(async () => root.render(createElement(ConnectTestimonials)));
    expect(host.querySelector("button")?.disabled).toBe(true);
  });
  it("reports failures without claiming save or copy success", async () => {
    state.mutate.mockRejectedValue(new Error("private diagnostics"));
    await act(async () => root.render(createElement(ConnectTestimonials)));
    await act(async () => host.querySelector("button")!.click());
    expect(host.textContent).toContain(i18n.t("connectTestimonials.failed"));
    expect(host.textContent).not.toContain("private diagnostics");
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockRejectedValue(new Error("denied")) },
      configurable: true,
    });
    await act(async () =>
      Array.from(host.querySelectorAll("button"))
        .find((b) => b.textContent === i18n.t("connectTestimonials.copyLink"))!
        .click(),
    );
    expect(host.textContent).toContain(
      i18n.t("connectTestimonials.copyFailed"),
    );
  });
});
