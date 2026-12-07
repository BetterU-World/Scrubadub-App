import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";
import { useAuth } from "@/hooks/useAuth";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { ChecklistEditor } from "./ChecklistEditor";
import { ChecklistPreview } from "./ChecklistPreview";
import { JOB_TYPES, PROPERTY_TYPES } from "./checklistEditorModel";
import { useWorkspaceRestriction } from "@/components/shared/RestrictedWorkspace";
export function AddOnChecklistPanel({
  addOnId,
  name,
  attached = false,
}: {
  addOnId: Id<"companyAddOns">;
  name: string;
  attached?: boolean;
}) {
  const { t } = useTranslation(),
    [open, setOpen] = useState(false);
  return (
    <details
      className="border-t p-4"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer min-h-11 py-2 font-medium">
        {t("addonChecklists.optional")} ·{" "}
        {t(attached ? "addonChecklists.attached" : "addonChecklists.none")}
      </summary>
      {open && <Content addOnId={addOnId} name={name} />}
    </details>
  );
}
function Content({
  addOnId,
  name,
}: {
  addOnId: Id<"companyAddOns">;
  name: string;
}) {
  const { t } = useTranslation(),
    { sessionToken } = useAuth(),
    { restricted } = useWorkspaceRestriction();
  const auth = { sessionToken, addOnId };
  const state = useQuery(api.addOnChecklists.get, auth),
    save = useMutation(api.addOnChecklists.save),
    bind = useMutation(api.addOnChecklists.bind);
  const [session, setSession] = useState<{
    initial: ChecklistEdit;
    definitionId: Id<"checklistDefinitions"> | null;
    revisionId: Id<"checklistRevisions"> | null;
  } | null>(null);
  const removeLock = useRef(false);
  const [removing, setRemoving] = useState(false);
  const [remove, setRemove] = useState<{
      definitionId: Id<"checklistDefinitions">;
      revisionId: Id<"checklistRevisions">;
    } | null>(null),
    [error, setError] = useState("");
  if (!state) return <p role="status">{t("common.loading")}</p>;
  const blank: ChecklistEdit = {
    name,
    purpose: "add_on",
    applicability: {
      jobTypes: [...JOB_TYPES],
      propertyTypes: [...PROPERTY_TYPES],
    },
    sections: [
      {
        key: null,
        label: name,
        tasks: [
          {
            key: null,
            label: "",
            completionRequired: true,
            photoRequired: false,
            notesAllowed: true,
          },
        ],
      },
    ],
  };
  const edit = () =>
    setSession({
      initial: state.revision ?? blank,
      definitionId: state.definition?._id ?? null,
      revisionId: state.revision?._id ?? null,
    });
  return (
    <div className="space-y-4 pt-3">
      <p className="text-sm text-gray-600">{t("addonChecklists.help")}</p>
      {session ? (
        <ChecklistEditor
          key={session.revisionId ?? "new"}
          initial={session.initial}
          referenceRevisionId={session.revisionId}
          lockApplicability
          allowUnchangedSave={!session.definitionId}
          saveDisabled={restricted || !state.editable}
          onCancel={() => setSession(null)}
          recovery={{
            latest: state.revision ?? blank,
            referenceRevisionId: state.revision?._id,
            hasNewerVersion:
              (state.revision?._id ?? null) !== session.revisionId ||
              (state.definition?._id ?? null) !== session.definitionId,
            canReloadLatest:
              state.editable && state.definition?.state !== "archived",
            onReloadLatest: edit,
          }}
          onSave={async (content) => {
            await save({
              ...auth,
              expectedDefinitionId: session.definitionId,
              expectedRevisionId: session.revisionId,
              content,
            });
            setSession(null);
          }}
        />
      ) : (
        <>
          {state.revision && (
            <ChecklistPreview
              sections={state.revision.sections}
              referenceContext={{
                kind: "configuration",
                revisionId: state.revision._id,
              }}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary touch-target"
              disabled={
                restricted ||
                !state.editable ||
                state.definition?.state === "archived"
              }
              onClick={edit}
            >
              {t(state.revision ? "checklists.edit" : "checklists.create")}
            </button>
            {state.definition && state.revision && (
              <button
                type="button"
                className="btn-secondary touch-target"
                disabled={restricted || !state.editable}
                onClick={() =>
                  setRemove({
                    definitionId: state.definition!._id,
                    revisionId: state.revision!._id,
                  })
                }
              >
                {t("addonChecklists.remove")}
              </button>
            )}
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <ConfirmDialog
        loading={removing}
        open={!!remove}
        onOpenChange={(value) => {
          if (!value) setRemove(null);
        }}
        title={t("addonChecklists.remove")}
        description={t("addonChecklists.removeHelp")}
        confirmLabel={t("addonChecklists.remove")}
        onConfirm={async () => {
          if (!remove || removeLock.current) return;
          removeLock.current = true;
          setRemoving(true);
          try {
            await bind({
              ...auth,
              expectedDefinitionId: remove.definitionId,
              expectedRevisionId: remove.revisionId,
              definitionId: null,
            });
          } catch {
            setError(t("checklists.conflict"));
          } finally {
            setRemove(null);
            removeLock.current = false;
            setRemoving(false);
          }
        }}
      />
    </div>
  );
}
