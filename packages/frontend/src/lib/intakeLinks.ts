export const INTAKE_ORIGIN = "https://scrubscrubscrub.com";
export function intakeLinks(token: string | null, slug: string | null) {
  return { request: token ? INTAKE_ORIGIN + "/r/" + token : null,
    application: slug ? INTAKE_ORIGIN + "/" + slug + "/cleaner" : null,
    website: slug ? INTAKE_ORIGIN + "/" + slug : null };
}
