import { track } from "@vercel/analytics";
import {
  ArrowLeft, ArrowRight, CalendarDays, Check, ClipboardCheck, CreditCard, FileText, Globe2,
  ShieldCheck, Users,
} from "lucide-react";
import { useRef, useState } from "react";
import { isDemoModeEnabled } from "../../demo/demoRoute";
import { getCapabilityShowcasePath, type PublicCapability } from "../../marketing/productRegistry";
import { brightSideMarketingFixture } from "../../components/marketing/product-proof/MarketingProductCompositions";
import { journeyStages, showcasePath } from "./homepageContent";

const stageIcons = [Globe2, FileText, CalendarDays, ClipboardCheck, ShieldCheck, CreditCard, Users] as const;
const lastStageIndex = journeyStages.length - 1;

type Stage = (typeof journeyStages)[number];
type Navigation = "direct" | "continue" | "previous" | "restart" | "showcase";

export function showcaseDestination(id: PublicCapability["id"]) {
  const demoEnabled = isDemoModeEnabled(import.meta.env.VITE_ENABLE_DEMO_MODE);
  return getCapabilityShowcasePath(id, demoEnabled) ?? showcasePath;
}

function stageProperties(index: number, method: Navigation) {
  return { stage_id: journeyStages[index].id, navigation_method: method };
}

