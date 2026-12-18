// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
  document.body.replaceChildren();
  history.replaceState(null, "", "/");
});

it.each(["processing", "cancel"])("offers a safe Billing route on a %s return without tab context", async result => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  if (result === "processing") {
    vi.stubGlobal("sessionStorage", { getItem() { throw new DOMException("Blocked", "SecurityError"); } });
  }
  history.replaceState(null, "", "/invoice.html?invoice_payment=" + result);
  document.body.innerHTML = '<button id="language"></button><article></article>';
  await import("./guestInvoice");
  expect(document.querySelector("article a")?.getAttribute("href")).toBe("/client/billing?invoice_payment=" + result);
  expect(document.querySelector("article button")).toBeNull();
  expect(document.body.textContent).not.toContain("Payment confirmed");
  expect(fetch).not.toHaveBeenCalled();
});