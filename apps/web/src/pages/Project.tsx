import {
  type ProjectColumn,
  projectColumns,
  projectImportColumns,
  validateProjectColumns,
} from "@crm/domain";
import {
  Building,
  ClipboardPaste,
  Download,
  FileDown,
  FileImage,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  Share2,
  Trash2,
  Upload,
} from "lucide-react";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import {
  useDeleteProject,
  useDeleteUnit,
  useDeleteUnits,
  useFloorPlan,
  useImportUnits,
  useProject,
  useSaveUnit,
  useUnitStatus,
  useUpdateProject,
} from "../api/modules";
import type { Project, ProjectResponse, ProjectUnit, UnitFields } from "../api/types";
import { Modal } from "../components/Modal";
import { MoneyInput } from "../components/MoneyInput";
import { EmptyState, ErrorPanel, LoadingPage } from "../components/PageState";
import { ProjectColumnsEditor } from "../components/ProjectColumnsEditor";
import { useToast } from "../components/Toast";
import { canShareFile, saveBlob, shareFile } from "../lib/files";
import { dateTime } from "../lib/format";
import { sanitizeHuf, sanitizeMillions } from "../lib/money";
import { openPdf } from "../lib/pdf-viewer";
import { exportProjectPdf, ORIENT_STATUS_LABEL, type OrientExport } from "../lib/project-pdf";
import { parseUnitRows, suggestTotal } from "../lib/project-units";

type Action = "reserve" | "release" | "sell";

const STATUS_TONE: Record<string, string> = {
  available: "chip chip-ok",
  reserved: "chip chip-danger",
  sold: "chip chip-dark",
};

const CONFIRM: Record<Action, (code: string, noun: string) => string> = {
  reserve: (code, noun) => `Biztosan lefoglalod a(z) ${code} ${noun}t?`,
  sell: (code, noun) => `Biztosan ELADVA státuszra állítod a(z) ${code} ${noun}t?`,
  release: (code, noun) => `Biztosan visszavonod a(z) ${code} ${noun} foglalását?`,
};

const DONE: Record<Action, string> = {
  reserve: "A tétel lefoglalva.",
  sell: "A tétel ELADVA státuszba került.",
  release: "A foglalás visszavonva.",
};

const errorText = (cause: unknown, fallback: string) =>
  cause instanceof Error ? cause.message : fallback;

/** A régi /orient cím az Orient Park projektoldalára mutat. */
export function OrientRedirect() {
  return <Navigate to="/projektek/orient" replace />;
}

