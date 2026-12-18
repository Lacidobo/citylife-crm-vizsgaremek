import { CalendarClock, FilterX, Search as SearchIcon, UserPlus, Users } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useCrm } from "../api/crm";
import { LeadsTable } from "../components/LeadsTable";
import { OwnerScopeSwitch } from "../components/OwnerScopeSwitch";
import {
  buildSearchIndex,
  filterLeads,
  LEAD_SORTS,
  type LeadSort,
  type LeadStatusFilter,
  sortLeads,
  statusCounts,
} from "../lib/leads";
import { scopeLeads, useOwnerScope } from "../lib/owner-scope";
import { NewLeadDialog } from "./NewLead";

const STATUS_OPTIONS: { value: LeadStatusFilter; label: string }[] = [
  { value: "all", label: "Mind" },
  { value: "active", label: "Aktív" },
  { value: "open", label: "Nyitott" },
  { value: "viewing", label: "Megtekintés" },
  { value: "follow_up", label: "Utánkövetés" },
  { value: "closed", label: "Lezárt" },
];

const PAGE_SIZE = 60;

const parseSort = (value: string | null): LeadSort =>
  LEAD_SORTS.some((option) => option.value === value) ? (value as LeadSort) : "next";

const parseStatus = (value: string | null): LeadStatusFilter =>
  STATUS_OPTIONS.some((option) => option.value === value) ? (value as LeadStatusFilter) : "all";

