import { ArrowRight, ChevronDown, ChevronRight, ClipboardCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Analytics } from "@vercel/analytics/react";
import { MarketingOwnerDashboard } from "../components/marketing/product-proof/MarketingProductCompositions";
import { MarketingFooter, MarketingHeader } from "./MarketingNavigation";
import { brandPillarIds, industrySolutions, type PublicCapability } from "./productRegistry";
import { capabilityPages, platformOverview, solutionPages, solutionsOverview } from "./publicDiscoveryContent";
import {
  capabilityPath, liveCapabilities, platformPath, solutionIds, solutionPath, solutionsPath,
  type PublicDiscoveryRoute,
} from "./publicDiscoveryRoutes";
import { showcaseDestination, showcasePath, trialPath } from "./publicLinks";

type Entries = readonly (readonly [string, string])[];

export function publicDiscoveryMetadata(route: PublicDiscoveryRoute) {
  switch (route.kind) {
    case "platform": return { ...platformOverview, path: platformPath };
    case "solutions": return { ...solutionsOverview, path: solutionsPath };
    case "capability": return { ...capabilityPages[route.capability.id], path: capabilityPath(route.capability.id) };
    case "solution": return { ...solutionPages[route.industry], path: solutionPath(route.industry) };
  }
}

export function applyPublicDiscoveryMetadata(document: Document, route: PublicDiscoveryRoute) {
  const { title, description } = publicDiscoveryMetadata(route);
  const fullTitle = `${title} | SCRUB`;
  document.title = fullTitle;
  document.documentElement.lang = "en";

  for (const [selector, content] of [
    ['meta[name="description"]', description],
    ['meta[property="og:title"]', fullTitle],
    ['meta[property="og:description"]', description],
    ['meta[name="twitter:title"]', fullTitle],
    ['meta[name="twitter:description"]', description],
  ]) {
    document.querySelector(selector)?.setAttribute("content", content);
  }

  // Remove homepage-only metadata. Package 4 adds canonical tags after verifying deployed URLs.
  document.querySelector('link[rel="canonical"]')?.remove();
  document.querySelector('meta[property="og:url"]')?.remove();
}

function Breadcrumbs({ current, parent }: { current: string; parent?: readonly [string, string] }) {
  return (
    <nav className="discovery-breadcrumbs" aria-label="Breadcrumb">
      <ol>
        <li><a href="/">Home</a></li>
        {parent && <li><ChevronRight size={15} aria-hidden="true" /><a href={parent[1]}>{parent[0]}</a></li>}
        <li><ChevronRight size={15} aria-hidden="true" /><span aria-current="page">{current}</span></li>
      </ol>
    </nav>
  );
}

