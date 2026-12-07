import { useState } from "react";
import { useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { ReferenceReadContext } from "../../../../../convex/referencePhotos";
import { useAuth } from "@/hooks/useAuth";
import { DialogShell } from "@/components/ui/DialogShell";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";

export function ReferencePhotos({ assetIds, context = { kind: "configuration" }, taskLabel, expanded = false }: {
  assetIds?: Id<"referencePhotoAssets">[]; context?: ReferenceReadContext; taskLabel: string; expanded?: boolean;
}) {
  return assetIds?.length ? <ReferenceGallery assetIds={assetIds} context={context} taskLabel={taskLabel} expanded={expanded} /> : null;
}
function ReferenceGallery({ assetIds, context, taskLabel, expanded }: { assetIds: Id<"referencePhotoAssets">[]; context: ReferenceReadContext; taskLabel: string; expanded: boolean }) {
  const { t } = useTranslation(); const [open, setOpen] = useState(expanded);
  return <div className="mt-2 space-y-2">
    {!expanded && <button type="button" className="min-h-11 py-2 text-sm font-medium text-primary-700 underline" aria-expanded={open} onClick={() => setOpen(value => !value)}>{t("referencePhotos.title", { count: assetIds.length })}</button>}
    {(open || expanded) && <ErrorBoundary fallback={<p role="status" className="text-sm text-gray-500">{t("referencePhotos.unavailable")}</p>}><ReferenceImages assetIds={assetIds} context={context} taskLabel={taskLabel} /></ErrorBoundary>}
  </div>;
}
function ReferenceImages({ assetIds, context, taskLabel }: { assetIds: Id<"referencePhotoAssets">[]; context: ReferenceReadContext; taskLabel: string }) {
  const { t } = useTranslation(); const { sessionToken } = useAuth();
  const images = useQuery(api.referencePhotos.urls, { sessionToken, context, assetIds });
  const [selected, setSelected] = useState<number | null>(null);
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const fail = (url: string) => setFailed(previous => new Set(previous).add(url));
  if (!images) return <p role="status" className="text-sm text-gray-500">{t("referencePhotos.loading")}</p>;
  const current = selected !== null ? images[selected] : null;
  return <>
    <p className="text-xs text-gray-500">{t("referencePhotos.help")}</p>
    <div className="flex flex-wrap gap-2">{images.map((image, index) => image.url && !failed.has(image.url) ? <button type="button" key={image.assetId} className="rounded-lg border border-gray-200 p-1 focus-visible:ring-2 focus-visible:ring-primary-500" aria-label={t("referencePhotos.open", { number: index + 1, task: taskLabel })} onClick={() => setSelected(index)}>
      <img loading="lazy" className="h-20 w-20 rounded object-cover" src={image.url} onError={() => fail(image.url!)} alt={t("referencePhotos.image", { number: index + 1, task: taskLabel })} />
    </button> : <span key={image.assetId} role="status" className="text-sm text-gray-500">{t("referencePhotos.unavailable")}</span>)}</div>
    <DialogShell open={selected !== null} onOpenChange={open => { if (!open) setSelected(null); }} title={t("referencePhotos.viewer")} description={t("referencePhotos.help")}
      footer={<div className="flex flex-wrap gap-2"><button type="button" className="btn-secondary touch-target" disabled={selected === 0} onClick={() => setSelected(value => Math.max(0, (value ?? 0) - 1))}>{t("referencePhotos.previous")}</button><button type="button" className="btn-secondary touch-target" disabled={selected === images.length - 1} onClick={() => setSelected(value => Math.min(images.length - 1, (value ?? 0) + 1))}>{t("referencePhotos.next")}</button><button type="button" className="btn-primary touch-target" onClick={() => setSelected(null)}>{t("common.close")}</button></div>}>
      {current?.url && !failed.has(current.url) ? <img className="mx-auto max-h-[65vh] max-w-full object-contain" src={current.url} onError={() => fail(current.url!)} alt={t("referencePhotos.image", { number: (selected ?? 0) + 1, task: taskLabel })} /> : <p>{t("referencePhotos.unavailable")}</p>}
    </DialogShell>
  </>;
}