/** Egy tételprojekt: tételek állapota, foglalás / eladás, PDF-export, alaprajzok; adminnak szerkesztés. */
export function ProjectPage() {
  const { projectId = "" } = useParams();
  const { data, isLoading, error, refetch, isFetching } = useProject(projectId);
  const change = useUnitStatus(projectId);
  const bulkRemove = useDeleteUnits(projectId);
  const [selection, setSelection] = useState<{ projectId: string; ids: string[] }>({
    projectId,
    ids: [],
  });
  const selectedIds = selection.projectId === projectId ? selection.ids : [];
  const [deleteConfirmation, setDeleteConfirmation] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const toast = useToast();
  const [filter, setFilter] = useState<"all" | "available" | "reserved" | "sold">("all");
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState<{ unit: ProjectUnit; action: Action } | null>(null);
  const [pdf, setPdf] = useState<OrientExport | null>(null);
  const [editing, setEditing] = useState<ProjectUnit | "new" | null>(null);
  const [importing, setImporting] = useState(false);
  const [settings, setSettings] = useState(false);
  const [plan, setPlan] = useState<ProjectUnit | null>(null);

  const units = data?.units ?? [];
  const counts = useMemo(
    () => ({
      available: units.filter((unit) => unit.status === "available").length,
      reserved: units.filter((unit) => unit.status === "reserved").length,
      sold: units.filter((unit) => unit.status === "sold").length,
    }),
    [units],
  );

  if (isLoading) return <LoadingPage label="Tétellista betöltése…" />;
  if (error || !data) return <ErrorPanel error={error} onRetry={() => refetch()} />;

  const { project, viewer } = data;
  const columns = projectColumns(project.columns).filter((column) => column.visible);
  const admin = viewer.role === "admin";
  const needle = query.trim().toLowerCase();
  const visible = units.filter(
    (unit) =>
      (filter === "all" || unit.status === filter) &&
      (!needle ||
        columns
          .filter((column) => column.key === "code" || column.key === "building")
          .map((column) => unit[column.key])
          .join(" ")
          .toLowerCase()
          .includes(needle)),
  );

  const selectedUnits = units.filter((unit) => selectedIds.includes(unit.id));
  const allSelected = visible.length > 0 && visible.every((unit) => selectedIds.includes(unit.id));
  const clearSelection = () => setSelection({ projectId, ids: [] });
  function toggleUnit(id: string, checked: boolean) {
    setSelection((current) => {
      const ids = current.projectId === projectId ? current.ids : [];
      return { projectId, ids: checked ? [...ids, id] : ids.filter((value) => value !== id) };
    });
  }
  function deleteSelected() {
    setDeleteError("");
    bulkRemove.mutate(
      selectedUnits.map((unit) => unit.id),
      {
        onSuccess: () => {
          toast(`${selectedUnits.length} tétel törölve.`);
          clearSelection();
          setDeleteConfirmation(null);
        },
        onError: (cause) => setDeleteError(errorText(cause, "A törlés nem sikerült.")),
      },
    );
  }

  function confirm() {
    if (!pending) return;
    const { unit, action } = pending;
    change.mutate(
      { action, unitId: unit.id },
      {
        onSuccess: () => toast(DONE[action]),
        onError: (cause) => toast(errorText(cause, "A művelet nem sikerült."), "error"),
        onSettled: () => setPending(null),
      },
    );
  }

  function exportPdf() {
    try {
      setPdf(exportProjectPdf(project, units));
    } catch {
      toast("A PDF export nem készíthető el. Kérlek, próbáld újra.", "error");
    }
  }

  function showPlan(unit: ProjectUnit) {
    if (unit.floorPlanType === "application/pdf")
      openPdf(unit.floorPlanUrl, `${unit.code} alaprajz`);
    else setPlan(unit);
  }

  return (
    <>
      <div className="page-head">
        <div className="page-head-text">
          <p className="eyebrow">Projektek · {project.name}</p>
          <h1>
            {project.name}
            {project.active ? null : <span className="chip chip-neutral head-chip">Archivált</span>}
          </h1>
          {project.description ? <p>{project.description}</p> : null}
        </div>
        <div className="page-actions">
          <button type="button" className="btn" disabled={!units.length} onClick={exportPdf}>
            <FileDown size={16} /> PDF export
          </button>
          <button
            type="button"
            className="btn btn-icon"
            disabled={isFetching}
            aria-label="Frissítés"
            title="Frissítés"
            onClick={() => void refetch()}
          >
            <RefreshCw size={16} className={isFetching ? "spin" : undefined} />
          </button>
          {admin ? (
            <>
              <button
                type="button"
                className="btn btn-icon"
                aria-label="Projekt beállításai"
                title="Projekt beállításai"
                onClick={() => setSettings(true)}
              >
                <Settings2 size={16} />
              </button>
              <button type="button" className="btn" onClick={() => setImporting(true)}>
                <ClipboardPaste size={16} /> Beillesztés
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
                <Plus size={16} /> Új tétel
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="card filter-card unit-filters">
        <fieldset className="segmented segmented-wide">
          <legend className="sr-only">Állapot szerinti szűrés</legend>
          {(
            [
              ["all", "Mind", units.length],
              ["available", "Szabad", counts.available],
              ["reserved", "Foglalt", counts.reserved],
              ["sold", "Eladva", counts.sold],
            ] as const
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => {
                setFilter(value);
                clearSelection();
              }}
            >
              {label} <span className="seg-count">{count}</span>
            </button>
          ))}
        </fieldset>
        <label className="search-field unit-search">
          <Search size={16} aria-hidden />
          <input
            className="input"
            type="search"
            placeholder={
              columns
                .filter((column) => column.key === "code" || column.key === "building")
                .map((column) => column.label)
                .join(" vagy ") + "…"
            }
            aria-label="Keresés a tételek között"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              clearSelection();
            }}
          />
        </label>
      </div>

      {admin && selectedUnits.length > 0 ? (
        <div className="card project-selection-bar">
          <span>{selectedUnits.length} tétel kijelölve</span>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={bulkRemove.isPending}
            onClick={clearSelection}
          >
            Kijelölés törlése
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={bulkRemove.isPending}
            onClick={() => {
              setDeleteError("");
              setDeleteConfirmation(project.id);
            }}
          >
            <Trash2 size={16} /> Kijelöltek törlése
          </button>
        </div>
      ) : null}
      {visible.length ? (
        <div className="card table-wrap">
          <table className="table orient-table">
            <thead>
              <tr>
                {admin ? (
                  <th className="unit-selection-cell">
                    <input
                      type="checkbox"
                      aria-label="Összes látható tétel kijelölése"
                      checked={allSelected}
                      ref={(node) => {
                        if (node) node.indeterminate = selectedUnits.length > 0 && !allSelected;
                      }}
                      disabled={bulkRemove.isPending || visible.length > 300}
                      title={
                        visible.length > 300
                          ? "Legfeljebb 300 tétel törölhető egyszerre; szűkítsd a listát."
                          : undefined
                      }
                      onChange={(event) =>
                        setSelection({
                          projectId,
                          ids: event.target.checked ? visible.map((unit) => unit.id) : [],
                        })
                      }
                    />
                  </th>
                ) : null}
                {columns.map((column) => (
                  <th
                    key={column.key}
                    className={
                      ["areaSqm", "terraceSqm", "totalSqm", "price"].includes(column.key)
                        ? "num"
                        : undefined
                    }
                  >
                    {column.label}
                  </th>
                ))}
                <th className="actions-head">
                  <span className="sr-only">Művelet</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((unit) => (
                <UnitRow
                  key={unit.id}
                  unit={unit}
                  columns={columns}
                  viewer={viewer}
                  selected={selectedIds.includes(unit.id)}
                  selectionDisabled={
                    bulkRemove.isPending ||
                    (selectedUnits.length >= 300 && !selectedIds.includes(unit.id))
                  }
                  onSelect={(checked) => toggleUnit(unit.id, checked)}
                  busy={bulkRemove.isPending || (change.isPending && pending?.unit.id === unit.id)}
                  onAction={(action) => setPending({ unit, action })}
                  onEdit={() => setEditing(unit)}
                  onPlan={() => showPlan(unit)}
                />
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card">
          <EmptyState icon={<Building size={24} className="muted" />} title="Nincs ilyen tétel">
            {units.length
              ? "Módosíts a szűrésen."
              : admin
                ? "A tétellista üres. Vegyél fel tételt, vagy illeszd be egy táblázatból."
                : "A tétellista még üres."}
          </EmptyState>
        </div>
      )}

      <Modal
        open={!!pending}
        narrow
        title="Megerősítés"
        onClose={() => setPending(null)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setPending(null)}>
              Mégsem
            </button>
            <button
              type="button"
              className={pending?.action === "reserve" ? "btn btn-primary" : "btn btn-danger"}
              disabled={change.isPending}
              onClick={confirm}
            >
              {change.isPending ? "Mentés…" : "Igen"}
            </button>
          </>
        }
      >
        <p>
          {pending
            ? CONFIRM[pending.action](pending.unit.code, project.columns ? "tétel" : "lakás")
            : ""}
        </p>
      </Modal>

      <Modal
        open={deleteConfirmation === project.id}
        narrow
        title="Kijelölt tételek törlése"
        onClose={() => {
          if (!bulkRemove.isPending) setDeleteConfirmation(null);
        }}
        footer={
          <>
            {deleteError ? (
              <p role="alert" className="dialog-submit-error">
                {deleteError}
              </p>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost"
              disabled={bulkRemove.isPending}
              onClick={() => setDeleteConfirmation(null)}
            >
              Mégsem
            </button>
            <button
              type="button"
              className="btn btn-danger"
              disabled={bulkRemove.isPending || !selectedUnits.length}
              onClick={deleteSelected}
            >
              {bulkRemove.isPending ? "Törlés…" : `${selectedUnits.length} tétel végleges törlése`}
            </button>
          </>
        }
      >
        <p>
          Biztosan törlöd a kijelölt {selectedUnits.length} tételt? A foglalási adataik és az
          alaprajzaik is véglegesen törlődnek.
        </p>
        {selectedUnits.some((unit) => unit.status !== "available") ? (
          <p>Foglalt vagy eladott tétel is szerepel a kijelölésben.</p>
        ) : null}
        <ul className="bulk-delete-preview">
          {selectedUnits.map((unit) => (
            <li key={unit.id}>
              {unit.code} · {ORIENT_STATUS_LABEL[unit.status] ?? unit.status}
            </li>
          ))}
        </ul>
      </Modal>
      {editing ? (
        <UnitDialog
          projectId={project.id}
          columns={project.columns}
          unit={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {importing ? (
        <ImportDialog
          projectId={project.id}
          columns={project.columns}
          onClose={() => setImporting(false)}
        />
      ) : null}
      {settings ? <ProjectSettings data={data} onClose={() => setSettings(false)} /> : null}
      {plan ? (
        <Modal open wide title={`${plan.code} – alaprajz`} onClose={() => setPlan(null)}>
          <img
            className="floor-plan-image"
            src={plan.floorPlanUrl}
            alt={`${plan.code} alaprajza`}
          />
        </Modal>
      ) : null}
      {pdf ? <PdfPreview project={project} pdf={pdf} onClose={() => setPdf(null)} /> : null}
    </>
  );
}

function UnitRow({
  selected,
  selectionDisabled,
  onSelect,
  columns,
  unit,
  viewer,
  busy,
  onAction,
  onEdit,
  onPlan,
}: {
  selected: boolean;
  selectionDisabled: boolean;
  onSelect: (checked: boolean) => void;
  columns: ProjectColumn[];
  unit: ProjectUnit;
  viewer: ProjectResponse["viewer"];
  busy: boolean;
  onAction: (action: Action) => void;
  onEdit: () => void;
  onPlan: () => void;
}) {
  const admin = viewer.role === "admin";
  const mine = unit.reservedById !== "" && unit.reservedById === viewer.id;
  return (
    <tr data-status={unit.status} data-selected={selected || undefined}>
      {admin ? (
        <td className="unit-selection-cell" data-label="Kijelölés">
          <input
            type="checkbox"
            aria-label={`${unit.code} kijelölése`}
            checked={selected}
            disabled={selectionDisabled}
            onChange={(event) => onSelect(event.target.checked)}
          />
        </td>
      ) : null}
      {columns.map((column) => (
        <td
          key={column.key}
          data-label={column.label}
          className={
            column.key === "price"
              ? "num orient-price"
              : ["areaSqm", "terraceSqm", "totalSqm"].includes(column.key)
                ? "num"
                : undefined
          }
        >
          {column.key === "code" ? (
            <span className="unit-code">
              <b>{unit.code}</b>
              {unit.floorPlanUrl ? (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost btn-icon plan-link"
                  aria-label={`${unit.code} alaprajza`}
                  title="Alaprajz megtekintése"
                  onClick={onPlan}
                >
                  <FileImage size={15} />
                </button>
              ) : null}
            </span>
          ) : column.key === "status" ? (
            <span className="orient-status">
              <span className={STATUS_TONE[unit.status] ?? "chip chip-neutral"}>
                {ORIENT_STATUS_LABEL[unit.status] ?? unit.status}
              </span>
              {unit.status === "reserved" && unit.reservedByName ? (
                <span className="cell-sub">
                  {unit.reservedByName}
                  {unit.reservedAt ? ` · ${dateTime(unit.reservedAt)}` : ""}
                </span>
              ) : null}
              {unit.status === "sold" && unit.soldAt ? (
                <span className="cell-sub">
                  {unit.soldByName ? `${unit.soldByName} · ` : ""}
                  {dateTime(unit.soldAt)}
                </span>
              ) : null}
            </span>
          ) : column.key === "floor" ? (
            unit.floor ? (
              `${unit.floor}.`
            ) : (
              "—"
            )
          ) : (
            unit[column.key] || "—"
          )}
        </td>
      ))}
      <td className="unit-actions-cell">
        <div className="unit-actions">
          {unit.status === "available" ? (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busy}
              onClick={() => onAction("reserve")}
            >
              Lefoglalom
            </button>
          ) : null}
          {unit.status === "reserved" && (mine || admin) ? (
            <>
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => onAction("release")}
              >
                Felszabadítom
              </button>
              <button
                type="button"
                className="btn btn-sm btn-dark"
                disabled={busy}
                onClick={() => onAction("sell")}
              >
                Eladva
              </button>
            </>
          ) : null}
          {unit.status === "sold" && admin ? (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy}
              onClick={() => onAction("release")}
            >
              Visszaállítom
            </button>
          ) : null}
          {admin ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost btn-icon"
              aria-label={`${unit.code} szerkesztése`}
              title="Szerkesztés"
              onClick={onEdit}
            >
              <Pencil size={15} />
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

const EMPTY: UnitFields = {
  building: "",
  code: "",
  floor: "",
  areaSqm: "",
  terraceSqm: "",
  totalSqm: "",
  price: "",
};

const FIELDS: { key: keyof UnitFields; label: string; hint?: string; required?: boolean }[] = [
  { key: "code", label: "Lakáskód", required: true },
  { key: "building", label: "Épület" },
  { key: "floor", label: "Emelet" },
  { key: "areaSqm", label: "Alapterület (m²)" },
  { key: "terraceSqm", label: "Terasz / erkély (m²)" },
  { key: "totalSqm", label: "Össz m²", hint: "Üresen hagyva: alapterület + terasz 50%-a." },
  { key: "price", label: "Ár (Ft)", hint: "Csak szám, pl. 89 071 500" },
];

/** Számmezők: az ár egész forint, a négyzetméterek tizedesvesszős számok. */
const MONEY_UNIT: Partial<Record<keyof UnitFields, "huf" | "million">> = {
  areaSqm: "million",
  terraceSqm: "million",
  totalSqm: "million",
  price: "huf",
};

const cleanUnitValue = (key: keyof UnitFields, value: string): string =>
  MONEY_UNIT[key] === "huf"
    ? sanitizeHuf(value)
    : MONEY_UNIT[key]
      ? sanitizeMillions(value)
      : value;

/** Lakás felvétele / szerkesztése (admin): adatok, alaprajz feltöltése, törlés. */
function UnitDialog({
  columns,
  projectId,
  unit,
  onClose,
}: {
  projectId: string;
  columns?: ProjectColumn[] | null;
  unit: ProjectUnit | null;
  onClose: () => void;
}) {
  const shownFields = FIELDS.filter((field) =>
    projectColumns(columns).some((column) => column.key === field.key && column.visible),
  ).map((field) => ({
    ...field,
    label: columns?.find((column) => column.key === field.key)?.label ?? field.label,
  }));
  const save = useSaveUnit(projectId);
  const remove = useDeleteUnit(projectId);
  const floorPlan = useFloorPlan(projectId);
  const toast = useToast();
  const initial = unit
    ? (Object.fromEntries(
        FIELDS.map((f) => [f.key, cleanUnitValue(f.key, unit[f.key])]),
      ) as UnitFields)
    : EMPTY;
  const [fields, setFields] = useState<UnitFields>(initial);
  const [file, setFile] = useState<File | null>(null);
  const [deleting, setDeleting] = useState(false);
  const dirty = !!file || FIELDS.some((f) => fields[f.key] !== initial[f.key]);
  const busy = save.isPending || floorPlan.isPending || remove.isPending;

  const set = (key: keyof UnitFields, value: string) =>
    setFields((current) => ({ ...current, [key]: value }));

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const payload = {
      ...fields,
      totalSqm:
        fields.totalSqm.trim() ||
        (shownFields.some((field) => field.key === "totalSqm") ? suggestTotal(fields) : ""),
    };
    try {
      const saved = await save.mutateAsync({ unitId: unit?.id, fields: payload });
      if (file) {
        const target = saved.units.find((u) => u.code === payload.code.trim().replace(/\s+/g, " "));
        if (target) await floorPlan.mutateAsync({ unitId: target.id, file });
      }
      toast(unit ? "A tétel adatai elmentve." : "Az új tétel felkerült a listára.");
      onClose();
    } catch (cause) {
      toast(errorText(cause, "A mentés nem sikerült."), "error");
    }
  }

  function removePlan() {
    if (!unit) return;
    floorPlan.mutate(
      { unitId: unit.id, file: null },
      {
        onSuccess: () => toast("Az alaprajz törölve."),
        onError: (cause) => toast(errorText(cause, "Az alaprajz törlése nem sikerült."), "error"),
      },
    );
  }

  function removeUnit() {
    if (!unit) return;
    remove.mutate(unit.id, {
      onSuccess: () => {
        toast(`A(z) ${unit.code} tétel törölve.`);
        onClose();
      },
      onError: (cause) => toast(errorText(cause, "A törlés nem sikerült."), "error"),
    });
  }

  return (
    <Modal
      open
      size="form"
      dirty={dirty && !busy}
      title={unit ? `${unit.code} szerkesztése` : "Új tétel"}
      onClose={onClose}
      footer={
        <>
          {unit ? (
            <button
              type="button"
              className="btn btn-danger dialog-foot-start"
              disabled={busy}
              onClick={() => setDeleting(true)}
            >
              <Trash2 size={16} /> Törlés
            </button>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Mégse
          </button>
          <button type="submit" form="unit-form" className="btn btn-primary" disabled={busy}>
            {busy ? "Mentés…" : "Mentés"}
          </button>
        </>
      }
    >
      <form id="unit-form" className="form-grid unit-form" onSubmit={(event) => void submit(event)}>
        {shownFields.map((field) => (
          <label key={field.key} className="field" htmlFor={`unit-${field.key}`}>
            <span className="field-label">
              {field.label}
              {field.required ? " *" : ""}
            </span>
            {MONEY_UNIT[field.key] ? (
              <MoneyInput
                id={`unit-${field.key}`}
                unit={MONEY_UNIT[field.key]}
                value={fields[field.key]}
                placeholder={field.key === "totalSqm" ? suggestTotal(fields) : undefined}
                onChange={(value) => set(field.key, value)}
              />
            ) : (
              <input
                id={`unit-${field.key}`}
                className="input"
                required={field.required}
                value={fields[field.key]}
                onChange={(event) => set(field.key, event.target.value)}
              />
            )}
            {field.hint ? <span className="field-hint">{field.hint}</span> : null}
          </label>
        ))}
        <div className="field full">
          <span className="field-label">Alaprajz</span>
          <div className="floor-plan-field">
            {unit?.floorPlanUrl && !file ? (
              <>
                <a className="btn btn-sm" href={unit.floorPlanUrl} target="_blank" rel="noreferrer">
                  <FileImage size={15} /> Jelenlegi alaprajz
                </a>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  disabled={busy}
                  onClick={removePlan}
                >
                  <Trash2 size={15} /> Eltávolítás
                </button>
              </>
            ) : null}
            <label className="btn btn-sm file-pick">
              <Upload size={15} />
              {file ? file.name : unit?.floorPlanUrl ? "Csere…" : "Fájl kiválasztása…"}
              <input
                type="file"
                className="sr-only"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </label>
          </div>
          <span className="field-hint">JPEG, PNG, WebP kép vagy PDF, legfeljebb 10 MB.</span>
        </div>
      </form>
      <Modal
        open={deleting}
        narrow
        title="Tétel törlése"
        onClose={() => setDeleting(false)}
        footer={
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setDeleting(false)}>
              Mégsem
            </button>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={removeUnit}>
              Végleges törlés
            </button>
          </>
        }
      >
        <p>
          Biztosan törlöd a(z) <b>{unit?.code}</b> tételt? A foglalási adatai és az alaprajza is
          törlődik.
        </p>
      </Modal>
    </Modal>
  );
}

/** Tétellista beillesztése Excelből / Google Táblázatból (admin). */
function ImportDialog({
  projectId,
  columns,
  onClose,
}: {
  projectId: string;
  columns?: ProjectColumn[] | null;
  onClose: () => void;
}) {
  const importUnits = useImportUnits(projectId);
  const [submitError, setSubmitError] = useState("");
  const toast = useToast();
  const [text, setText] = useState("");
  const importFields = projectImportColumns(columns);
  const parsed = useMemo(() => {
    try {
      return { rows: parseUnitRows(text, columns), error: "" };
    } catch (error) {
      return { rows: [], error: (error as Error).message };
    }
  }, [text, columns]);
  const rows = parsed.rows;

  function submit() {
    setSubmitError("");
    importUnits.mutate(rows, {
      onSuccess: () => {
        toast(`${rows.length} tétel felkerült a listára.`);
        onClose();
      },
      onError: (cause) => setSubmitError(errorText(cause, "A beillesztés nem sikerült.")),
    });
  }

  return (
    <Modal
      open
      wide
      dirty={!!text.trim() && !importUnits.isPending}
      title="Tételek beillesztése táblázatból"
      onClose={onClose}
      footer={
        <>
          {submitError ? (
            <p role="alert" className="dialog-submit-error">
              {submitError}
            </p>
          ) : null}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Mégse
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!rows.length || !!parsed.error || rows.length > 300 || importUnits.isPending}
            onClick={submit}
          >
            {importUnits.isPending ? "Mentés…" : `${rows.length || ""} tétel felvétele`}
          </button>
        </>
      }
    >
      <p className="muted import-help">
        Másold ki a sorokat Excelből vagy Google Táblázatból, és illeszd be ide. Oszlopsorrend:{" "}
        <b>{importFields.map((field) => field.label).join(" · ")}</b>. A fejlécsor kimaradhat.
        Egyszerre legfeljebb 300 tétel illeszthető be.
        {importFields.some((field) => field.key === "status")
          ? " Az állapot Szabad vagy üres lehet."
          : " Az új tételek Szabad állapottal indulnak."}
        {importFields.some((field) => field.key === "totalSqm")
          ? ` Az üres ${importFields.find((field) => field.key === "totalSqm")?.label} automatikusan számolódik.`
          : ""}
      </p>
      <textarea
        className="textarea import-text"
        rows={8}
        aria-label="Beillesztett sorok"
        placeholder={importFields
          .map(
            (field) =>
              ({
                building: "A",
                code: "P-012",
                floor: "1",
                status: "Szabad",
                areaSqm: "76,69",
                terraceSqm: "16,28",
                totalSqm: "84,83",
                price: "8 000 000 Ft",
              })[field.key],
          )
          .join("\t")}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setSubmitError("");
        }}
      />
      {parsed.error ? (
        <p role="alert" className="field-error">
          {parsed.error}
        </p>
      ) : null}
      {rows.length > 300 ? (
        <p role="alert">Legfeljebb 300 tétel illeszthető be egyszerre.</p>
      ) : null}
      {rows.length ? (
        <div className="table-wrap compact import-preview">
          <table className="table">
            <thead>
              <tr>
                {importFields.map((f) => (
                  <th key={f.key}>{f.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 8).map((row, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: az előnézet sorainak nincs saját azonosítója
                <tr key={index}>
                  {importFields.map((f) => (
                    <td key={f.key}>{f.key === "status" ? "SZABAD" : row[f.key] || "—"}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > 8 ? <p className="muted">…és még {rows.length - 8} sor.</p> : null}
        </div>
      ) : null}
    </Modal>
  );
}

/** Projekt neve, leírása, archiválás és (üres projektnél) törlés. */
function ProjectSettings({ data, onClose }: { data: ProjectResponse; onClose: () => void }) {
  const { project } = data;
  const update = useUpdateProject(project.id);
  const remove = useDeleteProject();
  const navigate = useNavigate();
  const toast = useToast();
  const [name, setName] = useState(project.name);
  const [description, setDescription] = useState(project.description);
  const [columns, setColumns] = useState<ProjectColumn[] | null>(project.columns ?? null);
  const dirty =
    name !== project.name ||
    description !== project.description ||
    JSON.stringify(columns) !== JSON.stringify(project.columns ?? null);

  function save(
    body: Partial<Pick<Project, "name" | "description" | "active" | "columns">>,
    done: string,
  ) {
    try {
      if (body.columns) body.columns = validateProjectColumns(body.columns);
    } catch (error) {
      toast((error as Error).message, "error");
      return;
    }
    update.mutate(body, {
      onSuccess: () => {
        toast(done);
        onClose();
      },
      onError: (cause) => toast(errorText(cause, "A mentés nem sikerült."), "error"),
    });
  }

  function removeProject() {
    remove.mutate(project.id, {
      onSuccess: () => {
        toast("A projekt törölve.");
        navigate("/projektek");
      },
      onError: (cause) => toast(errorText(cause, "A törlés nem sikerült."), "error"),
    });
  }

  return (
    <Modal
      open
      size="form"
      dirty={dirty && !update.isPending}
      title="Projekt beállításai"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Mégse
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!name.trim() || update.isPending}
            onClick={() => save({ name, description, columns }, "A projekt elmentve.")}
          >
            Mentés
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="field full">
          <span className="field-label">Projekt neve *</span>
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="field full">
          <span className="field-label">Leírás / árazási megjegyzés</span>
          <textarea
            className="textarea"
            rows={2}
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />
          <span className="field-hint">
            A tétellista fölött és a PDF-export fejlécében jelenik meg.
          </span>
        </label>
      </div>
      <ProjectColumnsEditor value={columns} onChange={setColumns} />
      <div className="settings-zone">
        <SettingsAction
          title={project.active ? "Archiválás" : "Visszaállítás"}
          text={
            project.active
              ? "Az archivált projekt eltűnik a munkatársak menüjéből; az adatai megmaradnak."
              : "A projekt újra megjelenik a munkatársak menüjében."
          }
        >
          <button
            type="button"
            className="btn btn-sm"
            disabled={update.isPending}
            onClick={() =>
              save(
                { active: !project.active },
                project.active ? "A projekt archiválva." : "A projekt újra aktív.",
              )
            }
          >
            {project.active ? "Archiválom" : "Visszaállítom"}
          </button>
        </SettingsAction>
        <SettingsAction
          title="Projekt törlése"
          text={
            project.counts.total
              ? "Csak üres projekt törölhető: előbb töröld a tételeket, vagy archiváld a projektet."
              : "Az üres projekt véglegesen törlődik."
          }
        >
          <button
            type="button"
            className="btn btn-sm btn-danger"
            disabled={!!project.counts.total || remove.isPending}
            onClick={removeProject}
          >
            <Trash2 size={15} /> Törlés
          </button>
        </SettingsAction>
      </div>
    </Modal>
  );
}

function SettingsAction({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="settings-action">
      <div>
        <b>{title}</b>
        <p className="muted">{text}</p>
      </div>
      {children}
    </div>
  );
}

function PdfPreview({
  project,
  pdf,
  onClose,
}: {
  project: Project;
  pdf: OrientExport;
  onClose: () => void;
}) {
  const toast = useToast();
  const [file] = useState(
    () => new File([pdf.blob], pdf.fileName, { type: "application/pdf", lastModified: Date.now() }),
  );
  const [shareable, setShareable] = useState(false);
  useEffect(() => setShareable(canShareFile(file)), [file]);

  async function share() {
    try {
      await shareFile(file, `${project.name} – szabad tételek`);
    } catch {
      toast("A PDF megosztása nem sikerült. Kérlek, próbáld újra.", "error");
    }
  }

  return (
    <Modal
      open
      wide
      title={`${project.name} – PDF-előnézet`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Bezárás
          </button>
          {shareable ? (
            <button type="button" className="btn" onClick={() => void share()}>
              <Share2 size={16} /> Megosztás / Küldés
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => saveBlob(pdf.blob, pdf.fileName)}
          >
            <Download size={16} /> PDF mentése
          </button>
        </>
      }
    >
      <div className="pdf-preview-pages">
        {pdf.previewPages.map((page, index) => (
          <img key={page.slice(-32)} src={page} alt={`${project.name} PDF ${index + 1}. oldal`} />
        ))}
      </div>
    </Modal>
  );
}
