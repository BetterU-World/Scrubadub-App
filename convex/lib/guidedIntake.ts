import { serviceCategory } from "./companyServices";
import { v, type Infer } from "convex/values";
import type { CompanyService } from "./companyServices";
import { publicText } from "./publicIntakeValidation";
export type Category = CompanyService["category"];
export const frequencies = [
  "one_time",
  "weekly",
  "every_two_weeks",
  "every_four_weeks",
  "monthly",
  "quarterly",
  "other",
  "unknown",
] as const;
export const guidedInput = v.object({
  version: v.literal(1),
  answers: v.array(
    v.object({
      questionId: v.string(),
      value: v.union(v.string(), v.number(), v.null()),
    }),
  ),
  contact: v.object({
    city: v.string(),
    postalCode: v.string(),
    method: v.union(v.literal("email"), v.literal("phone")),
  }),
  preferences: v.object({
    dateFlexibility: v.union(
      v.literal("preferred"),
      v.literal("flexible"),
      v.literal("unsure"),
    ),
    frequency: v.union(...frequencies.map((x) => v.literal(x))),
    frequencyNotes: v.optional(v.string()),
  }),
  interests: v.array(
    v.union(v.literal("laundry"), v.literal("linens"), v.literal("restocking")),
  ),
});
export type GuidedInput = Infer<typeof guidedInput>;
const bilingual = v.object({ en: v.string(), es: v.string() });
export const guidedSnapshot = v.object({
  ...guidedInput.fields,
  category: serviceCategory,
  configurationVersion: v.literal(1),
  questions: v.array(
    v.object({
      id: v.string(),
      label: bilingual,
      unit: v.optional(v.string()),
      options: v.array(v.object({ id: v.string(), label: bilingual })),
    }),
  ),
  propertyFacts: v.object({
    source: v.literal("customer_reported"),
    approximate: v.literal(true),
    areaHundredths: v.optional(v.number()),
    bedrooms: v.optional(v.number()),
    bathHalves: v.optional(v.number()),
    bedCount: v.optional(v.number()),
  }),
});
export type GuidedSnapshot = Infer<typeof guidedSnapshot>;
export type Question = {
  id: string;
  label: { en: string; es: string };
  categories: readonly Category[];
  type: "number" | "select" | "text";
  required?: boolean;
  max?: number;
  step?: number;
  unit?: string;
  options?: { id: string; label: { en: string; es: string } }[];
  when?: { questionId: string; value: string };
  unless?: { questionId: string; value: string };
};
const label = (en: string, es: string) => ({ en, es });
const options = (...rows: [string, string, string][]) =>
  rows.map(([id, en, es]) => ({ id, label: label(en, es) }));
