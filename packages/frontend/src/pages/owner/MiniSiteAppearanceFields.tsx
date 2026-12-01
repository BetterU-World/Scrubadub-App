import { useTranslation } from "react-i18next";
import { miniSiteTemplate, type MiniSiteTemplateId } from "../../../../../convex/lib/miniSiteTemplates";
import { DEFAULT_SITE_ACCENT, SITE_ACCENT_PRESETS, type MiniSiteAppearance } from "../../../api/_miniSiteAppearance";

export function MiniSiteAppearanceFields({ template, appearance, hex, invalid, onChange, onHexChange }: {
  template: MiniSiteTemplateId;
  appearance: MiniSiteAppearance | null;
  hex: string | null;
  invalid: boolean;
  onChange: (appearance: MiniSiteAppearance | null) => void;
  onHexChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const theme = appearance?.theme ?? miniSiteTemplate(template).theme;
  const selected = appearance?.accent ?? DEFAULT_SITE_ACCENT;

  return (
    <div className="space-y-5">
      <fieldset>
        <legend className="mb-1 text-sm font-medium text-gray-700">{t("siteAppearance.theme")}</legend>
        <div className="flex flex-wrap gap-2">
          {(["light", "dark"] as const).map(mode => (
            <label key={mode} className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-gray-300 px-4">
              <input type="radio" name="mini-site-theme" value={mode} checked={mode === theme}
                onClick={() => { if (!appearance && mode === theme) onChange({ theme: mode }); }}
                onChange={() => onChange({ ...appearance, theme: mode })} />
              {t(`siteAppearance.${mode}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-gray-700">{t("siteAppearance.accent")}</legend>
        <div className="flex flex-wrap gap-2">
          {Object.entries(SITE_ACCENT_PRESETS).map(([name, color]) => (
            <button type="button" key={name} aria-pressed={color === selected}
              className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 px-3 text-sm aria-pressed:border-gray-800 aria-pressed:bg-gray-100 aria-pressed:font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
              onClick={() => onChange({ theme, accent: color })}>
              <span aria-hidden="true" className="h-5 w-5 shrink-0 rounded-full border border-gray-500" style={{ backgroundColor: color }} />
              {t(`siteAppearance.presets.${name}`)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
            {t("siteAppearance.picker")}
            <input type="color" value={selected} className="h-11 w-20 cursor-pointer rounded-lg border border-gray-300 bg-white p-1"
              onChange={event => onChange({ theme, accent: event.target.value.toUpperCase() })} />
          </label>
          <label className="flex flex-col gap-1 text-sm font-medium text-gray-700">
            {t("siteAppearance.hex")}
            <input className="input-field max-w-40 font-mono" spellCheck={false} autoComplete="off"
              value={hex ?? selected} onChange={event => onHexChange(event.target.value)}
              aria-invalid={invalid || undefined} aria-describedby={invalid ? "mini-site-accent-error" : undefined} />
          </label>
        </div>
        {invalid && <p id="mini-site-accent-error" role="alert" className="text-sm text-red-700">{t("siteAppearance.invalid")}</p>}
      </fieldset>

      <div>
        <button type="button" className="btn-secondary" onClick={() => onChange(null)}>
          {t("siteAppearance.reset")}
        </button>
        <p className="mt-1 text-xs text-gray-600">{t("siteAppearance.resetHelp")}</p>
      </div>
    </div>
  );
}
