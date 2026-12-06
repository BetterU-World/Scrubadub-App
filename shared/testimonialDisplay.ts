export const DISPLAY_LIMITS = [3, 6, 9, 12] as const;
export type DisplayTheme = "light" | "dark";
export type DisplayLayout = "cards" | "list";
export type DisplayOptions = {
  theme?: DisplayTheme;
  layout?: DisplayLayout;
  limit?: number;
  lang: "en" | "es";
};
export function parseTestimonialOptions(query: string): DisplayOptions | null {
  const params = new URLSearchParams(query);
  const allowed = new Set(["theme", "layout", "limit", "lang"]);
  for (const key of params.keys())
    if (!allowed.has(key) || params.getAll(key).length !== 1) return null;
  const theme = params.get("theme"),
    layout = params.get("layout"),
    limit = params.get("limit"),
    lang = params.get("lang") ?? "en";
  if (
    (theme !== null && theme !== "light" && theme !== "dark") ||
    (layout !== null && layout !== "cards" && layout !== "list") ||
    !["en", "es"].includes(lang) ||
    (limit !== null && !/^(?:[1-9]|1[0-2])$/.test(limit))
  )
    return null;
  return {
    theme: (theme as DisplayTheme) ?? undefined,
    layout: (layout as DisplayLayout) ?? undefined,
    limit: limit === null ? undefined : Number(limit),
    lang: lang as "en" | "es",
  };
}
export function testimonialUrls(
  id: string,
  options: {
    theme: DisplayTheme;
    layout: DisplayLayout;
    limit: number;
    lang: "en" | "es";
  },
) {
  if (
    !/^[a-f0-9]{40}$/.test(id) ||
    !parseTestimonialOptions(
      new URLSearchParams({
        theme: options.theme,
        layout: options.layout,
        limit: String(options.limit),
        lang: options.lang,
      }).toString(),
    )
  )
    throw Error("Invalid testimonial options");
  const query = new URLSearchParams({
    theme: options.theme,
    layout: options.layout,
    limit: String(options.limit),
    lang: options.lang,
  });
  return {
    hosted: "https://scrubscrubscrub.com/c/testimonials/" + id + "?" + query,
    embed:
      "https://scrubscrubscrub.com/c/testimonials-embed/" + id + "?" + query,
  };
}
export function testimonialEmbedCode(
  src: string,
  height: number,
  lang: "en" | "es",
) {
  const url = new URL(src);
  if (
    url.origin !== "https://scrubscrubscrub.com" ||
    !/^\/c\/testimonials-embed\/[a-f0-9]{40}$/.test(url.pathname) ||
    !parseTestimonialOptions(url.search) ||
    !Number.isInteger(height) ||
    height < 240 ||
    height > 1200
  )
    throw Error("Invalid embed");
  return `<iframe src="${url.href.replace(/&/g, "&amp;")}" title="${lang === "es" ? "Testimonios de clientes seleccionados" : "Selected customer testimonials"}" width="100%" height="${height}" loading="lazy" referrerpolicy="no-referrer" style="border:0;max-width:100%"></iframe>`;
}
