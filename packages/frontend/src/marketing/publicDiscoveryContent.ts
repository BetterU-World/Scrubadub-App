import type { CapabilityId, IndustryId } from "./publicDiscoveryRoutes";

type Entries = readonly (readonly [string, string])[];

interface EditorialPage {
  title: string;
  description: string;
  headline: string;
  problem: string;
  workflow: Entries;
  example: { title: string; fields: Entries };
  faqs: Entries;
}

export const capabilityPages = {
  "company-microsites": {
    title: "Company microsites for cleaning businesses",
    description: "Publish a branded SCRUB microsite with service information, eligible add-ons, and a way for prospective cleaning clients to send an inquiry.",
    headline: "Give your cleaning business a professional front door.",
    problem: "Prospective clients need to know where you work, what you clean, and how to ask for a quote. If those details live across social posts and messages, your next conversation starts with the same questions every time.",
    workflow: [
      ["Make the basics easy to find", "Choose a SCRUB template, add your business identity and service area, and arrange the supported sections that describe your work."],
      ["Make inquiries actionable", "Display the public add-ons you offer. A visitor can send a service inquiry for your business to review and follow up on in SCRUB."],
      ["Carry the conversation forward", "Clarify the scope and choose the next step from the request. An inquiry is the start of a conversation, before any service is confirmed."],
    ],
    example: { title: "BrightSide Cleaning Co. microsite", fields: [["Service area", "Asheville and nearby communities"], ["Public service", "Vacation rental turnover"], ["Optional add-on", "Inside oven cleaning"], ["Service inquiry", "Riverstone Retreat · New inquiry"]] },
    faqs: [
      ["What can I customize on a SCRUB company site?", "Use SCRUB templates and the supported content and appearance settings to present your business. The editor is designed around cleaning company sites and supported sections."],
      ["Does a service inquiry book a cleaning?", "Your business reviews the inquiry and decides how to scope, quote, or schedule the work."],
    ],
  },
  "sales-and-proposals": {
    title: "Cleaning sales, proposals and service agreements",
    description: "Review cleaning inquiries, scope work in walkthroughs, issue proposals and manage separate service agreement and scheduling decisions in SCRUB.",
    headline: "Turn interest into a clear service relationship.",
    problem: "The details that shape a quote often surface after the first message. An extra bedroom, a restricted entry time, or an optional deep-clean task needs to make it into the scope the client actually sees.",
    workflow: [
      ["Bring the request into focus", "Review incoming requests in the lead workflow. Use a walkthrough when you need to document property needs and clarify what service will cover."],
      ["Issue a proposal for a decision", "Prepare the scope and pricing, including applicable add-ons, and send the proposal for client review. Follow the status of the issued proposal."],
      ["Handle the agreement and scheduling", "Where applicable, prepare and issue a separate agreement for signing or record the supported offline signing step. Confirm the service schedule through the appropriate workflow."],
    ],
    example: { title: "Riverstone Retreat turnover proposal", fields: [["Client", "Sarah Johnson"], ["Service", "Recurring turnover cleaning"], ["Proposal decision", "Accepted"], ["Next business decision", "Prepare the service agreement"]] },
    faqs: [
      ["Can a proposal include optional services?", "Supported proposal workflows can include add-ons. Review the items, price, and issued version before relying on a client decision."],
      ["Does accepting a proposal also sign the agreement?", "Acceptance applies to the proposal. Agreement issuance, signing, and service scheduling are separate workflow decisions."],
    ],
  },
  "scheduling-and-jobs": {
    title: "Cleaning scheduling, calendar sync and job assignments",
    description: "Organize recurring and one-time cleaning jobs, review worker availability and assignment status, and manage eligible iCal turnover workflows.",
    headline: "Keep the right work organized for the right people.",
    problem: "A date on a calendar is only part of the plan. A cleaner also needs a clear assignment, the right property instructions, and a way to report what happened on the job.",
    workflow: [
      ["Plan the service", "Create a one-time job or use a supported recurring workflow. Check the calendar and worker availability when deciding who should take the assignment."],
      ["Review rental calendar events", "Bring in a supported iCal feed. Review the imported event before confirming it represents a guest stay. Eligible owner-confirmed events can generate jobs when automation is enabled."],
      ["Follow the work through", "Assign an available worker, then review the job status and any submitted work. Imported rental jobs still need a cleaner assignment."],
    ],
    example: { title: "Riverstone Retreat turnover", fields: [["Calendar evidence", "iCal guest event reviewed"], ["Job", "Scheduled turnover"], ["Assigned cleaner", "Elena"], ["Instructions", "Property checklist ready"]] },
    faqs: [
      ["Is iCal sync a direct PMS integration?", "Calendar evidence comes from supported iCal feeds. This workflow does not connect directly to a property management system API."],
      ["Does every event create a job?", "Job creation requires an eligible event, an owner-confirmed guest classification, and enabled automation. The cleaning business still assigns the worker."],
    ],
  },
  "property-management": {
    title: "Property profiles and inventory standards for cleaning",
    description: "Record property access instructions, amenities, bedroom and linen information, inventory standards and service history in SCRUB.",
    headline: "Keep the details that make each property different.",
    problem: "A turnover at one home can require a different linen setup, access plan, and supply count from the next. Repeating the instructions by text makes them hard to keep current and easy to miss.",
    workflow: [
      ["Record property-specific instructions", "Keep access instructions, amenities, and cleaning requirements on the property. Where the property type supports it, record bedroom information and linen or supply counts."],
      ["Document the expected stock", "Use inventory items, expected quantities, and reusable templates to tell the team what should be on hand. Record the facts your team checks during service."],
      ["Review the history alongside future work", "Authorized users can review jobs and issues in property history. Use that context when scheduling the next visit or updating its instructions."],
    ],
    example: { title: "Riverstone Retreat property profile", fields: [["Property type", "Short-term rental"], ["Arrival", "Review entry instructions on the job"], ["Bedroom setup", "Linen counts recorded"], ["Inventory", "Expected supplies listed"]] },
    faqs: [
      ["Does SCRUB order replacement supplies for me?", "Inventory records and templates describe expected stock and support tracking. Replenishment is handled by your business."],
      ["Can anyone see the access instructions?", "Access depends on role and scope. The worker experience gives assigned workers the job context they are allowed to see."],
    ],
  },
  "worker-portal": {
    title: "Worker portal for assigned cleaning jobs",
    description: "Give cleaners access to assigned jobs, permitted property instructions, availability, timers, checklists, photos and eligible payment records.",
    headline: "Give your cleaners clarity before they arrive.",
    problem: "A cleaner should know where to go, how to access a property, and what evidence to submit before they start. Scattered messages make the job harder to hand over.",
    workflow: [
      ["Before the job", "Check the assigned work and schedule, manage availability, and review the instructions visible for the property and assignment."],
      ["During the job", "Use the supported job timer and work through the checklist. Check evidence requirements and add photos when the job calls for them."],
      ["After the job", "Submit the work for review and check eligible payment records through the worker account. The cleaning business handles approvals and compensation separately."],
    ],
    example: { title: "Elena’s Riverstone assignment", fields: [["Schedule", "Turnover cleaning"], ["Access", "Instructions available on assigned job"], ["Checklist", "Kitchen, bedrooms and bathrooms"], ["Submission", "Photos attached for this job"]] },
    faqs: [
      ["Can a worker see every location on the account?", "Workers see jobs and records available to their role and assignment. Company-wide property and financial access stays subject to its own permissions."],
      ["Does every job require photos?", "Evidence requirements depend on the job and checklist. The worker can see the requirements for work assigned to them."],
    ],
  },
  "quality-management": {
    title: "Cleaning quality review, checklists and approvals",
    description: "Set cleaning expectations, review submitted checklists and photos, handle red flags, and request rework or approve with the right permissions.",
    headline: "Protect the standards your reputation depends on.",
    problem: "A job marked finished tells you it was submitted. Reviewing the checklist and available evidence is how a team decides whether it is ready to approve or needs another look.",
    workflow: [
      ["Set a clear standard", "Define a checklist and any applicable evidence requirements before work starts. Tell the worker what to record and what to flag."],
      ["Review what was submitted", "Authorized reviewers can read checklist responses, look at supplied photos, and follow up on flags or concerns that need attention."],
      ["Decide what happens next", "Request rework with specific instructions, or approve completed work when it meets your standards. Permission and job status govern those actions."],
    ],
    example: { title: "Riverstone service review", fields: [["Submission", "Turnover checklist and photos"], ["Reviewer", "Authorized operations reviewer"], ["Follow-up", "Check items flagged by the team"], ["Decision", "Approved after review"]] },
    faqs: [
      ["Does SCRUB inspect the cleaning automatically?", "SCRUB organizes the standards and evidence. The cleaning business reviews the work and makes the approval or rework decision."],
      ["Who can request rework?", "An authorized reviewer can request rework on eligible submitted jobs. The manager’s permissions and job access determine whether the action is available."],
    ],
  },
  "client-portal": {
    title: "Client portal for cleaning services and requests",
    description: "Give signed-in cleaning clients access to services, requests, locations, shared documents, eligible invoices and account information.",
    headline: "Give clients a clearer view of the relationship.",
    problem: "Recurring cleaning brings routine questions about the next visit, a request to change the schedule, or a document the client needs again. Your team needs a way to keep that conversation tied to the right relationship.",
    workflow: [
      ["Give clients a place to check", "Clients can sign in to review their available services, scheduled work, locations, and account details when their relationship supports access."],
      ["Keep requests distinct from bookings", "An eligible client can submit a request and review its progress. The cleaning business confirms the schedule through its own workflow."],
      ["Share the right records", "Clients can see documents and eligible invoices made available to their relationship. Confidential or unissued records stay subject to their existing controls."],
    ],
    example: { title: "Sarah’s client portal", fields: [["Service location", "Riverstone Retreat"], ["Upcoming service", "Turnover cleaning"], ["Service request", "Schedule update · Under review"], ["Documents", "Shared records available"]] },
    faqs: [
      ["Can a client confirm their own cleaning date?", "Clients can send requests and see status. A requested time becomes confirmed through the cleaning business’s scheduling workflow."],
      ["Can clients see every invoice and proposal?", "Visibility depends on the relationship, invoice eligibility, and whether the business issued or shared the record."],
    ],
  },
  "team-and-manager-management": {
    title: "Cleaning team management and manager permissions",
    description: "Organize cleaning workers and teams, delegate supported scheduling or review responsibilities, and retain owner-only controls in SCRUB.",
    headline: "Delegate responsibilities, not ownership.",
    problem: "The person covering the schedule may need to assign tomorrow’s jobs but have no reason to see the company’s financial records. Delegation works when it matches the actual responsibility.",
    workflow: [
      ["Organize the people doing the work", "Maintain worker and team records so assignments have clear ownership. Set up each worker for the work and locations they need to access."],
      ["Match access to responsibility", "Grant supported manager permissions for areas such as scheduling or work review. Assignment scope still matters when deciding which jobs a manager can see."],
      ["Keep owner responsibilities distinct", "The owner retains owner-only controls. Financial visibility and invoice management depend on their own permissions, independent of operational responsibilities."],
    ],
    example: { title: "BrightSide scheduling responsibility", fields: [["Responsibility", "Coordinate the turnover schedule"], ["Scope", "Permitted jobs and assignments"], ["Work review", "Requires its own authorization"], ["Owner controls", "Retained by the owner"]] },
    faqs: [
      ["Does a manager get access to every job?", "Job access depends on assignment and permissions. A scheduling responsibility is separate from permission to review other jobs or manage money."],
      ["Can I delegate operational review?", "An eligible manager can review, approve or request rework where their permissions and the job status allow it."],
    ],
  },
  "financial-operations": {
    title: "Cleaning invoices, payments and worker compensation",
    description: "Manage eligible cleaning invoices and online collection, while separately tracking worker compensation, outside payments and partner settlements.",
    headline: "Keep the work and the money connected.",
    problem: "An approved job, an invoice paid by a client, and compensation owed to a worker are different records. If you track them as one milestone, it is easy to lose sight of what still needs attention.",
    workflow: [
      ["Review what the client owes", "Create or manage invoices in eligible workflows. Online collection relies on an eligible invoice and the company’s connected payment account."],
      ["Review what the company owes", "Use the applicable worker compensation or partner settlement workflow to review obligations. A customer’s invoice does not settle these records."],
      ["Record how obligations were settled", "Authorized owners can record eligible payments made outside SCRUB. The ledger entry reflects the owner’s declaration and is separate from payment collection."],
    ],
    example: { title: "Riverstone turnover financial records", fields: [["Customer invoice", "Payment received"], ["Worker compensation", "Reviewed separately"], ["Outside payment", "Recorded only if made and declared"], ["Account", "BrightSide Cleaning Co."]] },
    faqs: [
      ["Does invoice payment pay the worker automatically?", "Client invoice collection and worker compensation are separate workflows. The owner reviews and handles applicable compensation independently."],
      ["Does recording an outside payment move money?", "It records the owner’s declaration in the applicable ledger. Recording it does not execute or independently verify a transfer."],
    ],
  },
  "analytics-and-reporting": {
    title: "Cleaning business analytics and reporting",
    description: "Review recorded completion, rework, red flag and worker activity with operational summaries and separate financial visibility in SCRUB.",
    headline: "Understand what is happening across your operation.",
    problem: "When you review the week, you need to distinguish work that was approved from work still in review and see where issues recur. Familiar counts are more useful when you know what went into them.",
    workflow: [
      ["Start with completed work", "The operational summary counts approved jobs across today, seven days, and thirty days. Use those periods to review the activity recorded in SCRUB."],
      ["Review exceptions in context", "Look at recorded rework, red flags, and worker or property activity. Open the relevant job or property records when you need to understand why an issue happened."],
      ["Check financial summaries separately", "Review available income and outgoing records through Financials when your permissions allow it. Reporting reflects the data and limits of the applicable view."],
    ],
    example: { title: "BrightSide operations summary", fields: [["Completed work", "Approved jobs by period"], ["Quality activity", "Recorded rework and red flags"], ["Team activity", "Completed assignments"], ["Financial visibility", "Separate authorized view"]] },
    faqs: [
      ["What counts as completed in the operational summary?", "The current operational summary counts approved jobs. Submitted jobs can still be awaiting review."],
      ["Does reporting predict future demand or profitability?", "Reports summarize activity recorded in SCRUB. Use those records alongside your own judgment when planning capacity or reviewing financial results."],
    ],
  },
} satisfies Record<CapabilityId, EditorialPage>;

