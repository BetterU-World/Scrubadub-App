import { COMMERCIAL_FORM_TEMPLATE, MOVE_IN_OUT_FORM_TEMPLATE, POST_CONSTRUCTION_FORM_TEMPLATE } from "./constants";
import type { ChecklistEdit } from "./checklistDefinitionModel";

// Only reuse clearly scoped existing families. The generic guest-oriented template
// is not advertised as residential standard/deep/initial or as a complete STR library.
function starter(key: string, name: string, jobTypes: ChecklistEdit["applicability"]["jobTypes"],
  propertyTypes: ChecklistEdit["applicability"]["propertyTypes"], template: Array<{ section: string; items: string[] }>) {
  return {
    key, version: 1, content: {
      name, purpose: "execution" as const, applicability: { jobTypes, propertyTypes },
      sections: template.map(section => ({ key: null, label: section.section,
        tasks: section.items.map(label => ({ key: null, label, completionRequired: true, photoRequired: false, notesAllowed: true })),
      })),
    } satisfies ChecklistEdit,
  };
}
export const CHECKLIST_STARTERS = [
  starter("commercial-office-existing", "Office cleaning — existing SCRUB checklist", ["standard"], ["commercial", "office"], COMMERCIAL_FORM_TEMPLATE),
  starter("move-in-out-existing", "Move-in / move-out — existing SCRUB checklist", ["move_in_out"], ["residential", "vacation_rental"], MOVE_IN_OUT_FORM_TEMPLATE),
  starter("post-construction-existing", "Post-construction — existing SCRUB checklist", ["post_construction"], ["residential", "commercial", "vacation_rental", "office"], POST_CONSTRUCTION_FORM_TEMPLATE),
];
