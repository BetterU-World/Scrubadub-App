# My Site templates

The owner editor, saved preview and public client route share the template registry in `convex/lib/miniSiteTemplates.ts`. The schema, write mutation and public query return validator reuse the generated union in `convex/lib/miniSiteTemplateValidator.ts`. The change adds values to the existing field. Existing documents require no migration.

All templates use the same public content and preview adapters. Authorization, publication, media, exact-version document approvals, quote and hiring behavior continue through the existing paths. The Vercel route still produces the standard, escaped HTML and metadata as its fallback. The React renderer applies the template when the client loads.

Template A keeps the historical light default and B keeps the historical dark default. Signature starts light with a warm neutral palette. Impact starts dark with a high-contrast neutral palette. Serenity starts light with warm neutrals; Executive, Vibrant and Essential start light with shared neutral surfaces. Explicit theme and accent preferences override template defaults. Clearing appearance returns the site to its template default. The public-content component resolves presentation and passes one ordered section model through the shared components.

## Add another template

1. Add a stable ID, translation keys, theme default and layout in the registry. Extend the declared layout set and add the rendering branch or presentation component when the design requires a new structure.
2. Add the name and description in the English and Spanish catalogs and a representative layout thumbnail in the selector stylesheet. The selector enumerates the registry automatically.
3. Define light and dark neutrals as needed in the shared appearance token generator. Keep accent contrast calculations and preview links shared. Use the existing ordered sections and public adapters for business content.
4. Verify the generated Convex union now accepts the ID in the schema, mutation arguments and public query return. Test persistence, public rendering, editor preview, locale, legacy appearance and optional-content behavior. Update the release and rollback checks.

## Release and rollback

Automatic Vercel deployments are disabled for the V4 review branch. The rule matches that branch only, so it does not affect the production branch or change deployment protection.

After visual approval, deploy the widened Convex validator before enabling the new Vercel frontend. Confirm the hosted fallback function receives valid public data from the updated query. Use a designated QA site to switch among A–D, check unsaved preview isolation, save and publish, verify a service quote and hiring route in English and Spanish, open gallery media and an existing approved PDF, then unpublish and confirm public access ends. Check an existing A/B site and a missing slug. Where possible, use an existing authorized QA environment and fixture.

Once C or D is stored, keep the widened Convex schema and validators during rollback. Reverting to the old schema can fail validation for stored C/D rows. An older editor also cannot safely represent those selections. A frontend rollback should retain V4 ID support and can route C/D to a compatible presentation while keeping the stored IDs. Require an explicit owner-approved conversion before narrowing the validators.

## Founder design review

These full-page browser screenshots use the same fictional business, photographs, section order and accent. Desktop is 1440 px and mobile is 390 px. Images are generated fixture assets. In a full-page mobile capture, the bottom action bar appears at the bottom of the first viewport. It stays at the viewport edge during scrolling, and the footer can scroll completely clear of it.

| Template | Desktop light | Desktop dark | Mobile light | Mobile dark |
| --- | --- | --- | --- | --- |
| Signature | [View](my-site-v4-screenshots/signature-desktop-light.webp) | [View](my-site-v4-screenshots/signature-desktop-dark.webp) | [View](my-site-v4-screenshots/signature-mobile-light.webp) | [View](my-site-v4-screenshots/signature-mobile-dark.webp) |
| Impact | [View](my-site-v4-screenshots/impact-desktop-light.webp) | [View](my-site-v4-screenshots/impact-desktop-dark.webp) | [View](my-site-v4-screenshots/impact-mobile-light.webp) | [View](my-site-v4-screenshots/impact-mobile-dark.webp) |

## V5 collection

The same registry now includes E (Serenity), F (Executive), G (Vibrant) and H (Essential). All four use the existing designed hero/section markup with distinct responsive CSS compositions. They share the canonical services, informational sections, team, galleries, resources, quote and hiring handlers. No new operational components, data fields, media processing or generated files were introduced.

See [V5 review and release notes](my-site-v5-review.md) for structural differences, screenshots, validation, deployment order and rollback requirements. The V5 branch disables its automatic Vercel deployments.