const home: Category[] = ["residential", "deep_clean", "str", "move_in_out"];
const all: Category[] = [
  ...home,
  "commercial",
  "carpet",
  "organizing",
  "restocking",
  "custom",
];
export const questions: readonly Question[] = [
  {
    id: "propertyType",
    label: label("Property type", "Tipo de propiedad"),
    type: "select",
    categories: home,
    required: true,
    options: options(
      ["house", "House", "Casa"],
      ["apartment", "Apartment", "Apartamento"],
      ["condo", "Condominium", "Condominio"],
      ["vacation_rental", "Vacation rental", "Alquiler vacacional"],
      ["commercial", "Commercial property", "Propiedad comercial"],
      ["other", "Other", "Otro"],
      ["unknown", "Not sure", "No estoy seguro/a"],
    ),
  },
  {
    id: "propertyTypeOther",
    label: label("Tell us the property type", "Cuéntanos el tipo de propiedad"),
    type: "text",
    categories: home,
    when: { questionId: "propertyType", value: "other" },
  },
  {
    id: "facilityType",
    label: label("Facility type", "Tipo de instalación"),
    type: "select",
    categories: ["commercial"],
    required: true,
    options: options(
      ["office", "Office", "Oficina"],
      ["retail", "Retail", "Comercio"],
      ["hospitality", "Hospitality", "Hospitalidad"],
      ["other", "Other", "Otro"],
      ["unknown", "Not sure", "No estoy seguro/a"],
    ),
  },
  {
    id: "bedrooms",
    unless: { questionId: "propertyType", value: "commercial" },
    label: label("Bedrooms", "Habitaciones"),
    type: "number",
    categories: home,
    max: 50,
    step: 1,
  },
  {
    id: "bathrooms",
    unless: { questionId: "propertyType", value: "commercial" },
    label: label(
      "Bathrooms (half bathrooms count as 0.5)",
      "Baños (medio baño cuenta como 0,5)",
    ),
    type: "number",
    categories: home,
    max: 50,
    step: 0.5,
  },
  {
    id: "areaSqFt",
    label: label("Approximate area", "Superficie aproximada"),
    type: "number",
    categories: [...home, "commercial", "carpet"],
    max: 10_000_000,
    step: 0.01,
    unit: "sq_ft",
  },
  {
    id: "bedCount",
    unless: { questionId: "propertyType", value: "commercial" },
    label: label(
      "Beds (separate from bedrooms)",
      "Camas (distintas de las habitaciones)",
    ),
    type: "number",
    categories: ["str"],
    max: 200,
    step: 1,
  },
  {
    id: "condition",
    label: label("Current condition", "Estado actual"),
    type: "select",
    categories: ["residential", "deep_clean", "move_in_out"],
    options: options(
      ["maintained", "Regularly maintained", "Mantenimiento regular"],
      ["moderate", "Some buildup", "Algo de suciedad acumulada"],
      ["heavy", "Significant buildup", "Bastante suciedad acumulada"],
      ["unknown", "Not sure", "No estoy seguro/a"],
    ),
  },
  {
    id: "occupancy",
    label: label("Occupancy", "Ocupación"),
    type: "select",
    categories: ["move_in_out"],
    options: options(
      ["vacant", "Vacant", "Desocupada"],
      ["occupied", "Occupied", "Ocupada"],
      ["unknown", "Not sure", "No estoy seguro/a"],
    ),
  },
  {
    id: "turnoverNeeds",
    label: label(
      "Turnover requirements",
      "Necesidades del cambio de huéspedes",
    ),
    type: "text",
    categories: ["str"],
  },
  {
    id: "laundryRequirement",
    label: label(
      "Laundry or linen requirement",
      "Necesidades de lavandería o ropa de cama",
    ),
    type: "select",
    categories: ["str"],
    options: options(
      ["none", "Not needed", "No es necesario"],
      ["needed", "Needed", "Necesario"],
      ["discuss", "Discuss with the company", "Consultar con la empresa"],
    ),
  },
  {
    id: "laundryLocation",
    label: label("Laundry arrangements", "Organización de la lavandería"),
    type: "select",
    categories: ["str"],
    when: { questionId: "laundryRequirement", value: "needed" },
    options: options(
      ["on_site", "On site", "En la propiedad"],
      ["off_site", "Off site", "Fuera de la propiedad"],
      ["unknown", "Not sure", "No estoy seguro/a"],
    ),
  },
  {
    id: "scope",
    label: label("What would you like help with?", "¿Con qué necesitas ayuda?"),
    type: "text",
    categories: all,
  },
];
export function applicableQuestions(
  category: Category,
  answers: GuidedInput["answers"] = [],
) {
  const values = new Map(answers.map((a) => [a.questionId, a.value]));
  return questions
    .filter(
      (q) =>
        q.categories.includes(category) &&
        (!q.when || values.get(q.when.questionId) === q.when.value) &&
        (!q.unless || values.get(q.unless.questionId) !== q.unless.value),
    )
    .map((q) => ({
      ...q,
      required: q.required || (q.id === "scope" && category === "custom"),
    }));
}
export function compatibleAnswers(
  category: Category,
  answers: GuidedInput["answers"],
) {
  const allowed = new Set(
    applicableQuestions(category, answers).map((q) => q.id),
  );
  return answers.filter((a) => allowed.has(a.questionId));
}
/** Pure normalization only: committed recovery never depends on the current library or catalog. */
export function normalizeGuided(input: GuidedInput): GuidedInput {
  if (
    input.version !== 1 ||
    input.answers.length > 20 ||
    input.interests.length > 3
  )
    throw Error("Invalid request answers");
  const seen = new Set<string>();
  const answers = input.answers
    .map((a) => {
      const questionId = publicText(a.questionId, 80, true);
      if (seen.has(questionId)) throw Error("Duplicate answer");
      seen.add(questionId);
      const value =
        typeof a.value === "string" ? publicText(a.value, 1000) : a.value;
      if (
        typeof value === "number" &&
        (!Number.isFinite(value) || value < 0 || value > 10_000_000)
      )
        throw Error("Invalid numeric answer");
      return {
        questionId,
        value: typeof value === "number" && Object.is(value, -0) ? 0 : value,
      };
    })
    .sort((a, b) => a.questionId.localeCompare(b.questionId));
  const result: GuidedInput = {
    version: 1,
    answers,
    contact: {
      city: publicText(input.contact.city, 120, true),
      postalCode: publicText(input.contact.postalCode, 24, true).toUpperCase(),
      method: input.contact.method,
    },
    preferences: {
      dateFlexibility: input.preferences.dateFlexibility,
      frequency: input.preferences.frequency,
      frequencyNotes:
        publicText(input.preferences.frequencyNotes, 300) || undefined,
    },
    interests: [...new Set(input.interests)].sort(),
  };
  if (new TextEncoder().encode(JSON.stringify(result)).length > 20_000)
    throw Error("Request answers are too large");
  return result;
}
export function allowedInterests(category: Category): GuidedInput["interests"] {
  return [
    ...(["residential", "deep_clean", "str", "move_in_out", "custom"].includes(
      category,
    )
      ? (["laundry", "linens"] as const)
      : []),
    ...(["str", "commercial", "restocking", "custom"].includes(category)
      ? (["restocking"] as const)
      : []),
  ];
}
export function snapshotGuided(
  input: GuidedInput,
  category: Category,
  context: { phone?: string; requestedDate?: string },
): GuidedSnapshot {
  if (input.interests.some((x) => !allowedInterests(category).includes(x)))
    throw Error("Interest unavailable for this service");
  if (
    input.preferences.frequency !== "other" &&
    input.preferences.frequencyNotes
  )
    throw Error("Frequency details are not applicable");
  const applicable = applicableQuestions(category, input.answers);
  const byId = new Map(applicable.map((q) => [q.id, q]));
  const values = new Map(input.answers.map((a) => [a.questionId, a.value]));
  for (const q of applicable)
    if (q.required && !values.has(q.id))
      throw Error("Required request answer missing");
  for (const a of input.answers) {
    const q = byId.get(a.questionId);
    if (!q) throw Error("Answer is not applicable");
    if (a.value === null) {
      if (q.type !== "number") throw Error("Invalid unknown answer");
      continue;
    }
    if (q.type === "number") {
      if (
        typeof a.value !== "number" ||
        a.value > q.max! ||
        Math.abs(a.value / q.step! - Math.round(a.value / q.step!)) > 1e-6
      )
        throw Error("Invalid property quantity");
    } else if (
      typeof a.value !== "string" ||
      (q.required && !a.value) ||
      (q.type === "select" && !q.options?.some((o) => o.id === a.value))
    )
      throw Error("Invalid request option");
  }
  if (
    input.contact.method === "phone" &&
    (context.phone?.replace(/\D/g, "").length ?? 0) < 7
  )
    throw Error("Phone required for phone contact");
  if (
    (input.preferences.dateFlexibility === "preferred" &&
      !context.requestedDate) ||
    (input.preferences.dateFlexibility !== "preferred" && context.requestedDate)
  )
    throw Error("Preferred date does not match flexibility");
  if (
    input.preferences.frequency === "other" &&
    !input.preferences.frequencyNotes
  )
    throw Error("Describe requested frequency");
  if (
    input.preferences.frequency === "quarterly" &&
    !["commercial", "carpet", "custom"].includes(category)
  )
    throw Error("Frequency unavailable for this service");
  const number = (id: string) =>
    typeof values.get(id) === "number" ? (values.get(id) as number) : undefined;
  const area = number("areaSqFt"),
    baths = number("bathrooms");
  return {
    ...input,
    category,
    configurationVersion: 1,
    questions: applicable
      .filter((q) => values.has(q.id))
      .map((q) => ({
        id: q.id,
        label: q.label,
        unit: q.unit,
        options: q.options ?? [],
      })),
    propertyFacts: {
      source: "customer_reported",
      approximate: true,
      areaHundredths: area === undefined ? undefined : Math.round(area * 100),
      bedrooms: number("bedrooms"),
      bathHalves: baths === undefined ? undefined : Math.round(baths * 2),
      bedCount: number("bedCount"),
    },
  };
}
export const factFields = ["areaHundredths", "bedrooms", "bathHalves"] as const;
export const requestFactUse = v.object({
  requestId: v.id("clientRequests"),
  fields: v.array(v.union(...factFields.map((x) => v.literal(x)))),
});
export type RequestFactUse = Infer<typeof requestFactUse>;
/** Validated provenance, never authority to update property records or customer identity. */
export function validateRequestFactUse(
  use: RequestFactUse | undefined,
  request: { _id: string; guidedIntake?: GuidedSnapshot } | null,
  values: Partial<Record<(typeof factFields)[number], number | undefined>>,
) {
  if (!use) return;
  if (
    !request ||
    use.requestId !== request._id ||
    !request.guidedIntake ||
    use.fields.length > 3 ||
    new Set(use.fields).size !== use.fields.length
  )
    throw Error("Invalid customer fact source");
  for (const field of use.fields)
    if (
      request.guidedIntake.propertyFacts[field] === undefined ||
      request.guidedIntake.propertyFacts[field] !== values[field]
    )
      throw Error("Customer fact changed. Review before applying");
}

/** Ordinary edits retain provenance only for quantities that actually remain unchanged. */
export function retainedFactUse(
  use: RequestFactUse | undefined,
  before: Partial<Record<(typeof factFields)[number], number | undefined>>,
  after: Partial<Record<(typeof factFields)[number], number | undefined>>,
) {
  if (!use) return undefined;
  const fields = use.fields.filter((field) => before[field] === after[field]);
  return fields.length ? { ...use, fields } : undefined;
}
