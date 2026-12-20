# Invoice creation workspace

## Owner flow

Open Invoices, choose Create invoice, select an individual cleaning, review the client and verified amount, then create a draft. The existing invoice detail handles review, issuance and explicit delivery. The workspace initially shows all invoice statuses and the job picker initially shows ready work.

Needs attention includes approval, missing or inactive clients, price and agreement work, add-on confirmation, no-charge decisions, existing invoices, commercial work and restricted or inconsistent evidence. Pricing resolution uses ServicePricingPanel. Drafts use ResidentialInvoicePanel and createFromJob. An existing invoice opens through the existing detail page. No invoice is issued or sent automatically.

The commercial option selects an account and mounts CommercialInvoiceCard. Its existing period selection and generateFromJobs behavior remain authoritative. A commercial job handoff preselects its account.

## Backend and permissions

queries/invoiceCandidates.ts adds read-only list, get and accounts endpoints. Each requires a verified owner or manager with canManageInvoices. Search reads at most 25 company-scoped jobs per requested page using existing indexes and the standard Convex pagination contract. Date limits narrow the indexed range. Search and Ready/Needs attention can yield empty pages while more history remains. The UI explicitly offers Load more and never claims that an empty partial page is the entire history.

Summaries reuse resolveJobInvoiceablePricing and requireJobFinancialSettlement. Shared recipient copies and inconsistent sharing evidence require job review. The candidate read never edits the job, relationship, price or invoice. createFromJob independently checks permissions, settlement, canonical client, approval, consent, add-ons and invoice duplicates.

Invoice-only managers may create a draft and use commercial billing. Pricing and client editing still require their existing additional capabilities. Job and client review links include a return to the selected cleaning in invoice creation. The new route renders a permission denial for unauthorized direct navigation.

## Release

Deploy the additive Convex query module before the frontend. No schema, index or migration change is required. The previous frontend remains compatible. Do not run the root build script for frontend-only validation because it can deploy Convex. Use npm run build -w packages/frontend.

No Stripe, guest access, payment attempt, invoice mutation or email infrastructure changes are part of this work.

## Phase 3C

A missing-client selection deliberately offers no repair. A future job-only association operation can be surfaced in that selected-cleaning panel after server eligibility and owner evidence checks. It must preserve existing property associations, historical execution, accepted pricing, invoice history and visibility boundaries. Standalone invoicing remains a separate product decision.
