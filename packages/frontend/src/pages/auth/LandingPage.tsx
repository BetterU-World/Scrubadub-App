import {
  ArrowRight, Building2, CalendarDays, ChevronDown, ClipboardCheck, Home, Menu, Route, Wallet,
} from "lucide-react";
import { isOperationsAssessmentEnabled } from "../../lib/assessmentFeature";
import { getPublicCapabilities } from "../../marketing/productRegistry";
import {
  MarketingClientPortal,
  MarketingOwnerDashboard,
  MarketingOwnerJobs,
  brightSideMarketingFixture,
} from "../../components/marketing/product-proof/MarketingProductCompositions";
import { ConnectedJourney, showcaseDestination } from "./ConnectedJourney";
import { HomepagePricing } from "./HomepagePricing";
import {
  capabilityStories, faqs, growthStages, industries, pillars, positioning, showcasePath,
  supportingCapabilities, tagline, trialPath,
} from "./homepageContent";
import "./homepage.css";

const navLinks = [
  ["Platform", "#platform"], ["Solutions", "#solutions"], ["Showcase", showcasePath], ["Pricing", "#pricing"], ["FAQ", "#faq"],
] as const;

function HomepageHeader() {
  return (
    <header className="home-header">
      <nav className="home-wrap home-nav" aria-label="Main navigation">
        <a href="#top" aria-label="SCRUB home" className="home-logo">
          <img src="/logo-icon.png" alt="" width="32" height="32" />
          <img src="/logo-word.png" alt="SCRUB" className="home-wordmark" />
        </a>
        <div className="home-desktop-nav">
          {navLinks.map(([label, href]) => <a key={href} href={href}>{label}</a>)}
        </div>
        <div className="home-nav-actions">
          <a href="/login" className="home-desktop-login">Log in</a>
          <a href={trialPath} className="home-button home-button-solid">Start free</a>
          <details className="home-menu">
            <summary aria-label="Navigation menu"><Menu size={20} aria-hidden="true" /></summary>
            <div className="home-menu-links">
              {([...navLinks, ["Log in", "/login"]] as const).map(([label, href]) => (
                <a href={href} key={href} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>{label}</a>
              ))}
            </div>
          </details>
        </div>
      </nav>
    </header>
  );
}

function ConversionLinks() {
  return (
    <div className="home-conversion-links">
      <a href={trialPath} className="home-button home-button-solid">Start your free trial <ArrowRight size={17} aria-hidden="true" /></a>
      <a href="#product-proof" className="home-button home-button-outline">Explore SCRUB</a>
    </div>
  );
}

function HomepageHero() {
  return (
    <section className="home-hero" aria-labelledby="home-title">
      <div className="home-wrap home-hero-layout">
        <div>
          <p className="home-kicker">Built from real cleaning business experience</p>
          <h1 id="home-title">
            <span className="home-hero-tagline">{tagline}</span>{" "}
            <span className="home-hero-positioning">{positioning}</span>
          </h1>
          <p className="home-hero-copy">From your first client to your next hundred, SCRUB brings your sales, scheduling, team, properties, quality standards, and client relationships together in one connected platform.</p>
          <ConversionLinks />
          <a href={showcasePath} className="home-text-link home-hero-showcase">Explore the SCRUB Showcase <ArrowRight size={16} aria-hidden="true" /></a>
          <p className="home-hero-audience">Residential <span aria-hidden="true">·</span> Short-term rental <span aria-hidden="true">·</span> Commercial</p>
        </div>
        <div className="home-hero-preview min-w-0">
          <MarketingOwnerDashboard />
          <p>Illustrative product experience using fictional business data.</p>
        </div>
      </div>
    </section>
  );
}

function HomepageFounder() {
  return (
    <section className="home-section home-founder" aria-labelledby="founder-heading">
      <div className="home-wrap home-editorial-split">
        <div>
          <p className="home-kicker">Why we built SCRUB</p>
          <h2 className="home-heading" id="founder-heading">We didn’t study cleaning businesses from the outside. We built one.</h2>
        </div>
        <div className="home-founder-copy">
          <p>SCRUB was born from the realities of running a cleaning business. Coordinating teams, managing properties, communicating with clients, maintaining quality, and trying to grow without losing control.</p>
          <p>We understand that the hardest part of running a cleaning business isn’t always the cleaning. It’s everything that has to happen around it.</p>
          <p className="font-bold">That’s the business we built SCRUB to support.</p>
        </div>
      </div>
    </section>
  );
}

