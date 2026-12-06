import { TestimonialPicker } from "./TestimonialPicker";
import type { Id } from "../../../../../convex/_generated/dataModel";
import { useState } from "react";
import { useQuery, useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import { useAuth } from "@/hooks/useAuth";
import {
  TestimonialPublicQuery,
  TestimonialBoundary,
} from "../../TestimonialDisplay";
import {
  testimonialUrls,
  testimonialEmbedCode,
  type DisplayTheme,
  type DisplayLayout,
} from "../../../../../shared/testimonialDisplay";
export function ConnectTestimonials() {
  const { user, sessionToken } = useAuth(),
    { t, i18n } = useTranslation();
  const data = useQuery(
    api.testimonialDisplays.getConfiguration,
    user?.role === "owner" && sessionToken ? { sessionToken } : "skip",
  );
  const configure = useMutation(api.testimonialDisplays.configure);
  const [selection, setSelection] = useState<
    Id<"clientFeedback">[] | undefined
  >();
  const [theme, setTheme] = useState<DisplayTheme>("light"),
    [layout, setLayout] = useState<DisplayLayout>("cards"),
    [limit, setLimit] = useState(6),
    [height, setHeight] = useState(640),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  if (user?.role !== "owner") return null;
  if (!data)
    return (
      <section className="card" aria-busy="true">
        {t("common.loading")}
      </section>
    );
  const options = {
      theme: dirty ? theme : data.theme,
      layout: dirty ? layout : data.layout,
      limit: dirty ? limit : data.limit,
      lang: i18n.language.startsWith("es") ? ("es" as const) : ("en" as const),
    },
    frameHeight = dirty ? height : data.height;
  const urls = data.publicId ? testimonialUrls(data.publicId, options) : null;
  const change = () => {
    if (!dirty) {
      setTheme(data.theme);
      setSelection(data.selection);
      setLayout(data.layout);
      setLimit(data.limit);
      setHeight(data.height);
    }
    setDirty(true);
  };
  const save = async (enabled: boolean) => {
    setBusy(true);
    setMessage("");
    try {
      await configure({
        sessionToken: sessionToken!,
        enabled,
        theme: options.theme,
        layout: options.layout,
        limit: options.limit,
        height: frameHeight,
        selection: (dirty ? selection : data.selection) ?? null,
      });
      setDirty(false);
      setMessage(t("connectTestimonials.saved"));
    } catch {
      setMessage(t("connectTestimonials.failed"));
    } finally {
      setBusy(false);
    }
  };
  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setMessage(t("connectTestimonials.copied"));
    } catch {
      setMessage(t("connectTestimonials.copyFailed"));
    }
  };
  return (
    <section id="connect-testimonials" className="card mb-4 space-y-4 min-w-0">
      <h2 className="text-xl font-semibold">
        {t("connectTestimonials.title")}
      </h2>
      <p>{t("connectTestimonials.intro")}</p>
      <p>{t("connectTestimonials.updates")}</p>
      <p role="status">
        {t(
          !data.eligible
            ? "connectTestimonials.ineligible"
            : data.enabled
              ? "connectTestimonials.enabled"
              : "connectTestimonials.disabled",
        )}
      </p>
      <button
        className="btn-secondary touch-target"
        disabled={busy || (!data.enabled && !data.eligible)}
        onClick={() => void save(!data.enabled)}
      >
        {t(
          data.enabled
            ? "connectTestimonials.disable"
            : "connectTestimonials.enable",
        )}
      </button>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          {t("connectTestimonials.theme")}
          <select
            className="input block w-full"
            value={options.theme}
            onChange={(e) => {
              change();
              setTheme(e.target.value as DisplayTheme);
            }}
          >
            <option value="light">{t("connectTestimonials.light")}</option>
            <option value="dark">{t("connectTestimonials.dark")}</option>
          </select>
        </label>
        <label>
          {t("connectTestimonials.layout")}
          <select
            className="input block w-full"
            value={options.layout}
            onChange={(e) => {
              change();
              setLayout(e.target.value as DisplayLayout);
            }}
          >
            <option value="cards">{t("connectTestimonials.cards")}</option>
            <option value="list">{t("connectTestimonials.list")}</option>
          </select>
        </label>
        <label>
          {t("connectTestimonials.limit")}
          <select
            className="input block w-full"
            value={options.limit}
            onChange={(e) => {
              change();
              setLimit(Number(e.target.value));
            }}
          >
            {[3, 6, 9, 12].map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("connectTestimonials.height")}
          <select
            className="input block w-full"
            value={frameHeight}
            onChange={(e) => {
              change();
              setHeight(Number(e.target.value));
            }}
          >
            {[320, 480, 640, 800, 1000, 1200].map((n) => (
              <option key={n} value={n}>
                {n}px
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        className="btn-secondary touch-target"
        disabled={busy || !data.publicId || !data.eligible}
        onClick={() => void save(data.enabled)}
      >
        {t("common.save")}
      </button>
      <p className="text-sm">{t("testimonialPicker.connectHelp")}</p>
      <TestimonialPicker
        sessionToken={sessionToken}
        value={dirty ? selection : data.selection}
        onChange={(value) => {
          change();
          setSelection(value);
        }}
      />
      {urls && (
        <>
          <p className="break-all font-mono text-sm">{urls.hosted}</p>
          <div className="flex flex-wrap gap-3">
            <button
              className="btn-secondary touch-target"
              onClick={() => void copy(urls.hosted)}
            >
              {t("connectTestimonials.copyLink")}
            </button>
            <a
              className="btn-secondary touch-target"
              href={urls.hosted}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("connectTestimonials.open")}
            </a>
            <button
              className="btn-secondary touch-target"
              onClick={() =>
                void copy(
                  testimonialEmbedCode(urls.embed, frameHeight, options.lang),
                )
              }
            >
              {t("connectTestimonials.copyEmbed")}
            </button>
          </div>
          <p>{t("connectTestimonials.install")}</p>
          <p>{t("connectTestimonials.scrolling")}</p>
          <h3 className="font-semibold">{t("connectTestimonials.preview")}</h3>
          <div
            className="testimonial-preview overflow-auto rounded border"
            style={{ maxHeight: frameHeight }}
          >
            <TestimonialBoundary lang={options.lang}>
              <TestimonialPublicQuery
                publicId={data.publicId!}
                options={options}
              />
            </TestimonialBoundary>
          </div>
        </>
      )}
      {message && <p role="status">{message}</p>}
    </section>
  );
}
