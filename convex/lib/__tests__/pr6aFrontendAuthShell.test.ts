import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

function frontendSource(path: string) {
  return readFileSync(new URL(`../../../packages/frontend/src/${path}`, import.meta.url), "utf8");
}

describe("Security V2 PR 6A frontend authentication shell", () => {
  it("hydrates staff and Client principals from session tokens with exact skip branches", () => {
    const staffHook = frontendSource("hooks/useAuth.ts");
    const clientHook = frontendSource("hooks/useClientAuth.ts");
    expect(staffHook).toContain('sessionToken ? { sessionToken } : "skip"');
    expect(clientHook).toContain('sessionToken ? { sessionToken } : "skip"');
    expect(staffHook).not.toContain("getStoredStaffUserId");
    expect(clientHook).not.toContain("getStoredClientUserId");
  });

  it("guards the authenticated shell with the verified principal and tokenized billing query", () => {
    const app = frontendSource("App.tsx");
    expect(app).toContain("if (!isAuthenticated)");
    const billingQuery = app.match(/useQuery\(\s*api\.queries\.billing\.getCompanySubscription\s*,\s*([\s\S]*?)\s*\);/)?.[1];
    expect(billingQuery).toBeDefined();
    const conditional = billingQuery?.match(/^([\s\S]+?)\?\s*\{([^}]+)\}\s*:\s*"skip"\s*,?\s*$/);
    expect(conditional).not.toBeNull();
    // Whitespace and property order may change, but refresh must never replace
    // the authenticated principal/token guard or the unauthenticated skip branch.
    expect(conditional?.[1].replace(/\s+/g, ""))
      .toBe('user?.companyId&&sessionToken&&!pathname.startsWith("/client/")');
    const fields = conditional?.[2].split(",").map(field => field.trim()).filter(Boolean)
      .map(field => { const [name, value = name] = field.split(":").map(part => part.trim()); return [name, value]; });
    expect(Object.fromEntries(fields ?? [])).toEqual({
      companyId: "user.companyId", sessionToken: "sessionToken", refreshKey: "subscriptionRefreshKey",
    });
    expect(app).not.toContain("scrubadub_userId");
    expect(app).not.toContain("storedUserId");
  });

  it("establishes invite and post-checkout sessions without persisting identity IDs", () => {
    const staffInvite = frontendSource("pages/auth/AcceptInvitePage.tsx");
    const checkoutSetup = frontendSource("pages/public/PostCheckoutSetupPage.tsx");
    const clientInvite = frontendSource("pages/client/ClientAcceptInvitePage.tsx");
    expect(staffInvite).toContain("setStaffSessionToken(result.sessionToken, sessionRevision)");
    expect(checkoutSetup).toContain("setStaffSessionToken(result.sessionToken, sessionRevision)");
    expect(clientInvite).toContain("setSignedInClient(result.sessionToken, sessionRevision)");
    expect(staffInvite + checkoutSetup).not.toContain("scrubadub_userId");
    expect(clientInvite).not.toContain("scrubadub_clientUserId");
  });
});