function StagePreview({ stage, index }: { stage: Stage; index: number }) {
  const Icon = stageIcons[index];
  return (
    <div className="journey-preview min-w-0">
      <div className="journey-preview-bar">
        <img src="/logo-icon.png" alt="" width="24" height="24" />
        <span>{stage.workspace}</span>
        <span className="ml-auto hidden text-slate-500 sm:inline">{brightSideMarketingFixture.companyName}</span>
      </div>
      <div className="journey-preview-body">
        <div className="journey-record">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <span className="grid size-10 place-items-center rounded-lg bg-primary-50 text-primary-800">
              <Icon size={20} aria-hidden="true" />
            </span>
            <span className="rounded-full bg-primary-50 px-3 py-1 text-xs font-bold text-primary-900">{stage.status}</span>
          </div>
          <p className="mt-4 text-xl font-bold leading-snug text-slate-900">{stage.title}</p>
          <p className="mt-1 text-sm text-slate-600">{stage.detail}</p>
          <dl className="journey-record-fields">
            {stage.fields.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs font-semibold text-slate-600">{label}</dt>
                <dd className="mt-1 text-sm font-semibold text-slate-900">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </div>
  );
}

export function ConnectedJourney() {
  const [active, setActive] = useState(0);
  const headings = useRef<Array<HTMLHeadingElement | null>>([]);
  const current = useRef(0);
  const interaction = useRef({ started: false, completed: false, seenThrough: 0 });
  const stage = journeyStages[active];

  function start(index: number, method: Navigation) {
    if (interaction.current.started) return false;
    interaction.current.started = true;
    track("connected_journey_started", stageProperties(index, method));
    return true;
  }

  function select(index: number, method: Exclude<Navigation, "showcase">, keyboard = false) {
    const firstInteraction = start(index, method);
    if (index === current.current) {
      if (firstInteraction) track("connected_journey_stage_viewed", stageProperties(index, method));
      return;
    }

    if (method === "restart") {
      interaction.current.completed = false;
      interaction.current.seenThrough = 0;
      track("connected_journey_restarted", stageProperties(index, method));
    } else if (index === interaction.current.seenThrough + 1) {
      interaction.current.seenThrough = index;
    }

    current.current = index;
    setActive(index);
    track("connected_journey_stage_viewed", stageProperties(index, method));
    if (index === lastStageIndex && !interaction.current.completed) {
      interaction.current.completed = true;
      track("connected_journey_completed", {
        navigation_method: method,
        sequential: interaction.current.seenThrough === lastStageIndex,
      });
    }
    if (keyboard) requestAnimationFrame(() => headings.current[index]?.focus());
  }

  function explore(index: number, href: string, placement: "stage" | "closing") {
    if (start(index, "showcase") && placement === "stage") {
      track("connected_journey_stage_viewed", stageProperties(index, "showcase"));
    }
    track("connected_journey_showcase_clicked", {
      stage_id: journeyStages[index].id,
      destination_id: href === showcasePath ? "showcase" : journeyStages[index].destination,
    });
  }

  return (
    <section id="product-proof" aria-labelledby="journey-heading" className="home-section journey-section">
      <div className="home-wrap">
        <div className="journey-intro">
          <div>
            <p className="home-kicker">The Connected Journey</p>
            <h2 id="journey-heading" className="home-heading">From first impressions to lasting relationships.</h2>
            <p className="home-lede">Follow one client through a cleaning business powered by SCRUB.</p>
          </div>
          <p className="journey-disclosure">Illustrative product experience using fictional business data.</p>
        </div>
        <div className="journey-shell">
          <nav className="journey-navigation journey-controls" aria-label="Connected Journey stages">
            <ol className="journey-nav-list">
              {journeyStages.map((item, index) => (
                <li key={item.id} className="min-w-0">
                  <button
                    type="button"
                    className="journey-stage-button"
                    aria-current={active === index ? "step" : undefined}
                    aria-controls={`journey-panel-${item.id}`}
                    onClick={() => select(index, "direct")}
                  >
                    <span aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
                    {item.label}
                  </button>
                </li>
              ))}
            </ol>
          </nav>
          <div className="journey-panels">
            {journeyStages.map((item, index) => {
              const href = showcaseDestination(item.destination);
              return (
                <article key={item.id} id={`journey-panel-${item.id}`} data-current={active === index}
                  aria-labelledby={`journey-title-${item.id}`} className="journey-panel">
                  <div className="journey-story min-w-0">
                    <p className="journey-pillar">{item.pillar}</p>
                    <h3 id={`journey-title-${item.id}`} tabIndex={-1} ref={(node) => { headings.current[index] = node; }}>
                      {item.label}
                    </h3>
                    <p className="journey-narrative">{item.narrative}</p>
                    <ul className="journey-capabilities" aria-label="Capabilities in this stage">
                      {item.capabilities.map((capability) => <li key={capability}><Check size={15} aria-hidden="true" />{capability}</li>)}
                    </ul>
                    <a className="home-text-link" href={href} onClick={() => explore(index, href, "stage")}>
                      {href === showcasePath ? "Explore the Showcase" : item.cta}<ArrowRight size={16} aria-hidden="true" />
                    </a>
                  </div>
                  <StagePreview stage={item} index={index} />
                </article>
              );
            })}
          </div>
          <div className="journey-bottom journey-controls">
            <p className="journey-progress" role="status">Stage {active + 1} of {journeyStages.length}<span className="sr-only"> · {stage.label}</span></p>
            <div className="journey-actions">
              <button type="button" className="home-button home-button-outline" disabled={active === 0}
                onClick={(event) => select(active - 1, "previous", event.detail === 0)}>
                <ArrowLeft size={16} aria-hidden="true" /> Previous
              </button>
              {active < lastStageIndex ? (
                <button type="button" className="home-button home-button-solid" onClick={(event) => select(active + 1, "continue", event.detail === 0)}>
                  Continue <ArrowRight size={16} aria-hidden="true" />
                </button>
              ) : (
                <button type="button" className="home-button home-button-solid" onClick={(event) => select(0, "restart", event.detail === 0)}>
                  Restart <ArrowRight size={16} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
        <div className="journey-outro">
          <p>One connected operation. From the first inquiry to the next service.</p>
          <a href={showcasePath} className="home-text-link" onClick={() => explore(active, showcasePath, "closing")}>
            Explore the SCRUB Showcase <ArrowRight size={16} aria-hidden="true" />
          </a>
        </div>
      </div>
    </section>
  );
}
