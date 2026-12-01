import { ChevronDown, Menu } from "lucide-react";
import { isOperationsAssessmentEnabled } from "../lib/assessmentFeature";
import { industrySolutions } from "./productRegistry";
import { capabilityPath, liveCapabilities, platformPath, solutionIds, solutionPath, solutionsPath } from "./publicDiscoveryRoutes";
import { showcasePath, trialPath } from "./publicLinks";
import "../pages/auth/homepage.css";
import "./publicDiscovery.css";

const primaryLinks = [
  ["Platform", platformPath], ["Solutions", solutionsPath], ["Showcase", showcasePath],
] as const;

function resourceLinks(homepage: boolean) {
  return [
    ...(isOperationsAssessmentEnabled ? [["Free Operations Assessment", "/assessment"] as const] : []),
    ["Connected Journey", homepage ? "#product-proof" : "/#product-proof"],
    ["Homepage FAQ", homepage ? "#faq" : "/#faq"],
  ] as const;
}

type Links = readonly (readonly [string, string])[];

export function MarketingHeader({ homepage = false, current }: { homepage?: boolean; current?: string }) {
  const pricing = homepage ? "#pricing" : "/#pricing";
  const resources = resourceLinks(homepage);

  function isCurrent(href: string) {
    return current === href || current?.startsWith(`${href}/`) ? "true" as const : undefined;
  }

  return (
    <header className="home-header">
      <nav className="home-wrap home-nav" aria-label="Main navigation">
        <a href={homepage ? "#top" : "/"} aria-label="SCRUB home" className="home-logo">
          <img src="/logo-icon.png" alt="" width="32" height="32" />
          <img src="/logo-word.png" alt="SCRUB" width="75" height="25" className="home-wordmark" />
        </a>
        <div className="home-desktop-nav">
          {primaryLinks.map(([label, href]) => <a key={href} href={href} aria-current={isCurrent(href)}>{label}</a>)}
          <a href={pricing}>Pricing</a>
          <details className="home-resources-menu">
            <summary>Resources <ChevronDown size={15} aria-hidden="true" /></summary>
            <div className="home-menu-links">
              {resources.map(([label, href]) => <a key={href} href={href} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>{label}</a>)}
            </div>
          </details>
        </div>
        <div className="home-nav-actions">
          <a href="/login" className="home-desktop-login">Log in</a>
          <a href={trialPath} className="home-button home-button-solid">Start free</a>
          <details className="home-menu">
            <summary aria-label="Navigation menu"><Menu size={20} aria-hidden="true" /></summary>
            <div className="home-menu-links">
              {([...primaryLinks, ["Pricing", pricing], ...resources, ["Log in", "/login"]] as const).map(([label, href]) => (
                <a key={href} href={href} aria-current={isCurrent(href)} onClick={(event) => event.currentTarget.closest("details")?.removeAttribute("open")}>{label}</a>
              ))}
            </div>
          </details>
        </div>
      </nav>
    </header>
  );
}

export function MarketingFooter({ homepage = false, year = new Date().getUTCFullYear() }: { homepage?: boolean; year?: number }) {
  const groups: readonly (readonly [string, Links])[] = [
    ["Platform", [["Platform overview", platformPath], ...liveCapabilities.slice(0, 5).map(({ id, name }) => [name, capabilityPath(id)] as const)]],
    ["Solutions", [["Solutions overview", solutionsPath], ...solutionIds.map((id) => [industrySolutions[id], solutionPath(id)] as const)]],
    ["Resources", [["Product Showcase", showcasePath], ...resourceLinks(homepage)]],
    ["Company", [["Contact", "/contact"], ["Log in", "/login"], ["Start free", trialPath]]],
    ["Pricing and legal", [["Pricing", homepage ? "#pricing" : "/#pricing"], ["Privacy", "/privacy"], ["Terms", "/terms"]]],
  ];

  return (
    <footer className="home-footer">
      <div className="home-wrap">
        <nav className="home-footer-groups" aria-label="Footer navigation">
          {groups.map(([group, links]) => (
            <div key={group}>
              <h2>{group}</h2>
              <ul>{links.map(([label, href]) => <li key={href}><a href={href}>{label}</a></li>)}</ul>
            </div>
          ))}
        </nav>
        <p className="home-footer-legal">© {year} Scrubadub Solutions LLC. All rights reserved.</p>
      </div>
    </footer>
  );
}
