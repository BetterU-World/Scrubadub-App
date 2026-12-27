import { useState } from "react";
import { useQuery } from "convex/react";
import { useTranslation } from "react-i18next";
import { api } from "../../../../../convex/_generated/api";
import type { EstimateSelection } from "../../../../../convex/lib/estimateAddOns";
import { ErrorBoundary } from "@/components/shared/ErrorBoundary";
import type { EstimateAuth } from "./SmartEstimateBuilder";
import { EstimateNumber } from "./SmartEstimateFields";

type Basis = EstimateSelection["chargeBasis"];
const cadence = (basis: Basis) =>
  basis === "monthly" ? ("monthly" as const) : ("one_time" as const);
function CatalogExtras({
  auth,
  value,
  onChange,
  basis,
  disabled,
}: {
  auth: EstimateAuth;
  value: EstimateSelection[];
  onChange: (value: EstimateSelection[]) => void;
  basis: Basis;
  disabled: boolean;
}) {
  const { t, i18n } = useTranslation();
  const catalog = useQuery(api.queries.companyAddOns.forSales, auth);
  const [selected, setSelected] = useState("");
  const item = catalog?.find((c) => c._id === selected);
  function fromCatalog(
    c: NonNullable<typeof catalog>[number],
    prior?: EstimateSelection,
  ): EstimateSelection {
    const charge = prior?.chargeBasis ?? basis;
    return {
      line: {
        lineItemId: prior?.line.lineItemId ?? crypto.randomUUID(),
        sourceType: "catalog",
        sourceCompanyAddOnId: c._id,
        name: c.name,
        pricingMethod: c.pricingMethod,
        unitPriceCents: c.priceCents,
        unitLabel: c.pricingMethod === "per_unit" ? c.unitLabel : undefined,
        quantity:
          c.pricingMethod === "per_unit"
            ? (prior?.line.quantity ?? 1)
            : undefined,
        billingCadence: cadence(charge),
      },
      chargeBasis: charge,
      firstService: prior?.firstService,
      catalogVersion: c.selectionVersion,
    };
  }
  return (
    <div className="space-y-3">
      <label className="block text-sm">
        {t("estimateExtras.catalog")}
        <select
          className="input-field min-h-11"
          disabled={disabled}
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="">{t("proposals.addOns.chooseCatalog")}</option>
          {catalog?.map((c) => (
            <option key={c._id} value={c._id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="btn-secondary min-h-11"
        disabled={disabled || !item || value.length >= 50}
        onClick={() => {
          if (!item) return;
          const existing = value.find(
            (s) =>
              s.line.sourceType === "catalog" &&
              s.line.sourceCompanyAddOnId === item._id,
          );
          if (existing) {
            document
              .getElementById("estimate-extra-" + existing.line.lineItemId)
              ?.focus();
            return;
          }
          onChange([...value, fromCatalog(item)]);
        }}
      >
        {t("estimateExtras.addCatalog")}
      </button>
      {value
        .filter((s) => s.line.sourceType === "catalog")
        .map((s) => {
          const current = catalog?.find(
            (c) => c._id === s.line.sourceCompanyAddOnId,
          );
          if (
            catalog === undefined ||
            current?.selectionVersion === s.catalogVersion
          )
            return null;
          return (
            <div
              key={s.line.lineItemId}
              className="rounded-lg bg-amber-50 p-3 text-sm"
            >
              <p>
                {s.line.name}:{" "}
                {t(
                  current
                    ? "estimateExtras.changed"
                    : "estimateExtras.unavailable",
                )}
              </p>
              {current && (
                <button
                  type="button"
                  className="btn-secondary min-h-11 mt-2"
                  disabled={disabled}
                  onClick={() =>
                    onChange(
                      value.map((old) =>
                        old.line.lineItemId === s.line.lineItemId
                          ? fromCatalog(current, s)
                          : old,
                      ),
                    )
                  }
                >
                  {t("estimateExtras.refresh")} ·{" "}
                  {new Intl.NumberFormat(i18n.language, {
                    style: "currency",
                    currency: "USD",
                  }).format(current.priceCents / 100)}
                </button>
              )}
            </div>
          );
        })}
    </div>
  );
}

export function EstimateAddOnEditor({
  auth,
  value,
  onChange,
  basis,
  disabled,
  requested = [],
}: {
  auth: EstimateAuth;
  value: EstimateSelection[];
  onChange: (value: EstimateSelection[]) => void;
  basis: Basis;
  disabled: boolean;
  requested?: EstimateSelection[];
}) {
  const { t } = useTranslation();
  const [name, setName] = useState(""),
    [price, setPrice] = useState<number>();
  function edit(
    id: string,
    patch: Partial<EstimateSelection["line"]>,
    extra: Partial<EstimateSelection> = {},
  ) {
    onChange(
      value.map((s) =>
        s.line.lineItemId === id
          ? { ...s, ...extra, line: { ...s.line, ...patch } }
          : s,
      ),
    );
  }
  function move(index: number, direction: number) {
    const next = [...value];
    [next[index], next[index + direction]] = [
      next[index + direction],
      next[index],
    ];
    onChange(next);
  }
  return (
    <details className="card">
      <summary className="min-h-11 cursor-pointer font-semibold">
        {t("estimateExtras.title")} · {value.length}
      </summary>
      <div className="mt-4 space-y-4">
        <p className="text-sm text-gray-600">{t("estimateExtras.help")}</p>
        <ErrorBoundary
          recoverStaffSession
          fallback={<p role="alert">{t("estimateExtras.catalogFailed")}</p>}
        >
          <CatalogExtras
            auth={auth}
            value={value}
            onChange={onChange}
            basis={basis}
            disabled={disabled}
          />
        </ErrorBoundary>
        {requested.some(
          (s) =>
            !value.some(
              (p) =>
                p.line.sourceType === "request_snapshot" &&
                p.line.sourceClientRequestId === s.line.sourceClientRequestId &&
                p.line.sourceCompanyAddOnId === s.line.sourceCompanyAddOnId,
            ),
        ) && (
          <button
            className="btn-secondary min-h-11"
            disabled={disabled}
            type="button"
            onClick={() =>
              onChange([
                ...value,
                ...requested.filter(
                  (s) =>
                    !value.some(
                      (p) =>
                        p.line.sourceType === "request_snapshot" &&
                        p.line.sourceClientRequestId ===
                          s.line.sourceClientRequestId &&
                        p.line.sourceCompanyAddOnId ===
                          s.line.sourceCompanyAddOnId,
                    ),
                ),
              ])
            }
          >
            {t("estimateExtras.requested")}
          </button>
        )}
        <fieldset
          disabled={disabled}
          className="rounded-lg border p-3 space-y-3"
        >
          <legend className="px-1 font-medium">
            {t("estimateExtras.custom")}
          </legend>
          <label className="block text-sm">
            {t("estimateExtras.name")}
            <input
              className="input-field min-h-11"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <EstimateNumber
            label="estimateExtras.price"
            value={price}
            scale={100}
            onChange={setPrice}
          />
          <button
            className="btn-secondary min-h-11"
            type="button"
            disabled={!name.trim() || !price || value.length >= 50}
            onClick={() => {
              onChange([
                ...value,
                {
                  line: {
                    lineItemId: crypto.randomUUID(),
                    sourceType: "custom",
                    name: name.trim(),
                    pricingMethod: "flat",
                    unitPriceCents: price!,
                    billingCadence: cadence(basis),
                  },
                  chargeBasis: basis,
                },
              ]);
              setName("");
              setPrice(undefined);
            }}
          >
            {t("estimateExtras.addCustom")}
          </button>
        </fieldset>
        <ol className="space-y-4">
          {value.map((s, index) => (
            <li
              key={s.line.lineItemId}
              id={"estimate-extra-" + s.line.lineItemId}
              tabIndex={-1}
              className="rounded-lg border p-3 focus:outline-primary-500"
            >
              <fieldset disabled={disabled} className="space-y-3">
                <legend className="sr-only">{s.line.name}</legend>
                <label className="block text-sm">
                  {t("estimateExtras.name")}
                  <input
                    className="input-field min-h-11"
                    maxLength={80}
                    value={s.line.name}
                    onChange={(e) =>
                      edit(s.line.lineItemId, { name: e.target.value })
                    }
                  />
                </label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm">
                    {t("estimateExtras.method")}
                    <select
                      className="input-field min-h-11"
                      value={s.line.pricingMethod}
                      onChange={(e) => {
                        const method = e.target
                          .value as EstimateSelection["line"]["pricingMethod"];
                        edit(s.line.lineItemId, {
                          pricingMethod: method,
                          unitLabel:
                            method === "per_unit"
                              ? (s.line.unitLabel ??
                                t("estimateExtras.unitDefault"))
                              : undefined,
                          quantity:
                            method === "per_unit"
                              ? (s.line.quantity ?? 1)
                              : undefined,
                          finalizedPriceCents: undefined,
                        });
                      }}
                    >
                      {(["flat", "per_unit", "starting_at"] as const).map(
                        (method) => (
                          <option key={method} value={method}>
                            {t("estimateExtras.methods." + method)}
                          </option>
                        ),
                      )}
                    </select>
                  </label>
                  <EstimateNumber
                    label={
                      s.line.pricingMethod === "starting_at"
                        ? "estimateExtras.startingPrice"
                        : "estimateExtras.price"
                    }
                    scale={100}
                    value={s.line.unitPriceCents}
                    onChange={(n) =>
                      edit(s.line.lineItemId, { unitPriceCents: n ?? 0 })
                    }
                  />
                </div>
                {s.line.pricingMethod === "per_unit" && (
                  <div className="grid gap-3 sm:grid-cols-2">
                    <EstimateNumber
                      label="estimateExtras.quantity"
                      value={s.line.quantity}
                      scale={1}
                      onChange={(n) => edit(s.line.lineItemId, { quantity: n })}
                    />
                    <label className="block text-sm">
                      {t("estimateExtras.unit")}
                      <input
                        className="input-field min-h-11"
                        maxLength={40}
                        value={s.line.unitLabel ?? ""}
                        onChange={(e) =>
                          edit(s.line.lineItemId, { unitLabel: e.target.value })
                        }
                      />
                    </label>
                  </div>
                )}
                {s.line.pricingMethod === "starting_at" && (
                  <div>
                    <EstimateNumber
                      label="estimateExtras.finalPrice"
                      scale={100}
                      value={s.line.finalizedPriceCents}
                      onChange={(n) =>
                        edit(s.line.lineItemId, { finalizedPriceCents: n })
                      }
                    />
                    {s.line.finalizedPriceCents === undefined && (
                      <p className="text-sm text-amber-800">
                        {t("estimateExtras.pending")}
                      </p>
                    )}
                  </div>
                )}
                <label className="block text-sm">
                  {t("estimateExtras.charge")}
                  <select
                    className="input-field min-h-11"
                    value={s.chargeBasis}
                    onChange={(e) => {
                      const charge = e.target.value as Basis;
                      edit(
                        s.line.lineItemId,
                        { billingCadence: cadence(charge) },
                        {
                          chargeBasis: charge,
                          firstService:
                            charge === "one_time" ? s.firstService : undefined,
                        },
                      );
                    }}
                  >
                    {(["per_service", "one_time", "monthly"] as const).map(
                      (b) => (
                        <option key={b} value={b}>
                          {t("workspace.basis." + b)}
                        </option>
                      ),
                    )}
                  </select>
                </label>
                {s.chargeBasis === "one_time" && (
                  <label className="flex min-h-11 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={!!s.firstService}
                      onChange={(e) =>
                        edit(
                          s.line.lineItemId,
                          {},
                          { firstService: e.target.checked },
                        )
                      }
                    />
                    {t("estimateExtras.firstOnly")}
                  </label>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-secondary min-h-11"
                    disabled={index === 0}
                    aria-label={t("estimateExtras.up") + ": " + s.line.name}
                    onClick={() => move(index, -1)}
                  >
                    {t("estimateExtras.up")}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary min-h-11"
                    disabled={index === value.length - 1}
                    aria-label={t("estimateExtras.down") + ": " + s.line.name}
                    onClick={() => move(index, 1)}
                  >
                    {t("estimateExtras.down")}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary min-h-11"
                    onClick={() =>
                      onChange(
                        value.filter(
                          (p) => p.line.lineItemId !== s.line.lineItemId,
                        ),
                      )
                    }
                  >
                    {t("workspace.remove")}
                  </button>
                  {s.line.sourceType === "catalog" && (
                    <button
                      type="button"
                      className="btn-secondary min-h-11"
                      disabled={value.length >= 50}
                      onClick={() => {
                        if (
                          window.confirm(t("estimateExtras.duplicateConfirm"))
                        )
                          onChange([
                            ...value,
                            {
                              ...s,
                              line: {
                                ...s.line,
                                lineItemId: crypto.randomUUID(),
                              },
                            },
                          ]);
                      }}
                    >
                      {t("estimateExtras.distinct")}
                    </button>
                  )}
                </div>
              </fieldset>
            </li>
          ))}
        </ol>
      </div>
    </details>
  );
}
