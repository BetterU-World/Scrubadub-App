import { useState } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { Id } from "../../../../../convex/_generated/dataModel";
import type { ChecklistEdit } from "../../../../../convex/lib/checklistDefinitionModel";
import { getStaffSessionToken, useAuth } from "@/hooks/useAuth";
import { ChecklistEditor } from "./ChecklistEditor";
import { ChecklistPreview } from "./ChecklistPreview";
import { JOB_TYPES, PROPERTY_TYPES, newSection } from "./checklistEditorModel";
import { ExistingEditor } from "@/pages/owner/ChecklistLibraryPage";

export function QualityStandardsPanel({
  propertyId,
  onEditingChange,
}: {
  propertyId?: Id<"properties">;
  onEditingChange?: (value: boolean) => void;
}) {
  const { user } = useAuth();
  return user &&
    (user.role === "owner" ||
      (user.role === "manager" && user.canManageBusinessConfiguration)) ? (
    <Standards propertyId={propertyId} onEditingChange={onEditingChange} />
  ) : null;
}
function Standards({
  propertyId,
  onEditingChange,
}: {
  propertyId?: Id<"properties">;
  onEditingChange?: (value: boolean) => void;
}) {
  const { t } = useTranslation();
  const auth = { sessionToken: getStaffSessionToken() };
  const [archived, setArchived] = useState(false),
    [editing, setEditing] = useState<Id<"checklistDefinitions"> | "new" | null>(
      null,
    ),
    [preview, setPreview] = useState<Id<"checklistDefinitions">>();
  const [jobType, setJobType] =
      useState<(typeof JOB_TYPES)[number]>("standard"),
    [propertyType, setPropertyType] =
      useState<(typeof PROPERTY_TYPES)[number]>("residential");
  const [error, setError] = useState(""),
    [pending, setPending] = useState(false);
  const context = useQuery(
    api.qualityInspections.propertyContext,
    propertyId ? { ...auth, propertyId } : "skip",
  );
  const actualType = context?.type ?? propertyType;
  const scope = { ...auth, propertyId, jobType, propertyType: actualType };
  const own = usePaginatedQuery(
    api.qualityInspections.catalog,
    { ...auth, propertyId, state: archived ? "archived" : "active" },
    { initialNumItems: 20 },
  );
  const company = usePaginatedQuery(
    api.qualityInspections.catalog,
    propertyId && !archived ? { ...auth, state: "active" } : "skip",
    { initialNumItems: 20 },
  );
  const selected = useQuery(
    api.qualityInspections.getBinding,
    propertyId && !context ? "skip" : scope,
  );
  const bind = useMutation(api.qualityInspections.setBinding),
    create = useMutation(api.mutations.checklistDefinitions.create),
    copy = useMutation(api.qualityInspections.copyToProperty);
  const archive = useMutation(api.mutations.checklistDefinitions.archive),
    restore = useMutation(api.mutations.checklistDefinitions.restore);
  function edit(value: typeof editing) {
    setEditing(value);
    onEditingChange?.(value !== null);
  }
  async function act(fn: () => Promise<unknown>) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await fn();
    } catch {
      setError(t("quality.error"));
    } finally {
      setPending(false);
    }
  }
  if (editing === "new") {
    const initial: ChecklistEdit = {
      name: "",
      purpose: "inspection",
      applicability: { jobTypes: [jobType], propertyTypes: [actualType] },
      sections: [newSection()],
    };
    return (
      <ChecklistEditor
        initial={initial}
        allowUnchangedSave
        onCancel={() => edit(null)}
        onSave={async (content) => {
          await create({ ...auth, content });
          edit(null);
        }}
      />
    );
  }
  if (editing)
    return <StandardEditor definitionId={editing} done={() => edit(null)} />;
  if (preview)
    return (
      <StandardPreview
        definitionId={preview}
        done={() => setPreview(undefined)}
      />
    );
  const lists =
    propertyId && !archived
      ? [
          { ...own, label: t("quality.property") },
          { ...company, label: t("quality.company") },
        ]
      : [{ ...own, label: t("quality.company") }];
  return (
    <section className="space-y-4" data-quality-standards>
      <header className="space-y-2">
        <h2 className="text-xl font-bold">{t("quality.standards")}</h2>
        <p className="text-sm text-gray-600">{t("quality.intro")}</p>
      </header>
      {error && (
        <p role="alert" className="text-red-800">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <button
          className="btn-primary touch-target"
          onClick={() => edit("new")}
        >
          {t("quality.newStandard")}
        </button>
        <button
          className="btn-secondary touch-target"
          aria-pressed={archived}
          onClick={() => setArchived(!archived)}
        >
          {t("quality.archived")}
        </button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm">
          {t("checklists.services")}
          <select
            className="input-field mt-1 w-full"
            value={jobType}
            onChange={(e) => setJobType(e.target.value as typeof jobType)}
          >
            {JOB_TYPES.map((value) => (
              <option key={value} value={value}>
                {t(`checklists.job.${value}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t("quality.propertyType")}
          <select
            className="input-field mt-1 w-full"
            value={actualType}
            disabled={Boolean(propertyId)}
            onChange={(e) =>
              setPropertyType(e.target.value as typeof propertyType)
            }
          >
            {PROPERTY_TYPES.map((value) => (
              <option key={value} value={value}>
                {t(`checklists.property.${value}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <button
        className="btn-secondary touch-target"
        disabled={pending || !selected || context?.active === false}
        onClick={() => act(() => bind({ ...scope, definitionId: null }))}
      >
        {t("quality.fallback")}
      </button>
      {lists.map((list, index) => (
        <div key={index} className="space-y-3">
          <h3 className="font-semibold">{list.label}</h3>
          {list.status === "LoadingFirstPage" && (
            <p role="status">{t("checklists.loading")}</p>
          )}
          {list.results.length === 0 && list.status !== "LoadingFirstPage" && (
            <p className="text-sm text-gray-500">{t("quality.noStandard")}</p>
          )}
          {list.results.map((row) => {
            const mutable =
              (!propertyId || row.scopePropertyId === propertyId) &&
              context?.active !== false;
            const applicable =
              row.applicability.jobTypes.includes(jobType) &&
              row.applicability.propertyTypes.includes(actualType);
            return (
              <article key={row._id} className="card space-y-3">
                <h4 className="font-semibold break-words">{row.name}</h4>
                {selected === row._id && (
                  <p className="text-sm text-primary-700">
                    {t("quality.currentBinding")}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    className="btn-secondary touch-target"
                    onClick={() => setPreview(row._id)}
                  >
                    {t("checklists.preview")}
                  </button>
                  {!archived && mutable && (
                    <button
                      className="btn-secondary touch-target"
                      onClick={() => edit(row._id)}
                    >
                      {t("common.edit")}
                    </button>
                  )}
                  {mutable && (
                    <button
                      className="btn-secondary touch-target"
                      disabled={pending}
                      onClick={() => {
                        if (window.confirm(t("checklists.archiveHelp")))
                          void act(() =>
                            archived
                              ? restore({ ...auth, definitionId: row._id })
                              : archive({ ...auth, definitionId: row._id }),
                          );
                      }}
                    >
                      {t(
                        archived ? "checklists.restore" : "checklists.archive",
                      )}
                    </button>
                  )}
                  {!archived && applicable && (
                    <button
                      className="btn-primary touch-target"
                      disabled={
                        pending ||
                        selected === row._id ||
                        Boolean(propertyId && !context) ||
                        context?.active === false
                      }
                      onClick={() =>
                        act(() => bind({ ...scope, definitionId: row._id }))
                      }
                    >
                      {t("quality.bind")}
                    </button>
                  )}
                  {propertyId &&
                    !row.scopePropertyId &&
                    !archived &&
                    applicable && (
                      <button
                        className="btn-secondary touch-target"
                        disabled={pending || context?.active === false}
                        onClick={() =>
                          act(async () => {
                            const result = await copy({
                              ...auth,
                              propertyId,
                              sourceDefinitionId: row._id,
                            });
                            edit(result.definitionId);
                          })
                        }
                      >
                        {t("quality.propertyCopy")}
                      </button>
                    )}
                </div>
              </article>
            );
          })}
          {list.status === "CanLoadMore" && (
            <button
              className="btn-secondary touch-target"
              onClick={() => list.loadMore(20)}
            >
              {t("checklists.loadMore")}
            </button>
          )}
        </div>
      ))}
    </section>
  );
}
function StandardEditor({
  definitionId,
  done,
}: {
  definitionId: Id<"checklistDefinitions">;
  done: () => void;
}) {
  const auth = { sessionToken: getStaffSessionToken() },
    record = useQuery(api.queries.checklistDefinitions.get, {
      ...auth,
      definitionId,
    }),
    publish = useMutation(api.mutations.checklistDefinitions.publishRevision);
  const { t } = useTranslation();
  if (!record) return <p role="status">{t("checklists.loading")}</p>;
  return (
    <ExistingEditor
      initial={record.revision}
      revisionId={record.revision._id}
      canReloadLatest={record.definition.state === "active"}
      done={done}
      save={async (content, expectedRevisionId) => {
        await publish({ ...auth, definitionId, content, expectedRevisionId });
        done();
      }}
    />
  );
}
function StandardPreview({
  definitionId,
  done,
}: {
  definitionId: Id<"checklistDefinitions">;
  done: () => void;
}) {
  const { t } = useTranslation(),
    record = useQuery(api.queries.checklistDefinitions.get, {
      sessionToken: getStaffSessionToken(),
      definitionId,
    });
  return (
    <div className="space-y-4">
      <button className="btn-secondary touch-target" onClick={done}>
        {t("checklists.back")}
      </button>
      {record && (
        <>
          <h2 className="text-xl font-bold">{record.revision.name}</h2>
          <ChecklistPreview
            inspection
            sections={record.revision.sections}
            referenceContext={{
              kind: "configuration",
              revisionId: record.revision._id,
            }}
          />
        </>
      )}
    </div>
  );
}
