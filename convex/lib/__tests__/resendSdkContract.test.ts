import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { deliverSubscriptionNotice } from "../email";

const notice = {
  email: "recipient@example.test",
  subject: "Synthetic subscription notice",
  text: "Transport verification only",
  idempotencyKey: "synthetic-notice-1",
};

beforeEach(() => {
  vi.stubEnv("APP_URL", "https://scrub.example.test");
  vi.stubEnv("RESEND_API_KEY", "synthetic-resend-key");
  vi.stubEnv("RESEND_FROM_EMAIL", "mail@example.test");
  vi.stubEnv("SCRUB_DISABLE_EXTERNAL_SIDE_EFFECTS", "false");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it("sends the configured sender and stable idempotency key through the real SDK", async () => {
  const fetch = vi.fn(async (_input: unknown, _init?: RequestInit) =>
    Response.json({ id: "synthetic-provider-id" }));
  vi.stubGlobal("fetch", fetch);

  expect(await deliverSubscriptionNotice(notice)).toEqual({
    status: "provider_accepted",
    providerMessageId: "synthetic-provider-id",
  });
  expect(fetch).toHaveBeenCalledTimes(1);
  const [input, init] = fetch.mock.calls[0];
  expect(new URL(String(input)).pathname).toBe("/emails");
  expect(new Headers(init?.headers).get("Idempotency-Key")).toBe(notice.idempotencyKey);
  expect(JSON.parse(String(init?.body))).toMatchObject({
    from: "SCRUB <mail@example.test>",
    to: notice.email,
    subject: notice.subject,
    text: notice.text,
  });
});

it("keeps provider rate limiting retryable without an SDK retry", async () => {
  const fetch = vi.fn(async () => Response.json({
    name: "rate_limit_exceeded",
    statusCode: 429,
    message: "Synthetic rate limit",
  }, { status: 429 }));
  vi.stubGlobal("fetch", fetch);

  expect(await deliverSubscriptionNotice(notice)).toEqual({ status: "failed", category: "rate_limited" });
  expect(fetch).toHaveBeenCalledTimes(1);
});
