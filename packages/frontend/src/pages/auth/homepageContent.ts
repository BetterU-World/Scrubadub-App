import { brightSideMarketingFixture as story } from "../../components/marketing/product-proof/MarketingProductCompositions";
import { industrySolutions, type PublicCapability } from "../../marketing/productRegistry";

export const positioning = "The operating system for modern cleaning businesses.";
export const tagline = "cleaning problems. solved.";
export const trialPath = "/get-started";
export const showcasePath = "/showcase";

export const pillars = [
  ["Look professional.", "Build trust before the first clean."],
  ["Price confidently.", "Communicate the value of your work."],
  ["Establish your standards.", "Define what great service looks like."],
  ["Deliver consistently.", "Make great service repeatable."],
  ["Maintain quality.", "Protect the reputation you've earned."],
  ["Scale your operations.", "Grow without losing what makes you great."],
] as const;

type CapabilityId = PublicCapability["id"];

export const journeyStages = [
  {
    id: "attract", label: "Attract", workspace: "Company microsite", pillar: pillars[0][0],
    narrative: `${story.clientName} finds ${story.companyName}, explores its services, and sends an inquiry about cleaning her vacation rental.`,
    title: "New service inquiry", detail: `${story.clientName} · ${story.primaryProperty}`, status: "New inquiry",
    fields: [["Service", "Short-term rental turnover"], ["Source", "Company website"]],
    capabilities: ["Branded company microsites", "Public service information", "Service inquiries"],
    cta: "Explore company websites", destination: "company-microsites",
  },
  {
    id: "convert", label: "Convert", workspace: "Owner workspace", pillar: pillars[1][0],
    narrative: "BrightSide reviews Sarah’s inquiry, scopes the turnover, and sends a proposal with clear service expectations. The service agreement is a separate step.",
    title: "Turnover service proposal", detail: `${story.primaryProperty} · Recurring service`, status: "Accepted",
    fields: [["Prepared for", story.clientName], ["Scope", "Turnover cleaning"]],
    capabilities: ["Lead pipeline", "Walkthroughs", "Proposals", "Service agreements"],
    cta: "Explore sales workflows", destination: "sales-and-proposals",
  },
  {
    id: "organize", label: "Organize", workspace: "Operations workspace", pillar: pillars[2][0],
    narrative: `BrightSide records the property’s requirements, sets the cleaning instructions, schedules the turnover, and assigns ${story.workerName}.`,
    title: `${story.primaryProperty} turnover`, detail: `${story.workerName} assigned · Property instructions ready`, status: "Scheduled",
    fields: [["Assignment", story.workerName], ["Job checklist", "Turnover standards"]],
    capabilities: ["Property profiles", "Cleaning checklists", "Scheduling", "Worker assignments"],
    cta: "Explore operations", destination: "scheduling-and-jobs",
  },
  {
    id: "deliver", label: "Deliver", workspace: "Worker portal", pillar: pillars[3][0],
    narrative: `${story.workerName} opens her assignment, follows the property instructions, and submits the completed checklist and the photos required for this job.`,
    title: "Turnover cleaning checklist", detail: `Kitchen · Bedrooms · Bathrooms`, status: "Submitted",
    fields: [["Checklist", "Kitchen, bedrooms and bathrooms complete"], ["Job evidence", "Photos attached for review"]],
    capabilities: ["Worker portal", "Job timers", "Checklists", "Photo documentation"],
    cta: "Explore worker portal", destination: "worker-portal",
  },
  {
    id: "verify", label: "Verify", workspace: "Quality review", pillar: pillars[4][0],
    narrative: `BrightSide reviews ${story.workerName}’s submission, checks the available photos, and addresses any issues that need attention before approving the service.`,
    title: "Completed service review", detail: "Checklist and photo documentation", status: "Approved",
    fields: [["Submission", "Checklist and photos reviewed"], ["Decision", "Approved by BrightSide"]],
    capabilities: ["Photo review", "Red flags", "Rework workflows", "Job approvals"],
    cta: "Explore quality management", destination: "quality-management",
  },
  {
    id: "get-paid", label: "Get paid", workspace: "Financial operations", pillar: "Connected business operations",
    narrative: "BrightSide manages Sarah’s invoice and tracks worker compensation separately. Paid is the example invoice’s completed state after payment.",
    title: `${story.primaryProperty} invoice`, detail: "Completed turnover service", status: "Paid",
    fields: [["Customer invoice", "Payment received"], ["Worker compensation", "Tracked separately"]],
    capabilities: ["Client invoices", "Eligible payment collection", "Worker compensation", "Financial records"],
    cta: "Explore financial operations", destination: "financial-operations",
  },
  {
    id: "grow", label: "Grow", workspace: "Owner and client experiences", pillar: pillars[5][0],
    narrative: "Sarah can see her services and shared documents in the client portal. BrightSide keeps the recurring work organized and delegates supported responsibilities as it grows.",
    title: story.clientName, detail: "Active client · Recurring turnover services", status: "Active",
    fields: [["Upcoming service", story.primaryProperty], ["Client documents", "Shared documents available"]],
    capabilities: ["Client portal", "Recurring services", "Manager permissions", "Analytics"],
    cta: "Explore client experience", destination: "client-portal",
  },
] as const satisfies readonly {
  id: string; label: string; workspace: string; pillar: string; narrative: string;
  title: string; detail: string; status: string; fields: readonly (readonly [string, string])[];
  capabilities: readonly string[]; cta: string; destination: CapabilityId;
}[];