function WorkflowPreview({ example }: { example: { title: string; fields: Entries } }) {
  return (
    <figure className="discovery-preview">
      <div className="discovery-preview-bar">
        <img src="/logo-icon.png" alt="" width="26" height="26" /> BrightSide Cleaning Co.
      </div>
      <div className="discovery-preview-content">
        <p className="discovery-preview-name"><ClipboardCheck size={22} aria-hidden="true" />{example.title}</p>
        <dl>
          {example.fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
      </div>
      <figcaption>Illustrative SCRUB product experience using fictional business data.</figcaption>
    </figure>
  );
}

function DiscoveryHero({ label, headline, description, parent, children }: {
  label: string; headline: string; description: string;
  parent?: readonly [string, string]; children?: ReactNode;
}) {
  return (
    <section aria-labelledby="discovery-heading" className="discovery-hero">
      <div className="home-wrap">
        <Breadcrumbs current={label} parent={parent} />
        <div className={children ? "discovery-hero-grid" : undefined}>
          <div>
            <p className="home-kicker">{label}</p>
            <h1 id="discovery-heading">{headline}</h1>
            <p className="home-lede">{description}</p>
          </div>
          {children}
        </div>
      </div>
    </section>
  );
}

function DiscoveryFaq({ entries }: { entries: Entries }) {
  return (
    <section className="home-section discovery-soft" aria-labelledby="discovery-faq">
      <div className="home-wrap home-editorial-split">
        <h2 className="home-heading" id="discovery-faq">Frequently asked questions</h2>
        <div className="home-faq-list">
          {entries.map(([question, answer]) => <details key={question}>
            <summary>{question}<ChevronDown size={18} aria-hidden="true" /></summary><p>{answer}</p>
          </details>)}
        </div>
      </div>
    </section>
  );
}

function Closing({ label, capability }: { label?: string; capability?: PublicCapability["id"] }) {
  const href = capability ? showcaseDestination(capability) : showcasePath;
  return (
    <section className="home-section home-final" aria-labelledby="discovery-next">
      <div className="home-wrap">
        <h2 className="home-heading" id="discovery-next">Build a business worth scaling.</h2>
        <div className="home-conversion-links">
          <a className="home-button home-button-solid" href={trialPath}>Start your free trial <ArrowRight size={17} aria-hidden="true" /></a>
          <a className="home-button home-button-outline" href={href}>
            {href === showcasePath ? "Explore the SCRUB Showcase" : `Explore ${label} in the Showcase`}
          </a>
        </div>
      </div>
    </section>
  );
}

function CapabilityLinks({ ids }: { ids: readonly PublicCapability["id"][] }) {
  return (
    <ul className="discovery-link-list">
      {ids.map((id) => {
        const capability = liveCapabilities.find((entry) => entry.id === id);
        return capability && <li key={id}><a className="home-text-link" href={capabilityPath(id)}>
          {capability.name} <ArrowRight size={16} aria-hidden="true" />
        </a></li>;
      })}
    </ul>
  );
}

function Workflow({ heading, entries }: { heading: string; entries: Entries }) {
  return (
    <section aria-labelledby="discovery-workflow" className="home-section">
      <div className="home-wrap">
        <h2 className="home-heading" id="discovery-workflow">{heading}</h2>
        <ol className="discovery-workflow">
          {entries.map(([label, description]) => <li key={label}><h3>{label}</h3><p>{description}</p></li>)}
        </ol>
      </div>
    </section>
  );
}

const pillarLabels: Record<(typeof brandPillarIds)[number], string> = {
  "look-professional": "Look professional.",
  "price-confidently": "Price confidently.",
  "establish-your-standards": "Establish your standards.",
  "deliver-consistently": "Deliver consistently.",
  "maintain-quality": "Maintain quality.",
  "scale-your-operations": "Scale your operations.",
};

function CapabilityDetail({ capability }: { capability: PublicCapability }) {
  const editor = capabilityPages[capability.id];
  return <>
    <DiscoveryHero label={capability.name} headline={editor.headline} description={capability.description} parent={["Platform", platformPath]}>
      <WorkflowPreview example={editor.example} />
    </DiscoveryHero>
    <section className="home-section discovery-soft" aria-labelledby="discovery-problem">
      <div className="home-wrap home-editorial-split">
        <div>
          <p className="home-kicker">{capability.pillars.map((pillar) => pillarLabels[pillar]).join(" ")}</p>
          <h2 className="home-heading" id="discovery-problem">What it helps you handle</h2>
          <p className="home-lede">{editor.problem}</p>
        </div>
        <div className="discovery-fact-box">
          <h3>What you can do in SCRUB</h3>
          <ul>{capability.functions.map((item) => <li key={item}>{item}</li>)}</ul>
          <p>{capability.limitations}</p>
        </div>
      </div>
    </section>
    <Workflow heading="How it works in practice" entries={editor.workflow} />
    <DiscoveryFaq entries={editor.faqs} />
    <section className="home-section" aria-labelledby="discovery-related">
      <div className="home-wrap home-editorial-split">
        <div><h2 className="home-heading" id="discovery-related">Connect it to the rest of your work</h2><CapabilityLinks ids={capability.related} /></div>
        <div>
          <h3 className="discovery-subheading">Explore by cleaning business</h3>
          <ul className="discovery-link-list">
            {capability.audiences.map((id) => <li key={id}><a className="home-text-link" href={solutionPath(id)}>{industrySolutions[id]} <ArrowRight size={16} aria-hidden="true" /></a></li>)}
          </ul>
        </div>
      </div>
    </section>
    <Closing capability={capability.id} label={capability.name.toLowerCase()} />
  </>;
}

function SolutionDetail({ industry }: { industry: keyof typeof industrySolutions }) {
  const editor = solutionPages[industry];
  return <>
    <DiscoveryHero label={industrySolutions[industry]} headline={editor.headline} description={editor.audience} parent={["Solutions", solutionsPath]} />
    <section className="home-section discovery-soft" aria-labelledby="industry-challenge">
      <div className="home-wrap home-editorial-split">
        <div>
          <h2 className="home-heading" id="industry-challenge">What each service needs</h2>
          <p className="home-lede">{editor.problem}</p>
          <p className="discovery-note">{editor.qualification}</p>
        </div>
        <WorkflowPreview example={editor.example} />
      </div>
    </section>
    <Workflow heading="From planning to the next service" entries={editor.workflow} />
    <section className="home-section discovery-capability-band" aria-labelledby="solution-capabilities">
      <div className="home-wrap home-editorial-split">
        <h2 className="home-heading" id="solution-capabilities">Explore the tools behind the workflow</h2>
        <CapabilityLinks ids={editor.capabilities} />
      </div>
    </section>
    <DiscoveryFaq entries={editor.faqs} />
    <Closing capability={editor.showcase} label={liveCapabilities.find(({ id }) => id === editor.showcase)?.name.toLowerCase()} />
  </>;
}

function IndustryCards() {
  return (
    <div className="discovery-industry-list">
      {solutionIds.map((id) => <article key={id}>
        <h3>{industrySolutions[id]}</h3>
        <p>{solutionPages[id].audience}</p>
        <a className="home-text-link" href={solutionPath(id)}>Explore {industrySolutions[id].toLowerCase()} <ArrowRight size={16} aria-hidden="true" /></a>
      </article>)}
    </div>
  );
}

function PlatformOverview() {
  return <>
    <DiscoveryHero label="Platform" headline={platformOverview.headline}
      description="SCRUB connects the work around each clean, from how clients find you to how your team delivers, reviews, and gets ready for the next service.">
      <div className="home-hero-preview min-w-0">
        <MarketingOwnerDashboard />
        <p>Illustrative SCRUB product experience using fictional business data.</p>
      </div>
    </DiscoveryHero>
    <section className="home-section" aria-labelledby="platform-directory">
      <div className="home-wrap">
        <h2 id="platform-directory" className="home-heading">Explore the platform</h2>
        <ul className="discovery-directory">
          {liveCapabilities.map((capability) => <li key={capability.id}>
            <h3><a className="home-text-link" href={capabilityPath(capability.id)}>{capability.name} <ArrowRight size={17} aria-hidden="true" /></a></h3>
            <p>{capability.description}</p>
          </li>)}
        </ul>
      </div>
    </section>
    <section className="home-section discovery-soft" aria-labelledby="platform-industries">
      <div className="home-wrap"><h2 className="home-heading" id="platform-industries">Find your cleaning workflow</h2><IndustryCards /></div>
    </section>
    <Closing />
  </>;
}

function SolutionsOverview() {
  return <>
    <DiscoveryHero label="Solutions" headline={solutionsOverview.headline}
      description="Start with the work your team does. See how SCRUB fits recurring home cleaning, rental turnovers, or multi-location commercial service." />
    <section className="home-section discovery-soft" aria-labelledby="solutions-directory">
      <div className="home-wrap"><h2 className="home-heading" id="solutions-directory">Choose your industry</h2><IndustryCards /></div>
    </section>
    <section className="home-section" aria-labelledby="solutions-platform">
      <div className="home-wrap home-editorial-split">
        <h2 className="home-heading" id="solutions-platform">Follow the work behind each clean</h2>
        <div>
          <p className="home-lede">See how an inquiry turns into scheduled, documented work and an ongoing client relationship.</p>
          <div className="home-discovery-links">
            <a className="home-text-link" href="/#product-proof">Follow the Connected Journey <ArrowRight size={16} aria-hidden="true" /></a>
            <a className="home-text-link" href={platformPath}>Browse the SCRUB platform <ArrowRight size={16} aria-hidden="true" /></a>
          </div>
        </div>
      </div>
    </section>
    <Closing />
  </>;
}

export function PublicDiscoveryPage({ route, footerYear }: { route: PublicDiscoveryRoute; footerYear?: number }) {
  const { path } = publicDiscoveryMetadata(route);
  const content = route.kind === "platform" ? <PlatformOverview />
    : route.kind === "capability" ? <CapabilityDetail capability={route.capability} />
    : route.kind === "solution" ? <SolutionDetail industry={route.industry} />
    : <SolutionsOverview />;

  return (
    <div lang="en" className="scrub-home">
      <a className="home-skip" href="#top">Skip to content</a>
      <MarketingHeader current={path} />
      <main id="top" tabIndex={-1}>{content}</main>
      <MarketingFooter year={footerYear} />
      <Analytics />
    </div>
  );
}
