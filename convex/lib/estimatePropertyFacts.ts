type PropertyFacts = { squareFootage?: number; bedrooms?: readonly unknown[]; baths?: number };
type WalkthroughFacts = { squareFootage?: number; bedrooms?: number; bathrooms?: number; customerFactUse?: {fields: readonly string[]} };

type FactSource = "property" | "walkthrough" | "customer_reported";
type Observation = { value: number; source: FactSource };
export type EstimateFact = Observation & { alternative?: Observation };
export type EstimateFacts = Partial<Record<"areaHundredths" | "bedrooms" | "bathHalves", EstimateFact>>;

export const estimateFactScales = { areaHundredths: 100, bedrooms: 1, bathHalves: 2 } as const;

function scaled(value: number | undefined, scale: number) {
  if (value === undefined || !Number.isFinite(value) || value < 0 || value * scale > 1e9) return undefined;
  const result = Math.round(value * scale);
  return Math.abs(result - value * scale) <= 1e-6 ? result : undefined;
}

function fact(current: number | undefined, observed: number | undefined, scale: number, source: FactSource = "walkthrough"): EstimateFact | undefined {
  const property = scaled(current, scale);
  const walkthrough = scaled(observed, scale);
  if (property === undefined) {
    return walkthrough === undefined ? undefined : { value: walkthrough, source };
  }
  return {
    value: property,
    source: "property",
    ...(walkthrough !== undefined && walkthrough !== property
      ? { alternative: { value: walkthrough, source } } : {}),
  };
}

export function resolveEstimatePropertyFacts(property?: PropertyFacts | null, walkthrough?: WalkthroughFacts | null): EstimateFacts {
  const source = (field: keyof EstimateFacts): FactSource => walkthrough?.customerFactUse?.fields.includes(field) ? "customer_reported" : "walkthrough";
  return {
    areaHundredths: fact(property?.squareFootage, walkthrough?.squareFootage, estimateFactScales.areaHundredths, source("areaHundredths")),
    bedrooms: fact(property?.bedrooms?.length || undefined, walkthrough?.bedrooms, estimateFactScales.bedrooms, source("bedrooms")),
    bathHalves: fact(property?.baths, walkthrough?.bathrooms, estimateFactScales.bathHalves, source("bathHalves")),
  };
}