export function Leads() {
  const { data } = useCrm();
  const [params, setParams] = useSearchParams();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [newLeadOpen, setNewLeadOpen] = useState(false);

  const q = params.get("q") ?? "";
  const status = parseStatus(params.get("status"));
  const dueOnly = params.get("due") === "1";
  // Az irányítópult „Új ügyfél ebben a hónapban” csempéje ?new=month címmel nyitja a listát.
  const newThisMonth = params.get("new") === "month";
  const sort = parseSort(params.get("sort"));
  const viewer = data?.viewer;
  const { scope, setScope } = useOwnerScope(viewer?.id ?? "");
  // Régi hivatkozás (?owner=kolléga, a csapat kártyákról): a nézet-hatókörré válik, és kikerül a címből.
  const ownerParam = params.get("owner");
  // biome-ignore lint/correctness/useExhaustiveDependencies: csak az új hivatkozás-paraméter számít
  useEffect(() => {
    if (!ownerParam) return;
    setScope(ownerParam);
    const next = new URLSearchParams(params);
    next.delete("owner");
    setParams(next, { replace: true });
  }, [ownerParam]);

  const update = (
    patch: Partial<Record<"q" | "status" | "owner" | "due" | "new" | "sort", string>>,
  ) => {
    const next = new URLSearchParams(params);
    for (const [key, value] of Object.entries(patch)) {
      if (!value || (key === "status" && value === "all") || (key === "sort" && value === "next"))
        next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  };

  // A rendezés nem szűrő: törléskor megmarad.
  const clear = () => {
    const next = new URLSearchParams();
    if (sort !== "next") next.set("sort", sort);
    setParams(next, { replace: true });
  };

  // Alapból a saját ügyfelek; a mindent látó felhasználó a nézetváltóval kérheti a teljes irodát.
  const leads = useMemo(
    () => (viewer ? scopeLeads(data?.leads ?? [], viewer, scope) : []),
    [data?.leads, viewer, scope],
  );
  // A felirat megmondja, melyik nézetet látod (saját / teljes iroda / kolléga).
  const scopeLabel =
    !viewer?.canViewAll || scope === "self"
      ? "a saját nézetben"
      : scope === "all"
        ? "a teljes irodában"
        : `${data?.team.find((member) => member.id === scope)?.name ?? "a kolléga"} nézetében`;
  const counts = useMemo(() => statusCounts(leads), [leads]);
  // Teljes szöveges keresés: az ügyfél minden adata, jegyzetei és párosított ingatlanai.
  const searchIndex = useMemo(
    () => buildSearchIndex(leads, data?.notes, data?.matches),
    [leads, data?.notes, data?.matches],
  );
  const filtered = useMemo(
    () =>
      sortLeads(
        filterLeads(
          leads,
          { q, status, ownerId: "", dueOnly, newThisMonth },
          undefined,
          searchIndex,
        ),
        sort,
      ),
    [leads, q, status, dueOnly, newThisMonth, sort, searchIndex],
  );
  // Egy ember nézetében minden sor ugyanazé: a Felelős oszlop csak a teljes irodánál hasznos.
  const showOwner = !!viewer?.canViewAll && scope === "all";
  const hidden = Math.max(0, filtered.length - limit);
  const hasFilters = !!(q || status !== "all" || dueOnly || newThisMonth);

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Ügyfélkezelés</p>
          <h1>Ügyfelek</h1>
          <p>
            {filtered.length} ügyfél
            {hasFilters ? ` a ${counts.all} rögzített ügyfélből` : ` ${scopeLabel}`}
            {counts.due ? ` · ${counts.due} esedékes utánkövetés` : ""}
          </p>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn btn-primary" onClick={() => setNewLeadOpen(true)}>
            <UserPlus size={16} /> Új ügyfél
          </button>
        </div>
      </div>

      <div className="card filter-card">
        <div className="filter-top">
          <div className="search-field">
            <SearchIcon size={17} aria-hidden="true" />
            <input
              className="input"
              type="search"
              value={q}
              onChange={(event) => update({ q: event.target.value })}
              placeholder="Keresés bármire: név, telefon, leírás, jegyzet, ingatlan…"
              aria-label="Keresés az ügyfelek között"
            />
          </div>
          <label className="inline-field">
            <span>Rendezés</span>
            <select
              className="select"
              value={sort}
              onChange={(event) => update({ sort: event.target.value })}
            >
              {LEAD_SORTS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="filter-row">
          <span className="filter-label">Állapot</span>
          <fieldset className="segmented">
            <legend className="sr-only">Állapot szerinti szűrés</legend>
            {STATUS_OPTIONS.map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={status === option.value}
                onClick={() => update({ status: option.value })}
              >
                {option.label}
                <span className="seg-count">
                  {option.value === "all" ? counts.all : counts[option.value]}
                </span>
              </button>
            ))}
          </fieldset>
          <button
            type="button"
            className={dueOnly ? "chip-toggle chip-toggle-on" : "chip-toggle"}
            aria-pressed={dueOnly}
            onClick={() => update({ due: dueOnly ? "" : "1" })}
          >
            <CalendarClock size={15} /> Csak esedékesek
            <span className="seg-count">{counts.due}</span>
          </button>
        </div>

        {data?.viewer.canViewAll ? (
          <div className="filter-row">
            <span className="filter-label">Kinek az ügyfelei</span>
            <OwnerScopeSwitch viewer={data.viewer} team={data.team} />
            <span className="muted filter-scope">{scopeLabel}</span>
          </div>
        ) : null}

        {hasFilters ? (
          <div className="filter-row filter-active">
            <span className="filter-label">Aktív szűrők</span>
            {q ? (
              <button type="button" className="chip chip-gold" onClick={() => update({ q: "" })}>
                „{q}” ×
              </button>
            ) : null}
            {status !== "all" ? (
              <button
                type="button"
                className="chip chip-gold"
                onClick={() => update({ status: "all" })}
              >
                {STATUS_OPTIONS.find((option) => option.value === status)?.label} ×
              </button>
            ) : null}
            {dueOnly ? (
              <button type="button" className="chip chip-gold" onClick={() => update({ due: "" })}>
                Csak esedékesek ×
              </button>
            ) : null}
            {newThisMonth ? (
              <button type="button" className="chip chip-gold" onClick={() => update({ new: "" })}>
                Ebben a hónapban rögzítve ×
              </button>
            ) : null}
            <button type="button" className="btn btn-sm btn-ghost" onClick={clear}>
              <FilterX size={14} /> Összes törlése
            </button>
          </div>
        ) : null}
      </div>

      <div className="card">
        {filtered.length ? (
          <>
            <LeadsTable leads={filtered.slice(0, limit)} showOwner={showOwner} />
            {hidden ? (
              <div className="load-more">
                <button
                  type="button"
                  className="btn"
                  onClick={() => setLimit((value) => value + PAGE_SIZE)}
                >
                  További {Math.min(hidden, PAGE_SIZE)} ügyfél megjelenítése
                </button>
                <span className="muted">
                  {limit} / {filtered.length} látható
                </span>
              </div>
            ) : null}
          </>
        ) : (
          <div className="empty">
            <Users size={24} className="muted" aria-hidden="true" />
            <strong>Nincs a szűrésnek megfelelő ügyfél</strong>
            <span>Próbálj más keresőszót, vagy töröld a szűrőket.</span>
            {hasFilters ? (
              <button type="button" className="btn btn-sm" onClick={clear}>
                Szűrők törlése
              </button>
            ) : null}
          </div>
        )}
      </div>
      {newLeadOpen ? <NewLeadDialog open onClose={() => setNewLeadOpen(false)} /> : null}
    </>
  );
}
