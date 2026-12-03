import { pdfPublicationPolicy } from "./_pdfPublicationPolicy.js";
import { pdfSemanticValidation } from "./_pdfSemanticValidation.js";

// Preserve the exact V1 parser process, header/trailer, timeout and memory guards.
// Replace only the semantic graph validator; V1 remains available unchanged.
export const pdfPublicationPolicyV2 = pdfPublicationPolicy.replace("\ntry:\n", () => `${pdfSemanticValidation}\nvalidate_objects = validate_business_objects\n\ntry:\n`);