function HomepagePhilosophy() {
  return (
    <section className="home-section home-philosophy" aria-labelledby="philosophy-heading">
      <div className="home-wrap">
        <div className="home-editorial-split home-philosophy-intro">
          <div>
            <p className="home-kicker">The SCRUB philosophy</p>
            <h2 className="home-heading" id="philosophy-heading">Build a business worth scaling.</h2>
          </div>
          <p className="home-lede">A great cleaning business is built on more than great cleaning. These six principles form the foundation of a professional, dependable, and sustainable operation.</p>
        </div>
        <ol className="home-pillar-list">
          {pillars.map(([title, copy], index) => (
            <li key={title}>
              <span className="home-pillar-index" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <h3>{title}</h3>
              <p>{copy}</p>
            </li>
          ))}
        </ol>
        <p className="home-philosophy-close">Start with ambition. Grow with structure.</p>
      </div>
    </section>
  );
}

function FinancialPreview() {
  return (
    <figure className="home-finance-preview">
      <figcaption className="flex items-center gap-2 border-b border-slate-200 px-5 py-4 text-sm font-bold text-slate-800">
        <Wallet size={18} className="text-primary-700" aria-hidden="true" /> {brightSideMarketingFixture.companyName} · Financials
      </figcaption>
      <dl className="grid gap-3 p-5">
        <div className="home-finance-row">
          <dt>Client invoice <span>{brightSideMarketingFixture.primaryProperty} turnover</span></dt>
          <dd>Paid</dd>
        </div>
        <div className="home-finance-row">
          <dt>Worker compensation <span>{brightSideMarketingFixture.workerName} · Turnover cleaning</span></dt>
          <dd>Tracked separately</dd>
        </div>
      </dl>
    </figure>
  );
}

const publicCapabilities = new Map(getPublicCapabilities().map((capability) => [capability.id, capability]));
const capabilityRows = [
  { stories: capabilityStories.slice(0, 2), Preview: MarketingClientPortal },
  { stories: capabilityStories.slice(2, 4), Preview: MarketingOwnerJobs },
  { stories: capabilityStories.slice(4), Preview: FinancialPreview },
];

function HomepageCapabilities() {
  return (
    <section id="platform" className="home-section home-capabilities" aria-labelledby="platform-heading">
      <div className="home-wrap">
        <p className="home-kicker">The SCRUB platform</p>
        <h2 className="home-heading" id="platform-heading">More than managing jobs.</h2>
        <p className="home-lede">Every part of your cleaning business deserves the right tools.</p>
        <div className="home-capability-rows">
          {capabilityRows.map(({ stories, Preview }) => (
            <div className="home-capability-row" key={stories[0].id}>
              <div className="home-capability-stories">
                {stories.filter(({ id }) => publicCapabilities.has(id)).map(({ id, title, copy, cta }) => {
                  const href = showcaseDestination(id);
                  return (
                    <article key={id}>
                      <h3>{title}</h3>
                      <p>{copy}</p>
                      <a className="home-text-link" href={href}>
                        {href === showcasePath ? "Explore the Showcase" : cta} <ArrowRight size={15} aria-hidden="true" />
                      </a>
                    </article>
                  );
                })}
              </div>
              <div className="min-w-0"><Preview /></div>
            </div>
          ))}
        </div>
        <ul className="home-supporting-list" aria-label="More SCRUB capabilities">
          {supportingCapabilities.map((item) => <li key={item}>{item}</li>)}
        </ul>
      </div>
    </section>
  );
}

const industryIcons = [Home, CalendarDays, Building2] as const;

