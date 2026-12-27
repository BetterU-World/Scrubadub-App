import { useAction, useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { PrivatePhoto } from "../../../../../convex/lib/walkthroughMediaModel";
import {
  prepareMicrositeImage,
  PHOTO_ACCEPT,
} from "@/lib/prepareMicrositeImage";
import type { EstimateAuth } from "./SmartEstimateBuilder";

type Job = {
  key: string;
  file: File;
  mediaId?: Id<"walkthroughMedia">;
  state: "preparing" | "uploading" | "failed" | "cancelled" | "ready";
  cancelled: boolean;
  running: boolean;
};
function PhotoPreview({
  auth,
  mediaId,
  caption,
}: {
  auth: EstimateAuth;
  mediaId: Id<"walkthroughMedia">;
  caption?: string;
}) {
  const { t } = useTranslation();
  const read = useAction(api.walkthroughMediaFiles.read);
  const [url, setUrl] = useState<string>(),
    [failed, setFailed] = useState(false),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    let active = true,
      local: string | undefined;
    setUrl(undefined);
    setFailed(false);
    void read({ ...auth, mediaId })
      .then((result) => {
        if (!active) return;
        if (!result) throw Error();
        local = URL.createObjectURL(
          new Blob([result.data], { type: result.mime }),
        );
        setUrl(local);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
      if (local) URL.revokeObjectURL(local);
    };
  }, [auth.userId, auth.sessionToken, mediaId, read, retry]);
  return url ? (
    <img
      src={url}
      alt={caption || t("walkthroughPhotos.photo")}
      className="h-44 w-full rounded-lg object-contain bg-gray-50"
    />
  ) : failed ? (
    <button
      type="button"
      className="btn-secondary min-h-11"
      onClick={() => setRetry((n) => n + 1)}
    >
      {t("walkthroughPhotos.previewRetry")}
    </button>
  ) : (
    <p role="status">{t("common.loading")}</p>
  );
}
export function WalkthroughPhotos({
  auth,
  walkthroughId,
  value,
  savedIds = [],
  disabled,
  onChange,
  onBusyChange,
}: {
  auth: EstimateAuth;
  walkthroughId?: Id<"walkthroughs">;
  value: PrivatePhoto[];
  savedIds?: Id<"walkthroughMedia">[];
  disabled: boolean;
  onChange: (photos: PrivatePhoto[]) => void;
  onBusyChange: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const begin = useMutation(api.walkthroughMedia.begin),
    cancel = useMutation(api.walkthroughMedia.cancel),
    upload = useAction(api.walkthroughMediaFiles.upload);
  const pending = useQuery(api.walkthroughMedia.pending, {
    ...auth,
    walkthroughId,
  });
  const camera = useRef<HTMLInputElement>(null),
    gallery = useRef<HTMLInputElement>(null),
    store = useRef(new Map<string, Job>()),
    live = useRef(true),
    latest = useRef({ value, onChange });
  latest.current = { value, onChange };
  const [jobs, setJobs] = useState<Job[]>([]),
    [error, setError] = useState(false);
  const busy = jobs.some(
    (j) => j.state === "preparing" || j.state === "uploading",
  );
  useEffect(() => {
    onBusyChange(busy);
  }, [busy, onBusyChange]);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      for (const j of store.current.values())
        if (j.running) {
          j.cancelled = true;
          if (j.mediaId)
            void cancel({ ...auth, mediaId: j.mediaId }).catch(() => {});
        }
    };
  }, [auth.userId, auth.sessionToken, cancel]);
  const update = () => {
    if (live.current)
      setJobs([...store.current.values()].map((j) => ({ ...j })));
  };
  function publish(photos: PrivatePhoto[]) {
    latest.current.value = photos;
    latest.current.onChange(photos);
  }
  function append(mediaId: Id<"walkthroughMedia">) {
    if (
      !live.current ||
      latest.current.value.some((p) => p.mediaId === mediaId)
    )
      return;
    publish([...latest.current.value, { mediaId }]);
  }
  async function run(job: Job) {
    if (job.running) return;
    job.cancelled = false;
    job.running = true;
    job.state = "preparing";
    update();
    try {
      const prepared = await prepareMicrositeImage(job.file, "gallery");
      if (job.cancelled) return;
      job.mediaId ??= await begin({
        ...auth,
        operationKey: job.key,
        mime: prepared.mime,
        walkthroughId,
      });
      if (job.cancelled) {
        await cancel({ ...auth, mediaId: job.mediaId });
        return;
      }
      job.state = "uploading";
      update();
      await upload({
        ...auth,
        mediaId: job.mediaId,
        data: await prepared.blob.arrayBuffer(),
      });
      if (job.cancelled) {
        await cancel({ ...auth, mediaId: job.mediaId });
        return;
      }
      job.state = "ready";
      append(job.mediaId);
    } catch {
      if (!job.cancelled) job.state = "failed";
    } finally {
      job.running = false;
      if (job.cancelled) job.state = "cancelled";
      update();
    }
  }
  function choose(files: FileList | null) {
    if (!files || disabled) return;
    setError(false);
    const active = [...store.current.values()].filter(
      (j) => j.state !== "cancelled" && j.state !== "ready",
    ).length;
    const room = 30 - latest.current.value.length - active;
    if (files.length > room) {
      setError(true);
      return;
    }
    // Process serially to bound device memory and native-decoder concurrency.
    const incoming = Array.from(files).map((file) => ({
      file,
      key: crypto.randomUUID(),
      state: "preparing" as const,
      cancelled: false,
      running: false,
    }));
    incoming.forEach((j) => store.current.set(j.key, j));
    update();
    void (async () => {
      for (const j of incoming) {
        if (j.cancelled || !live.current) continue;
        await run(j);
      }
    })();
  }
  async function abandon(job: Job) {
    job.cancelled = true;
    job.state = "cancelled";
    update();
    if (job.mediaId)
      try {
        await cancel({ ...auth, mediaId: job.mediaId });
      } catch {
        setError(true);
      }
  }
  const recover = (pending ?? []).filter(
    (p) =>
      p.expiresAt > Date.now() &&
      !value.some((v) => v.mediaId === p.mediaId) &&
      !jobs.some((j) => j.mediaId === p.mediaId && j.state !== "cancelled"),
  );
  return (
    <details className="rounded-lg border p-3">
      <summary className="min-h-11 cursor-pointer py-2 font-semibold">
        {t("walkthroughPhotos.title")} · {value.length}
      </summary>
      <p className="my-3 text-sm text-gray-600">
        {t("walkthroughPhotos.help")}
      </p>
      <input
        ref={camera}
        type="file"
        accept={PHOTO_ACCEPT}
        capture="environment"
        aria-label={t("walkthroughPhotos.camera")}
        className="sr-only"
        disabled={disabled || busy || value.length >= 30}
        onChange={(e) => {
          choose(e.target.files);
          e.target.value = "";
        }}
      />
      <input
        ref={gallery}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple
        aria-label={t("walkthroughPhotos.gallery")}
        className="sr-only"
        disabled={disabled || busy || value.length >= 30}
        onChange={(e) => {
          choose(e.target.files);
          e.target.value = "";
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-secondary min-h-11"
          disabled={disabled || busy || value.length >= 30}
          onClick={() => camera.current?.click()}
        >
          {t("walkthroughPhotos.camera")}
        </button>
        <button
          type="button"
          className="btn-secondary min-h-11"
          disabled={disabled || busy || value.length >= 30}
          onClick={() => gallery.current?.click()}
        >
          {t("walkthroughPhotos.gallery")}
        </button>
      </div>
      {error && (
        <p role="alert" className="my-3 text-sm text-amber-800">
          {t("walkthroughPhotos.operationFailed")}
        </p>
      )}
      {jobs
        .filter((j) => j.state !== "ready" && j.state !== "cancelled")
        .map((j) => (
          <div key={j.key} className="my-3 space-y-2 rounded-lg border p-3">
            <p className="break-words">{j.file.name}</p>
            <p role={j.state === "failed" ? "alert" : "status"}>
              {t("walkthroughPhotos." + j.state)}
            </p>
            {j.running && (
              <progress
                aria-label={t("walkthroughPhotos.uploading")}
                className="w-full"
              />
            )}
            {j.state === "failed" && (
              <button
                type="button"
                className="btn-secondary min-h-11"
                disabled={disabled || busy}
                onClick={() => void run(store.current.get(j.key)!)}
              >
                {t("walkthroughPhotos.retry")}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary min-h-11 ml-2"
              disabled={disabled}
              onClick={() => void abandon(store.current.get(j.key)!)}
            >
              {t("common.cancel")}
            </button>
          </div>
        ))}
      {recover.length > 0 && (
        <section
          className="my-3 space-y-2"
          aria-label={t("walkthroughPhotos.pending")}
        >
          <p className="text-sm">{t("walkthroughPhotos.pending")}</p>
          {recover.map((p) => (
            <div key={p.mediaId} className="flex flex-wrap gap-2">
              {p.state === "ready" && (
                <button
                  type="button"
                  className="btn-secondary min-h-11"
                  disabled={disabled || value.length >= 30}
                  onClick={() => append(p.mediaId)}
                >
                  {t("walkthroughPhotos.recover")}
                </button>
              )}
              <button
                type="button"
                className="btn-secondary min-h-11"
                disabled={disabled}
                onClick={() => {
                  void cancel({ ...auth, mediaId: p.mediaId }).catch(() =>
                    setError(true),
                  );
                }}
              >
                {t("walkthroughPhotos.discard")}
              </button>
            </div>
          ))}
        </section>
      )}
      <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
        {value.map((p) => (
          <fieldset
            key={p.mediaId}
            disabled={disabled}
            className="min-w-0 space-y-3 rounded-lg border p-3"
          >
            <legend className="sr-only">{t("walkthroughPhotos.photo")}</legend>
            <PhotoPreview auth={auth} mediaId={p.mediaId} caption={p.caption} />
            <p className="text-sm" role="status">
              {t(
                savedIds.includes(p.mediaId)
                  ? "walkthroughPhotos.saved"
                  : "walkthroughPhotos.ready",
              )}
            </p>
            <label className="block text-sm">
              {t("workspace.caption")}
              <input
                className="input-field min-h-11"
                maxLength={1000}
                value={p.caption ?? ""}
                onChange={(e) =>
                  publish(
                    latest.current.value.map((n) =>
                      n.mediaId === p.mediaId
                        ? { ...n, caption: e.target.value }
                        : n,
                    ),
                  )
                }
              />
            </label>
            <label className="block text-sm">
              {t("walkthroughPhotos.area")}
              <input
                className="input-field min-h-11"
                maxLength={120}
                value={p.area ?? ""}
                onChange={(e) =>
                  publish(
                    latest.current.value.map((n) =>
                      n.mediaId === p.mediaId
                        ? { ...n, area: e.target.value }
                        : n,
                    ),
                  )
                }
              />
            </label>
            <button
              type="button"
              className="btn-secondary min-h-11"
              onClick={() => {
                if (window.confirm(t("walkthroughPhotos.removeConfirm"))) {
                  publish(
                    latest.current.value.filter((n) => n.mediaId !== p.mediaId),
                  );
                  if (!savedIds.includes(p.mediaId))
                    void cancel({ ...auth, mediaId: p.mediaId }).catch(
                      () => {},
                    );
                }
              }}
            >
              {t("workspace.remove")}
            </button>
          </fieldset>
        ))}
      </div>
    </details>
  );
}
