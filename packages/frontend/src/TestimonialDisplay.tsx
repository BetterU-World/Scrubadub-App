import React, { Component, useEffect, useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { api } from "../../../convex/_generated/api";
import {
  parseTestimonialOptions,
  type DisplayOptions,
  type DisplayTheme,
  type DisplayLayout,
} from "../../../shared/testimonialDisplay";
import "./testimonials.css";
export const testimonialText = {
  en: {
    title: "Selected customer testimonials",
    intro: "Published customer testimonials selected by this company.",
    empty: "No published testimonials are available yet.",
    unavailable: "Testimonial display is unavailable",
    help: "Contact the company for more information.",
    loading: "Loading testimonials…",
    powered: "Powered by SCRUB",
    rating: (n: number) => `${n} out of 5 stars`,
  },
  es: {
    title: "Testimonios de clientes seleccionados",
    intro: "Testimonios publicados de clientes seleccionados por esta empresa.",
    empty: "Aún no hay testimonios publicados disponibles.",
    unavailable: "La presentación de testimonios no está disponible",
    help: "Contacta a la empresa para más información.",
    loading: "Cargando testimonios…",
    powered: "Con tecnología de SCRUB",
    rating: (n: number) => `${n} de 5 estrellas`,
  },
};
export type TestimonialData = {
  companyName: string;
  companyLogoUrl: string | null;
  theme: DisplayTheme;
  layout: DisplayLayout;
  refreshAt: number;
  testimonials: {
    rating: number;
    comment: string | null;
    displayName: string;
  }[];
};
export function TestimonialDisplay({
  data,
  lang = "en",
  theme,
  layout,
}: {
  data: TestimonialData | null | undefined;
  lang?: "en" | "es";
  theme?: DisplayTheme;
  layout?: DisplayLayout;
}) {
  const t = testimonialText[lang];
  return (
    <div
      className={"scrub-testimonials " + (theme ?? data?.theme ?? "light")}
      lang={lang}
    >
      <main>
        {data === undefined ? (
          <p role="status">{t.loading}</p>
        ) : data === null ? (
          <section role="status">
            <h1>{t.unavailable}</h1>
            <p>{t.help}</p>
          </section>
        ) : (
          <>
            <header>
              {data.companyLogoUrl && (
                <img
                  src={data.companyLogoUrl}
                  alt=""
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              )}
              <div>
                <h1>{data.companyName}</h1>
                <h2>{t.title}</h2>
              </div>
            </header>
            <p>{t.intro}</p>
            {data.testimonials.length === 0 ? (
              <p role="status">{t.empty}</p>
            ) : (
              <div className={"testimonial-items " + (layout ?? data.layout)}>
                {data.testimonials.map((r, i) => (
                  <article key={i}>
                    <p
                      className="testimonial-stars"
                      role="img"
                      aria-label={t.rating(r.rating)}
                    >
                      {"★".repeat(Math.max(0, Math.min(5, r.rating)))}
                      {"☆".repeat(Math.max(0, 5 - r.rating))}
                    </p>
                    {r.comment && (
                      <p className="testimonial-comment">{r.comment}</p>
                    )}
                    <p className="testimonial-name">{r.displayName}</p>
                  </article>
                ))}
              </div>
            )}
          </>
        )}
        <footer>
          <a
            href="https://scrubscrubscrub.com"
            target="_blank"
            rel="noopener noreferrer"
          >
            {t.powered}
          </a>
        </footer>
      </main>
    </div>
  );
}
export function TestimonialPublicQuery({
  publicId,
  options,
}: {
  publicId: string;
  options: DisplayOptions;
}) {
  const [refreshKey, setRefreshKey] = useState(() => Date.now());
  const data = useQuery(api.testimonialDisplays.getPublic, {
    publicId,
    limit: options.limit,
    refreshKey,
  });
  useEffect(() => {
    const timer = setTimeout(
      () => setRefreshKey(() => Date.now()),
      Math.max(
        500,
        Math.min(30000, (data?.refreshAt ?? Date.now() + 30000) - Date.now()),
      ),
    );
    const onVisible = () => {
      if (document.visibilityState === "visible")
        setRefreshKey(() => Date.now());
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [data, refreshKey]);
  return (
    <TestimonialDisplay
      data={data && data.refreshAt <= Date.now() ? undefined : data}
      lang={options.lang}
      theme={options.theme}
      layout={options.layout}
    />
  );
}
export class TestimonialBoundary extends Component<
  { lang: "en" | "es"; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? (
      <TestimonialDisplay data={null} lang={this.props.lang} />
    ) : (
      this.props.children
    );
  }
}
export function TestimonialPublicPage() {
  const match = location.pathname.match(
    /^\/c\/(?:testimonials|testimonials-embed)\/([a-f0-9]{40})$/,
  );
  const options = parseTestimonialOptions(location.search);
  if (!match || !options)
    return <TestimonialDisplay data={null} lang={options?.lang ?? "en"} />;
  return (
    <TestimonialBoundary lang={options.lang}>
      <TestimonialPublicQuery publicId={match[1]} options={options} />
    </TestimonialBoundary>
  );
}
