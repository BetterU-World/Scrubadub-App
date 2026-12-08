import {TaskContributions} from "./TaskContributions";
import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Doc } from "../../../../../convex/_generated/dataModel";
import { useAttachmentUpload } from "@/hooks/useAttachmentUpload";
import { getStaffSessionToken } from "@/hooks/useAuth";
import { taskNeedsPhoto } from "../../../../../convex/lib/checklistTaskPolicies";
import { ReferencePhotos } from "./ReferencePhotos";

/** Read-only references and separately attributed task completion evidence. */
export function TaskRequirementDetails({ item, onPendingChange }: {
  item: Doc<"formItems"> & { photoUrl?: string | null }; onPendingChange?: (pending: boolean) => void;
}) {
  const { t } = useTranslation();
  const upload = useAttachmentUpload();
  const update = useMutation(api.collaborativeExecution.add);
  const lock = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const needsPhoto = taskNeedsPhoto(item);
  async function attach(file: File) {
    if (lock.current) return;
    lock.current = true; setPending(true); onPendingChange?.(true); setError("");
    try {
      const result = await upload({ kind: "formItemPhoto", itemId: item._id }, file, getStaffSessionToken());
      await update({ sessionToken: getStaffSessionToken(), itemId: item._id, kind:"photo", operationId:crypto.randomUUID(), photoStorageId: result.storageId, uploadIntentId: result.uploadIntentId });
    } catch { setError(t("checklists.uploadFailed")); }
    finally { lock.current = false; setPending(false); onPendingChange?.(false); }
  }
  return <div className="space-y-2">
    {item.completionRequired === false && <p className="text-xs text-gray-500">{t("checklists.optionalTask")}</p>}
    {item.instructions && <p className="whitespace-pre-wrap break-words text-sm text-gray-600">{item.instructions}</p>}
    <ReferencePhotos assetIds={item.referencePhotoIds} taskLabel={item.itemName} context={{ kind: "form", formId: item.formId }} />
    {item.photoRequired && <p className={`text-xs font-medium ${needsPhoto ? "text-amber-800" : "text-green-700"}`}>{t(needsPhoto ? "checklists.photoNeeded" : "checklists.photoAttached")}</p>}
    {item.photoUrl && <a href={item.photoUrl} target="_blank" rel="noreferrer" className="inline-block"><img className="h-24 w-32 rounded-lg border object-cover" src={item.photoUrl} alt={t("checklists.photoFor", { label: item.itemName })} loading="lazy" /></a>}
    {(item.photoRequired || item.photoStorageId) && <label className={`btn-secondary touch-target inline-flex cursor-pointer items-center ${pending ? "opacity-50" : ""}`}>
      {t(pending ? "checklists.uploading" : item.photoStorageId ? "collaboration.addPhoto" : "checklists.addPhoto")}
      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" disabled={pending} aria-label={t("checklists.photoFor", { label: item.itemName })} onChange={event => { const file = event.target.files?.[0]; if (file) void attach(file); event.target.value = ""; }} />
    </label>}
    <TaskContributions item={item}/>
    {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
  </div>;
}
