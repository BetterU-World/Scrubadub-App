import { describe, expect, it } from "vitest";
import {
  salesCreationLinks,
  salesWorkspacePrefill,
} from "./salesWorkspacePrefill";
describe("explicit canonical creation suggestions", () => {
  it("retains local prospect/address/facts in same-app review links without creating records", () => {
    const links = salesCreationLinks({
      name: "Ana & Sam",
      email: "sam@example.test",
      address: "1 Main #2",
      area: 1200,
      baths: 2.5,
      relationshipId: "selected-client",
    });
    expect(links.client.startsWith("/clients?new=1&")).toBe(true);
    expect(salesWorkspacePrefill(links.property.split("?")[1])).toEqual({
      name: "Ana & Sam",
      email: "sam@example.test",
      address: "1 Main #2",
      area: 1200,
      baths: 2.5,
    });
    expect(
      new URL(links.property, "https://example.test").searchParams.get(
        "clientRelationshipId",
      ),
    ).toBe("selected-client");
  });
  it("bounds untrusted suggestions and distinguishes blank numeric facts", () => {
    expect(
      salesWorkspacePrefill("prefillArea=&prefillBaths=NaN"),
    ).toMatchObject({ area: undefined, baths: undefined });
    expect(
      salesWorkspacePrefill("prefillArea=-1&prefillName=" + "a".repeat(300))
        .name,
    ).toHaveLength(200);
  });
});