export const capabilityStories = [
  {
    id: "company-microsites", title: "A professional front door for your business.",
    copy: "Publish a branded company microsite using SCRUB templates. Show your services and eligible public add-ons, and give prospective clients a way to send an inquiry.",
    cta: "Explore company websites",
  },
  {
    id: "client-portal", title: "Your clients are more than a phone number.",
    copy: "Keep service locations and client relationships connected. In the client portal, signed-in clients can submit requests, see upcoming services, and access the documents and eligible invoices you share with them.",
    cta: "Explore client experience",
  },
  {
    id: "property-management", title: "Keep property knowledge where it belongs.",
    copy: "Record access details, cleaning instructions, amenities, and expected supplies in property profiles. Keep that context close to the work and review the property’s job history.",
    cta: "Explore properties",
  },
  {
    id: "quality-management", title: "Make quality part of the process.",
    copy: "Set clear checklists and gather job photos where required. Authorized reviewers can investigate red flags, request rework, and approve completed work.",
    cta: "Explore quality management",
  },
  {
    id: "team-and-manager-management", title: "Delegate responsibilities, not ownership.",
    copy: "Organize your team and give managers the permissions they need for assigned responsibilities such as scheduling or work review. Owners retain control of owner-only settings and financial access.",
    cta: "Explore team management",
  },
  {
    id: "financial-operations", title: "Connect the work to the money.",
    copy: "Manage customer invoices and collect eligible payments with a connected payment account. Review worker compensation and partner settlements separately, including recording payments made outside SCRUB, where available.",
    cta: "Explore financial operations",
  },
] as const satisfies readonly { id: CapabilityId; title: string; copy: string; cta: string }[];

export const supportingCapabilities = [
  "iCal calendar synchronization", "Recurring services", "Proposals and service agreements",
  "Worker availability", "Accepted partner job sharing", "English and Spanish app support",
  "Property inventory tracking", "Business analytics", "Custom checklists", "Eligible online invoice payments",
] as const;

export const industries = [
  [industrySolutions["residential-cleaning"], "Build dependable recurring service relationships through organized schedules, clear client expectations, proposals, add-ons, and consistent service standards."],
  [industrySolutions["short-term-rental-cleaning"], "Get ready for the next guest with iCal calendar synchronization, property instructions, inventory standards, turnover coordination, and quality documentation."],
  [industrySolutions["commercial-cleaning"], "Manage service commitments across accounts and locations through recurring work, agreements, team assignments, and delegated oversight."],
] as const;

export const growthStages = [
  ["Working independently", "Establish professional foundations, organize client relationships, and set service expectations from the beginning."],
  ["Building your first team", "Give workers clear assignments, documented standards, and the information they need to deliver dependable service."],
  ["Running an established operation", "Delegate responsibilities, keep track of what’s happening, and protect your standards across a growing operation."],
] as const;

export const faqs = [
  ["What is SCRUB?", "SCRUB is a cleaning business management platform that connects sales, scheduling, properties, teams, quality oversight, client relationships, and financial operations."],
  ["What types of cleaning businesses is SCRUB designed for?", "SCRUB is built for residential, short-term rental, and commercial cleaning businesses."],
  ["Does SCRUB provide a website for my cleaning business?", "Yes. Eligible businesses can publish a SCRUB-hosted company microsite using a template. You can describe your services, show eligible public add-ons, and collect inquiries."],
  ["Does SCRUB have a client portal?", "Yes. Signed-in clients can see available services and locations, submit requests, and access the documents and eligible invoices your business makes available to them."],
  ["Can SCRUB help manage Airbnb and vacation rental turnovers?", "Yes. Connect a supported iCal feed to review rental events. Eligible events can generate cleaning jobs after the owner confirms the guest classification and enables automation. Your team still assigns the cleaner."],
  ["How do cleaners use SCRUB?", "Cleaners can see their assigned jobs, check property instructions, track time, and submit checklists and photos when required for the job."],
  ["Can I delegate responsibilities to managers?", "Yes. Managers can perform supported tasks, such as scheduling or reviewing submitted work, within their assigned permissions. Owner-only controls stay with the owner."],
  ["Does SCRUB support English and Spanish?", "The SCRUB app includes English and Spanish language options. Translation coverage varies by screen, and this homepage is in English."],
  ["Is SCRUB suitable for independent cleaning professionals?", "Yes. The Solo plan is designed for an owner doing their own cleans who wants to organize jobs, property information, and service standards."],
  ["Can I explore SCRUB before signing up?", "Yes. Follow the Connected Journey on this page or open the SCRUB Showcase to see the available product experiences."],
] as const;