interface SolutionPage extends EditorialPage {
  audience: string;
  capabilities: readonly CapabilityId[];
  showcase: CapabilityId;
  qualification: string;
}

export const solutionPages = {
  "residential-cleaning": {
    title: "Residential cleaning business software",
    description: "Organize recurring house cleaning services, proposals, home instructions, team assignments and client communication with SCRUB.",
    headline: "Make every return visit feel familiar.",
    audience: "For independent house cleaners and residential cleaning teams managing repeat visits and changing client needs.",
    problem: "A weekly client may change their preferred time, request an oven clean, or give you new access instructions. When a different cleaner takes the visit, those details still need to make it to the job.",
    workflow: [
      ["Agree on the work before the first visit", "Review the request, define the service scope and applicable add-ons in the proposal, then confirm scheduling through your existing workflow."],
      ["Keep the home’s instructions with the assignment", "Record access and cleaning expectations where the worker can find the permitted details. Use checklists to give each visit a repeatable standard."],
      ["Give the client a clear place to ask", "The client can submit eligible requests and check shared records or upcoming services. The owner or scheduler confirms changes before they become scheduled work."],
    ],
    example: { title: "Linden House recurring clean", fields: [["Owner", "Confirm the recurring scope and optional oven clean"], ["Worker", "Review home instructions and submit the visit checklist"], ["Client", "Check upcoming service and request a date change"]] },
    qualification: "The owner can organize their own work or give the team supported assignments. Worker counts, roles, billing, and client access depend on the account, plan, and relationship.",
    faqs: [["Can an independent cleaner use SCRUB?", "The Solo plan is designed for an owner completing their own cleans. You can organize properties, scheduled work, and quality standards before you add a team."], ["Can clients request a different time?", "Eligible signed-in clients can request changes. The cleaning business reviews the request and confirms the schedule."]],
    capabilities: ["sales-and-proposals", "scheduling-and-jobs", "quality-management", "client-portal"],
    showcase: "client-portal",
  },
  "short-term-rental-cleaning": {
    title: "Short-term rental and vacation rental cleaning software",
    description: "Coordinate rental turnovers using iCal event review, property instructions, inventory standards, worker checklists and quality evidence.",
    headline: "Know what each turnover needs before the next guest.",
    audience: "For cleaning businesses that service vacation rentals, often with different arrival windows, linen setups, and supply standards at every property.",
    problem: "A feed can tell you when an event appears. It cannot tell Elena how many bed sets to stage or which issue BrightSide needs to address before the next guest.",
    workflow: [
      ["Review the calendar evidence", "Connect a supported iCal feed and review imported events. An owner-confirmed guest event can generate an eligible job when automation is enabled."],
      ["Prepare the property and send the assignment", "Confirm the turnover time and cleaner assignment. Give the assigned worker property instructions, linen and inventory standards, and the relevant checklist."],
      ["Review the evidence before closing the work", "Review submitted photos where required and follow up on red flags or rework. Keep supply gaps and access changes visible for the next service."],
    ],
    example: { title: "Riverstone Retreat turnover", fields: [["Owner", "Review the guest event and assign Elena"], ["Worker", "Check linens and supplies and submit required evidence"], ["Client", "Review available service updates through the relationship"]] },
    qualification: "Calendar import uses iCal rather than direct PMS APIs. Guest classification, automation settings, and assignment are distinct. Inventory records support tracking and expected stock. Your business handles replenishment.",
    faqs: [["Can I connect a vacation rental calendar?", "Use a supported iCal feed. Job generation depends on event eligibility, owner-confirmed guest classification, and enabled automation."], ["Does importing a reservation guarantee a same-day clean?", "Calendar evidence supports planning. Your business still confirms capacity, schedules the work, and assigns an appropriate cleaner."]],
    capabilities: ["scheduling-and-jobs", "property-management", "worker-portal", "quality-management"],
    showcase: "scheduling-and-jobs",
  },
  "commercial-cleaning": {
    title: "Commercial cleaning software for service accounts",
    description: "Manage commercial cleaning accounts, service locations, approved recurring schedules, team assignments, agreements and eligible invoices.",
    headline: "Keep commercial commitments clear across every site.",
    audience: "For commercial cleaning businesses coordinating ongoing service, supervisors, and billing across multiple locations.",
    problem: "An account can have multiple locations, different scopes, and a separate person approving invoices. Crews need clear job instructions while managers need visibility into the work they oversee.",
    workflow: [
      ["Define the account and service scope", "Organize commercial account details and service locations. Track the applicable proposal and issue a separate service agreement where the workflow calls for one."],
      ["Set up service where it happens", "Configure the supported recurring schedules for eligible locations. Review generated work and team assignments, and delegate operational review where permissions allow."],
      ["Review and invoice the eligible work", "Check submissions and follow up on exceptions through authorized reviewers. Manage commercial invoices and their visibility through the applicable billing workflow."],
    ],
    example: { title: "BrightSide commercial service account", fields: [["Owner", "Review location schedules and agreement scope"], ["Worker", "Follow the assigned site checklist and provide required evidence"], ["Client", "Access eligible issued invoices and shared records"]] },
    qualification: "Account and schedule status affect generation. Invoicing and online collection depend on workflow eligibility and payment-account readiness. Your own agreement controls service commitments.",
    faqs: [["Can one account have several service locations?", "Yes. Supported commercial account workflows organize service locations and schedules associated with the account."], ["Does an agreement immediately generate jobs or issue invoices?", "Agreement, scheduling, generation, and invoice issuance each have their own status or eligibility rules. Review each workflow before relying on the next step."]],
    capabilities: ["sales-and-proposals", "scheduling-and-jobs", "team-and-manager-management", "financial-operations", "analytics-and-reporting"],
    showcase: "financial-operations",
  },
} satisfies Record<IndustryId, SolutionPage>;

export const platformOverview = {
  title: "The SCRUB platform for cleaning businesses",
  description: "Explore the ten parts of SCRUB, from company microsites and proposals to cleaning operations, client relationships and financial records.",
  headline: "The business behind every job.",
};

export const solutionsOverview = {
  title: "SCRUB solutions for cleaning businesses",
  description: "Explore SCRUB for residential cleaning, short-term rental turnovers, and commercial cleaning accounts and service locations.",
  headline: "Different services. One connected operation.",
};
