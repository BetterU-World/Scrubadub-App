import { track } from "@vercel/analytics";
import type { MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { MarketingClientPortal, MarketingOwnerDashboard, MarketingWorkerWorkspace } from "../../components/marketing/product-proof/MarketingProductCompositions";

// Bounded, non-identifying intent properties only. Journey owns its own instrumentation.
export function HomepageConversion(event: MouseEvent<HTMLDivElement>) {
  const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
  if (!link || link.closest("#product-proof") || link.dataset.conversionTracked) return;
  const href = link.getAttribute("href") ?? "";
  const placement = link.closest(".home-hero") ? "hero" : link.closest(".home-final") ? "final" : link.closest("#pricing") ? "pricing" : "body";
  const action = href.startsWith("/get-started") ? "trial_clicked" : href.startsWith("/showcase") || href.startsWith("/internal/demo") ? "showcase_clicked" : href.startsWith("/marketing/platform") ? "platform_explored" : href.startsWith("/marketing/solutions") ? "solution_explored" : href === "/assessment" ? "assessment_entered" : undefined;
  if (action) track(`homepage_${action}`, { placement, ...(placement === "pricing" ? { plan: new URLSearchParams(href.split("?")[1]).get("plan") ?? "" } : {}) });
}

export function HomepagePainPoints() {
  const { t } = useTranslation();
  return <>
    <aside className="home-wrap home-credibility" aria-label={t("homeConversion.eyebrow")}>
      {[0, 1, 2].map(i => <p key={i}>{t(`homeConversion.credibility.${i}`)}</p>)}
    </aside>
    <section className="home-section home-pains" aria-labelledby="pain-heading"><div className="home-wrap">
      <h2 id="pain-heading" className="home-heading">{t("homeConversion.painHeading")}</h2>
      <p className="home-lede">{t("homeConversion.painIntro")}</p>
      <div className="home-pain-grid">{[0, 1, 2, 3, 4, 5].map(i => <article key={i}><span aria-hidden="true">{String(i + 1).padStart(2, "0")}</span><h3>{t(`homeConversion.pains.${i}.0`)}</h3><p>{t(`homeConversion.pains.${i}.1`)}</p></article>)}</div>
      <p className="home-philosophy-close">{t("homeConversion.solved")}</p>
    </div></section>
  </>;
}

const previews = [MarketingOwnerDashboard, MarketingWorkerWorkspace, MarketingClientPortal];
export function HomepageExperiences() {
  const { t } = useTranslation();
  return <section className="home-section" aria-labelledby="experiences-heading"><div className="home-wrap">
    <h2 id="experiences-heading" className="home-heading">{t("homeConversion.experiences")}</h2>
    <div className="home-experience-grid">{previews.map((Preview, i) => <article key={i}><h3>{t(`homeConversion.roles.${i}.0`)}</h3><p>{t(`homeConversion.roles.${i}.1`)}</p><Preview /></article>)}</div>
  </div></section>;
}