function HomepageSolutions() {
  return (
    <section id="solutions" className="home-section home-solutions" aria-labelledby="solutions-heading">
      <div className="home-wrap">
        <p className="home-kicker">Built for your kind of cleaning</p>
        <h2 className="home-heading" id="solutions-heading">Different services. One connected operation.</h2>
        <div className="home-industries">
          {industries.map(([title, copy], index) => {
            const Icon = industryIcons[index];
            return (
              <article key={title}>
                <Icon size={25} aria-hidden="true" />
                <h3>{title}</h3>
                <p>{copy}</p>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function HomepageGrowth() {
  return (
    <section className="home-section home-growth" aria-labelledby="growth-heading">
      <div className="home-wrap home-editorial-split">
        <div>
          <p className="home-kicker">Build from where you are</p>
          <h2 className="home-heading" id="growth-heading">You don’t have to be big to build something great.</h2>
          <p className="home-lede">Your ambition sets the direction. SCRUB supports the journey.</p>
        </div>
        <ol className="home-growth-list">
          {growthStages.map(([title, copy]) => (
            <li key={title}>
              <h3>{title}</h3>
              <p>{copy}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function HomepageAssessment() {
  if (!isOperationsAssessmentEnabled) return null;

  return (
    <section id="assessment" className="home-section home-assessment" aria-labelledby="assessment-heading">
      <div className="home-wrap home-assessment-wrap">
        <div>
          <p className="home-kicker">Free Operations Assessment</p>
          <h2 className="home-heading" id="assessment-heading">Before you grow, understand where you stand.</h2>
          <p className="home-lede">Identify what’s working in your cleaning business, where you can improve, and where stronger systems may help. Whether you use SCRUB or not, understanding your operation is a valuable first step.</p>
          <a href="/assessment" className="home-button home-button-solid">Take the free Operations Assessment <ArrowRight size={17} aria-hidden="true" /></a>
        </div>
        <ul className="home-assessment-results" aria-label="What the assessment provides">
          <li><ClipboardCheck size={23} aria-hidden="true" /><div><strong>Operations Score</strong><p>See how established your operating practices are.</p></div></li>
          <li><ClipboardCheck size={23} aria-hidden="true" /><div><strong>Confidence Score</strong><p>Understand how much evidence supports your results.</p></div></li>
          <li><Route size={23} aria-hidden="true" /><div><strong>Personalized roadmap</strong><p>See practices you could strengthen next.</p></div></li>
        </ul>
      </div>
    </section>
  );
}

function HomepageFaq() {
  return (
    <section id="faq" className="home-section home-faq" aria-labelledby="faq-heading">
      <div className="home-wrap home-editorial-split">
        <div>
          <p className="home-kicker">Frequently asked questions</p>
          <h2 className="home-heading" id="faq-heading">Get to know SCRUB.</h2>
        </div>
        <div className="home-faq-list">
          {faqs.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}<ChevronDown size={19} aria-hidden="true" /></summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}

const footerGroups = [
  ["Platform", [["See how SCRUB works", "#product-proof"], ["Platform overview", "#platform"], ["Log in", "/login"], ["Start free", trialPath]]],
  ["Solutions", [["Residential cleaning", "/house-cleaning-business-software"], ["Commercial cleaning", "/commercial-cleaning-software"], ["Janitorial companies", "/janitorial-software"], ["Short-term rentals", "/airbnb-cleaning-software"]]],
  ["Resources", [["Product Showcase", showcasePath], ["FAQ", "#faq"]]],
  ["Company", [["Contact", "/contact"]]],
  ["Pricing and legal", [["Pricing", "#pricing"], ["Privacy", "/privacy"], ["Terms", "/terms"]]],
] as const;

function HomepageFooter() {
  return (
    <footer className="home-footer">
      <div className="home-wrap">
        <nav className="home-footer-groups" aria-label="Footer navigation">
          {footerGroups.map(([group, links]) => (
            <div key={group}>
              <h2>{group}</h2>
              <ul>{links.map(([label, href]) => <li key={href}><a href={href}>{label}</a></li>)}</ul>
            </div>
          ))}
        </nav>
        <p className="home-footer-legal">© {new Date().getFullYear()} Scrubadub Solutions LLC. All rights reserved.</p>
      </div>
    </footer>
  );
}

export function LandingPage() {
  return (
    <div className="scrub-home">
      <a href="#top" className="home-skip">Skip to content</a>
      <HomepageHeader />
      <main id="top" tabIndex={-1}>
        <HomepageHero />
        <HomepageFounder />
        <HomepagePhilosophy />
        <ConnectedJourney />
        <HomepageCapabilities />
        <HomepageSolutions />
        <HomepageGrowth />
        <HomepageAssessment />
        <HomepagePricing />
        <HomepageFaq />
        <section className="home-section home-final" aria-labelledby="final-heading">
          <div className="home-wrap">
            <h2 id="final-heading" className="home-heading">Build the cleaning business you want to run.</h2>
            <p className="home-lede">Look professional. Establish your standards. Deliver with confidence. And build an operation capable of growing with you.</p>
            <ConversionLinks />
            <p className="home-final-brand"><strong>SCRUB.</strong> {tagline}</p>
          </div>
        </section>
      </main>
      <HomepageFooter />
    </div>
  );
}
