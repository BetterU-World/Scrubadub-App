/** Suggestions only. Existing canonical forms still require explicit submission and server validation. */
export function salesWorkspacePrefill(search: string) {
  const params = new URLSearchParams(search);
  const text = (key: string, max: number) =>
    (params.get(key) ?? "").trim().slice(0, max);
  const number = (key: string) => {
    const raw = params.get(key);
    if (!raw?.trim()) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) && value >= 0 && value <= 1e9
      ? value
      : undefined;
  };
  return {
    name: text("prefillName", 200),
    email: text("prefillEmail", 200),
    address: text("prefillAddress", 500),
    area: number("prefillArea"),
    baths: number("prefillBaths"),
  };
}
export function salesCreationLinks(value: {
  name?: string;
  email?: string;
  address?: string;
  area?: number;
  baths?: number;
  relationshipId?: string;
}) {
  const params = new URLSearchParams({
    prefillName: value.name ?? "",
    prefillEmail: value.email ?? "",
    prefillAddress: value.address ?? "",
  });
  if (value.area !== undefined) params.set("prefillArea", String(value.area));
  if (value.baths !== undefined)
    params.set("prefillBaths", String(value.baths));
  if (value.relationshipId)
    params.set("clientRelationshipId", value.relationshipId);
  return {
    client: `/clients?new=1&${params}`,
    property: `/properties/new?${params}`,
  };
}
