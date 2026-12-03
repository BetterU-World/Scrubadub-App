import { pdfPublicationPolicyV2 } from "./_pdfPublicationPolicyV2.js";
import { pdfC2paProfile } from "./_pdfC2paProfile.js";

// V1 and V2 remain byte-for-byte unchanged. Only a validated, private
// inspection view can exempt the exact C2PA objects from the V2 attachment ban.
export const pdfPublicationPolicyV3 = pdfPublicationPolicyV2.replace("\ntry:\n", () => `${pdfC2paProfile}
def validate_objects(document):
    try:
        validate_business_objects(c2pa_view(document))
    except ImportError:
        unavailable()

try:
`);
