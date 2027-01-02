import {
  normalizeGuided,
  snapshotGuided,
  type Category,
  type GuidedInput,
} from "../../../convex/lib/guidedIntake";
export const services = [
  {
    id: "service-home",
    name: "Home cleaning",
    category: "residential",
    icon: "home",
    description: "Thoughtful, consistent care for your home.",
  },
  {
    id: "service-deep",
    name: "Deep cleaning",
    category: "deep_clean",
    icon: "sparkles",
    description: "Detailed care for spaces that need extra attention.",
  },
  {
    id: "service-str",
    name: "Guest turnover",
    category: "str",
    icon: "key",
    description: "Help preparing your property for the next guests.",
  },
  {
    id: "service-commercial",
    name: "Workplace cleaning",
    category: "commercial",
    icon: "building",
    description: "A fresh and welcoming place for your team.",
  },
] as const;
export function reportedInput(category: Category = "residential"): GuidedInput {
  const answers: GuidedInput["answers"] = [
    { questionId: "scope", value: "Please focus on the living spaces." },
  ];
  if (["residential", "deep_clean", "str", "move_in_out"].includes(category))
    answers.push(
      { questionId: "propertyType", value: "house" },
      { questionId: "bedrooms", value: 2 },
      { questionId: "bathrooms", value: 1.5 },
    );
  if (category === "commercial")
    answers.push({ questionId: "facilityType", value: "office" });
  if (
    [
      "residential",
      "deep_clean",
      "str",
      "move_in_out",
      "commercial",
      "carpet",
    ].includes(category)
  )
    answers.push({ questionId: "areaSqFt", value: 1200 });
  if (category === "str")
    answers.push(
      { questionId: "bedCount", value: 4 },
      { questionId: "laundryRequirement", value: "needed" },
      { questionId: "laundryLocation", value: "on_site" },
    );
  return {
    version: 1,
    answers,
    contact: { city: "Harbor City", postalCode: "12345", method: "email" },
    preferences: { dateFlexibility: "flexible", frequency: "every_four_weeks" },
    interests: [],
  };
}
export const reported = snapshotGuided(
  normalizeGuided(reportedInput()),
  "residential",
  {},
);
export const workRow: any = {
  archived: false,
  requestId: "local-request",
  reportedRequestId: "local-request",
  reportedIntake: reported,
  estimateId: "local-estimate",
  estimateRevision: 1,
  walkthroughId: "local-walkthrough",
  walkthroughRevision: 1,
  estimate: {
    input: {
      strategy: "flat",
      cadence: "one_time",
      baseCents: 18000,
      areaHundredths: 150000,
      bedrooms: 3,
      bathHalves: 4,
    },
    context: { quoteBasis: "one_time" },
  },
  observations: {
    title: "Home visit",
    scopeNotes: "Owner-entered scope",
    squareFootage: 1500,
    bedrooms: 3,
    bathrooms: 2,
  },
  facts: {
    areaHundredths: { value: 150000, source: "property" },
    bedrooms: { value: 3, source: "walkthrough" },
    bathHalves: { value: 4, source: "property" },
  },
};
