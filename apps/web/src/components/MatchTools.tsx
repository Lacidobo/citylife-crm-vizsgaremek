import { normalizePropertyType, subtypeFor } from "@crm/domain";
import {
  AlertCircle,
  Check,
  Clock3,
  ExternalLink,
  Ghost,
  Globe2,
  LoaderCircle,
  Plus,
  Search,
  ShieldAlert,
} from "lucide-react";
import { type FormEvent, useEffect, useMemo, useState } from "react";
import { ApiError, api } from "../api/client";
import { useCrmAction } from "../api/crm";
import { usePhantomMatches } from "../api/modules";
import type { CrmAction, Lead, PhantomMatch, PropertyMatch } from "../api/types";
import { budgetLabel, dateTime } from "../lib/format";
import { useDirty } from "../lib/use-dirty";
import { Modal, ModalCancel } from "./Modal";
import { useToast } from "./Toast";

type SearchSource = "city_life" | "private";

interface SearchListing {
  title: string;
  url?: string;
  price?: string;
  location?: string;
  area?: string;
  lotSize?: string;
  rooms?: string;
  roomCount?: number | null;
  basics?: string;
  propertyType?: string;
  reason?: string;
  advertiser?: { name?: string; kind?: string };
}

interface SearchProgress {
  message?: string;
  pagesChecked?: number;
  totalPages?: number;
}

interface SearchPayload {
  status?: string;
  cached?: boolean;
  warning?: string;
  progress?: SearchProgress;
  search?: {
    results?: SearchListing[];
    unchecked?: SearchListing[];
    warning?: string;
    resultCount?: number;
    totalListings?: number;
    pagesChecked?: number;
    checkedAt?: string;
  };
}

interface SourceState {
  status: "idle" | "loading" | "success" | "error";
  payload: SearchPayload | null;
  error: string;
  progress?: SearchProgress;
  canResume?: boolean;
}

interface MatchPreset {
  sourceCategory: "city_life" | "private" | "phantom";
  title: string;
  reference?: string;
  url: string;
  price: string;
  area?: string;
  location?: string;
  propertyType?: string;
  roomCount?: string;
  floor?: string;
  condition?: string;
  basics: string;
  notes: string;
  listingOwnerName?: string;
}

const SOURCE_LABEL: Record<SearchSource, string> = {
  city_life: "City Life",
  private: "Ingatlan.com magánhirdetés",
};

const POLL_MS = 3_000;
const POLL_LIMIT_MS = 5 * 60 * 1000;
const OWNER_BATCH = 10;

/** A hirdetés kulcsa a szerver `listingKey` szabálya szerint (ingatlan.com/<azonosító>). */
export function listingKey(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
    const id = host === "ingatlan.com" ? parsed.pathname.match(/\/(\d+)\/?$/)?.[1] : undefined;
    return id
      ? `ingatlan.com/${id}`
      : `${host}${parsed.pathname.replace(/\/$/, "")}${parsed.search}`;
  } catch {
    return url.trim();
  }
}

export type MatchDialog = "manual" | "search" | null;

/** Párosítás-eszközök az ügyfélkartonon: kézi párosítás és a közös keresőablak (City Life, magánhirdetés, fantom). */
export function MatchTools({
  lead,
  matches,
  dialog,
  onDialog,
}: {
  lead: Lead;
  matches: PropertyMatch[];
  dialog: MatchDialog;
  onDialog: (next: MatchDialog) => void;
}) {
  return (
    <>
      <div className="row-wrap">
        {/* Bérlőnél nincs automatikus keresés: a források eladó ingatlanokat adnak. */}
        {lead.buyerDeal === "rent" ? null : (
          <button type="button" className="btn btn-sm" onClick={() => onDialog("search")}>
            <Search size={14} /> Keresés indítása
          </button>
        )}
        <button type="button" className="btn btn-sm btn-primary" onClick={() => onDialog("manual")}>
          <Plus size={14} /> Ingatlan hozzáadása
        </button>
      </div>

      {dialog === "manual" ? (
        <ManualMatchDialog lead={lead} onClose={() => onDialog(null)} />
      ) : null}
      {dialog === "search" ? (
        <SearchDialog lead={lead} matches={matches} onClose={() => onDialog(null)} />
      ) : null}
    </>
  );
}

function ManualMatchDialog({ lead, onClose }: { lead: Lead; onClose: () => void }) {
  const action = useCrmAction();
  const toast = useToast();
  const [values, setValues] = useState({
    sourceCategory: "city_life",
    title: "",
    url: "",
    reference: "",
    price: "",
    area: "",
    location: "",
    propertyType: "",
    roomCount: "",
    floor: "",
    condition: "",
    basics: "",
    notes: "",
    listingOwnerName: "",
  });
  const { dirty } = useDirty(values);
  const set = (key: keyof typeof values, value: string) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const submit = () => {
    if (!values.title.trim()) {
      toast("Az ingatlan megnevezése kötelező.", "error");
      return;
    }
    const body: CrmAction = {
      action: "create_match",
      leadId: lead.id,
      ...values,
      title: values.title.trim(),
    };
    action.mutate(body, {
      onSuccess: () => {
        toast("Az ingatlan párosítva.");
        onClose();
      },
      onError: (error) =>
        toast(error instanceof Error ? error.message : "A párosítás nem sikerült.", "error"),
    });
  };

  return (
    <Modal
      open
      title="Ingatlan kézi párosítása"
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <ModalCancel />
          <button
            type="button"
            className="btn btn-primary"
            disabled={action.isPending}
            onClick={submit}
          >
            Párosítás
          </button>
        </>
      }
    >
      <div className="form-grid">
        <label className="field">
          <span className="field-label">Forrás</span>
          <select
            className="select"
            value={values.sourceCategory}
            onChange={(event) => set("sourceCategory", event.target.value)}
          >
            <option value="city_life">City Life</option>
            <option value="private">Magánhirdető</option>
          </select>
        </label>
        <label className="field">
          <span className="field-label">Hirdető neve</span>
          <input
            className="input"
            value={values.listingOwnerName}
            onChange={(event) => set("listingOwnerName", event.target.value)}
            placeholder="City Life esetén automatikus"
          />
        </label>
        <label className="field full">
          <span className="field-label">Megnevezés *</span>
          <input
            className="input"
            value={values.title}
            onChange={(event) => set("title", event.target.value)}
            placeholder="Például: 3 szobás lakás, Belváros"
          />
        </label>
        <label className="field full">
          <span className="field-label">Hirdetés linkje</span>
          <input
            className="input"
            type="url"
            value={values.url}
            onChange={(event) => set("url", event.target.value)}
            placeholder="https://ingatlan.com/…"
          />
        </label>
        <label className="field">
          <span className="field-label">Azonosító</span>
          <input
            className="input"
            value={values.reference}
            onChange={(event) => set("reference", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Ár (Ft)</span>
          <input
            className="input"
            value={values.price}
            onChange={(event) => set("price", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Alapterület (m²)</span>
          <input
            className="input"
            value={values.area}
            onChange={(event) => set("area", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Szobaszám</span>
          <input
            className="input"
            value={values.roomCount}
            onChange={(event) => set("roomCount", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Helyszín</span>
          <input
            className="input"
            value={values.location}
            onChange={(event) => set("location", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Ingatlan típusa</span>
          <input
            className="input"
            value={values.propertyType}
            onChange={(event) => set("propertyType", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Emelet</span>
          <input
            className="input"
            value={values.floor}
            onChange={(event) => set("floor", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Állapot</span>
          <input
            className="input"
            value={values.condition}
            onChange={(event) => set("condition", event.target.value)}
          />
        </label>
        <label className="field full">
          <span className="field-label">Alapadatok</span>
          <input
            className="input"
            value={values.basics}
            onChange={(event) => set("basics", event.target.value)}
            placeholder="Például: tégla, 3. emelet, erkély"
          />
        </label>
        <label className="field full">
          <span className="field-label">Megjegyzés</span>
          <textarea
            className="textarea"
            value={values.notes}
            onChange={(event) => set("notes", event.target.value)}
          />
        </label>
      </div>
    </Modal>
  );
}

const leadCity = (lead: Lead) => lead.city || lead.location.split(",")[0]?.trim() || "";
const leadDistrict = (lead: Lead) =>
  lead.district || lead.location.split(",").slice(1).join(",").trim();

const typeLabel = (lead: Lead) =>
  [normalizePropertyType(lead.propertyType), subtypeFor(lead.propertyType, lead.propertySubtype)]
    .filter(Boolean)
    .join(" · ");

const resultKey = (source: SearchSource, url: string) => `${source}|${listingKey(url) || url}`;

/** A bekapcsolt keresési források az ügyféligény kapcsolói szerint (a régi enabledSearchSources). */
function enabledSources(lead: Pick<Lead, "searchCityLife" | "searchPrivate">): SearchSource[] {
  return [
    lead.searchCityLife !== false && "city_life",
    lead.searchPrivate === true && "private",
  ].filter((source): source is SearchSource => Boolean(source));
}

function idleStates(): Record<SearchSource, SourceState> {
  const idle: SourceState = { status: "idle", payload: null, error: "" };
  return { city_life: { ...idle }, private: { ...idle } };
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="ms-info-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

const SourcePill = ({ source }: { source: SearchSource }) => (
  <span className={`ms-pill ms-pill-${source}`}>{SOURCE_LABEL[source]}</span>
);

/** Ingatlankeresés az ügyféligény alapján: a bekapcsolt források párhuzamosan, plusz a belső fantom kínálat. */
function SearchDialog({
  lead,
  matches,
  onClose,
}: {
  lead: Lead;
  matches: PropertyMatch[];
  onClose: () => void;
}) {
  const action = useCrmAction();
  const toast = useToast();
  const { searchCityLife, searchPrivate } = lead;
  const sources = useMemo(
    () => enabledSources({ searchCityLife, searchPrivate }),
    [searchCityLife, searchPrivate],
  );
  const [states, setStates] = useState<Record<SearchSource, SourceState>>(idleStates);
  const [requestSequence, setRequestSequence] = useState(0);
  const [owners, setOwners] = useState<Record<string, string>>({});
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [selectedPhantomCodes, setSelectedPhantomCodes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const phantom = usePhantomMatches(lead.id);

  // A bekapcsolt források keresése nyitáskor és az „Találatok ellenőrzése” gombra, 3 mp-es lekérdezéssel.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a requestSequence szándékosan újraindítja a keresést
  useEffect(() => {
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const startedAt = Date.now();
    const initial = idleStates();
    for (const source of sources) initial[source] = { status: "loading", payload: null, error: "" };
    setStates(initial);
    setSelectedKeys([]);
    setSelectedPhantomCodes([]);
    setOwners({});

    /** A referensek tízesével (a szerver hívásonkénti korlátja), amíg az ablak nyitva van. */
    async function loadCityLifeOwners(found: SearchPayload) {
      const urls = [
        ...new Set(
          [...(found.search?.results ?? []), ...(found.search?.unchecked ?? [])]
            .map((listing) => listing.url ?? "")
            .filter(Boolean),
        ),
      ];
      for (let start = 0; start < urls.length && !cancelled; start += OWNER_BATCH) {
        try {
          const response = await api<{ owners?: Record<string, string> }>("/api/crm", {
            body: {
              action: "search_city_life_owners",
              leadId: lead.id,
              urls: urls.slice(start, start + OWNER_BATCH),
            },
          });
          if (!cancelled) setOwners((current) => ({ ...current, ...response.owners }));
        } catch {
          // A találati lista ettől még használható; a referens párosításkor újra beolvasható.
          return;
        }
      }
    }

    async function poll(source: SearchSource) {
      try {
        const response = await api<SearchPayload>("/api/crm", {
          body:
            source === "city_life"
              ? { action: "search_city_life", leadId: lead.id }
              : { action: "search_external_source", leadId: lead.id, searchSource: source },
        });
        if (cancelled) return;
        if (response.status === "running") {
          if (Date.now() - startedAt > POLL_LIMIT_MS) {
            setStates((current) => ({
              ...current,
              [source]: {
                status: "error",
                payload: null,
                error:
                  "A keresés a szokásosnál tovább tart. A Folytatás gomb ugyanennek a keresésnek az állapotát ellenőrzi.",
                canResume: true,
                progress: response.progress,
              },
            }));
            return;
          }
          setStates((current) => ({
            ...current,
            [source]: { status: "loading", payload: null, error: "", progress: response.progress },
          }));
          timers.push(setTimeout(() => void poll(source), POLL_MS));
          return;
        }
        if (!response.search) throw new Error("A kereső válasza nem olvasható.");
        setStates((current) => ({
          ...current,
          [source]: { status: "success", payload: response, error: "" },
        }));
        if (source === "city_life") void loadCityLifeOwners(response);
      } catch (error) {
        if (cancelled) return;
        setStates((current) => ({
          ...current,
          [source]: {
            status: "error",
            payload: null,
            error: error instanceof Error ? error.message : "A kapcsolat megszakadt.",
            // Végleges hiba (jogosultság, hiányzó kulcs, elutasított keresés): a folytatás nem segít.
            canResume: !(
              error instanceof ApiError &&
              (error.status === 401 ||
                error.status === 403 ||
                (error.body as { status?: string } | null)?.status === "failed")
            ),
          },
        }));
      }
    }

    for (const source of sources) void poll(source);
    void phantom.refetch();
    return () => {
      cancelled = true;
      for (const timer of timers) clearTimeout(timer);
    };
  }, [lead.id, sources, requestSequence]);

  const ownerOf = (listing: SearchListing) =>
    listing.advertiser?.name || (listing.url ? owners[listingKey(listing.url)] : "") || "";

  const pairedKeys = new Set(matches.map((match) => listingKey(match.url)).filter(Boolean));
  const pairedPhantomCodes = new Set(
    matches.filter((match) => match.sourceCategory === "phantom").map((match) => match.reference),
  );

  interface Candidate {
    source: SearchSource;
    listing: SearchListing;
    key: string;
    requiresReview: boolean;
  }
  const available: Candidate[] = sources.flatMap((source) => {
    const search = states[source].payload?.search;
    return [
      ...(search?.results ?? []).map((listing) => ({
        source,
        listing,
        key: resultKey(source, listing.url ?? ""),
        requiresReview: false,
      })),
      ...(search?.unchecked ?? []).map((listing) => ({
        source,
        listing,
        key: resultKey(source, listing.url ?? ""),
        requiresReview: true,
      })),
    ].filter((item) => !pairedKeys.has(listingKey(item.listing.url ?? "")));
  });
  const selected = available.filter((item) => selectedKeys.includes(item.key));
  const allSelected = available.length > 0 && selected.length === available.length;
  const loadingCount = sources.filter((source) => states[source].status === "loading").length;
  const completedCount = sources.filter((source) => states[source].status === "success").length;
  const totalResults = sources.reduce(
    (sum, source) => sum + (states[source].payload?.search?.resultCount ?? 0),
    0,
  );

  const presetFor = (source: SearchSource, listing: SearchListing, requiresReview = false) =>
    ({
      sourceCategory: source,
      title: listing.title,
      url: listing.url ?? "",
      price: listing.price ?? "",
      area: listing.area ?? "",
      location: listing.location ?? "",
      propertyType: listing.propertyType ?? "",
      roomCount: listing.rooms ?? (listing.roomCount ? String(listing.roomCount) : ""),
      basics: listing.basics ?? "",
      notes: requiresReview
        ? `${SOURCE_LABEL[source]} háttérkeresésből származó találat, üzletkötői ellenőrzés után párosítva.`
        : `${SOURCE_LABEL[source]} háttérkeresésből kiválasztva.`,
      listingOwnerName: ownerOf(listing),
    }) satisfies MatchPreset;

  const phantomPreset = (property: PhantomMatch): MatchPreset => ({
    sourceCategory: "phantom",
    reference: property.internalCode,
    title: property.title,
    url: "",
    price: property.price,
    area: property.area,
    location: [property.city, property.district, property.addressPartial]
      .filter(Boolean)
      .join(", "),
    propertyType: property.propertyType,
    roomCount: property.roomCount,
    floor: property.floor,
    condition: property.condition,
    basics: [
      property.addressPartial,
      property.area ? `${property.area} m²` : "",
      property.roomCount ? `${property.roomCount} szoba` : "",
    ]
      .filter(Boolean)
      .join(" · "),
    notes: "FANTOM – BELSŐ KÍNÁLAT. Nyilvánosan nem hirdethető.",
  });

  /** Párosítás; a lista nyitva marad, és nem indul új háttérkeresés. */
  async function addMatches(presets: MatchPreset[], onDone: () => void) {
    if (!presets.length || saving) return;
    setSaving(true);
    try {
      const body: CrmAction = { action: "create_matches", leadId: lead.id, matches: presets };
      await action.mutateAsync(body);
      toast(`${presets.length} ingatlan párosítva.`);
      onDone();
    } catch (error) {
      toast(error instanceof Error ? error.message : "A párosítás nem sikerült.", "error");
    } finally {
      setSaving(false);
    }
  }

  const pair = (items: Candidate[]) =>
    addMatches(
      items.map((item) => presetFor(item.source, item.listing, item.requiresReview)),
      () => {
        const saved = new Set(items.map((item) => item.key));
        setSelectedKeys((current) => current.filter((key) => !saved.has(key)));
      },
    );

  const pairPhantoms = (items: PhantomMatch[]) =>
    addMatches(items.map(phantomPreset), () => {
      const saved = new Set(items.map((item) => item.internalCode));
      setSelectedPhantomCodes((current) => current.filter((code) => !saved.has(code)));
    });

  const toggle = (key: string, checked: boolean) =>
    setSelectedKeys((current) =>
      checked ? [...new Set([...current, key])] : current.filter((item) => item !== key),
    );

  const failedCount = sources.filter((source) => states[source].status === "error").length;
  const statusText = !sources.length
    ? "Nincs kiválasztott keresési forrás"
    : loadingCount
      ? `${sources.length} forrásból ${loadingCount} keresése folyamatban`
      : [
          completedCount ? `${completedCount} forrás átnézve` : "",
          completedCount ? `${totalResults} megfelelő találat` : "",
          failedCount
            ? `${failedCount} forrás most nem adott találati listát (részletek lent)`
            : "",
        ]
          .filter(Boolean)
          .join(" · ");

  return (
    <Modal
      open
      wide
      title={`Ingatlankeresés · ${lead.name}`}
      onClose={onClose}
      footer={
        <>
          <span className="muted grow">
            {selected.length
              ? `${selected.length} kijelölve`
              : "Jelölj ki egy vagy több ingatlant."}
          </span>
          <button type="button" className="btn" onClick={onClose}>
            Bezárás
          </button>
          <button
            type="button"
            className="btn"
            disabled={loadingCount > 0 || saving || !sources.length}
            title="A 24 órán belüli mentett kereséseket új letöltés nélkül ellenőrzi."
            onClick={() => setRequestSequence((value) => value + 1)}
          >
            <Search size={14} /> Találatok ellenőrzése
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!selected.length || saving}
            onClick={() => void pair(selected)}
          >
            <Check size={14} /> {saving ? "Párosítás…" : "Kijelöltek párosítása"}
          </button>
        </>
      }
    >
      <div className="stack">
        <p className="muted ms-intro">
          <Globe2 size={15} /> A nyilvános források és a külön kezelt belső fantom kínálat az
          ügyféligény alapján, elkülönítve jelenik meg.
        </p>
        <div className="ms-sources">
          {sources.map((source) => (
            <SourcePill key={source} source={source} />
          ))}
          <span className="ms-pill ms-pill-phantom">FANTOM – BELSŐ</span>
        </div>
        <div className="ms-brief">
          <InfoRow label="Ingatlantípus" value={typeLabel(lead) || "Nincs megadva"} />
          <InfoRow label="Település" value={leadCity(lead) || "Egész település"} />
          <InfoRow label="Városrész" value={leadDistrict(lead) || "Egész település"} />
          <InfoRow label="Árkeret" value={budgetLabel(lead)} />
          <InfoRow
            label="Minimum alapterület"
            value={lead.minArea ? `${lead.minArea} négyzetméter` : "Nincs megadva"}
          />
          <InfoRow label="Minimum szobaszám" value={lead.roomCount || "Nincs megadva"} />
        </div>
        <p
          className={failedCount && !loadingCount ? "ms-status ms-status-warn" : "ms-status"}
          aria-live="polite"
        >
          {failedCount && !loadingCount ? <AlertCircle size={14} /> : <Search size={14} />}{" "}
          {statusText}
        </p>

        {!sources.length ? (
          <div className="notice notice-warn" role="alert">
            <AlertCircle size={18} />
            <div>
              <b>Nincs bekapcsolt forrás</b>
              <p>Az igény szerkesztése alatt válassz legalább egy keresési forrást.</p>
            </div>
          </div>
        ) : null}

        {sources.map((source) => (
          <SourceResults
            key={source}
            source={source}
            state={states[source]}
            pairedKeys={pairedKeys}
            selectedKeys={selectedKeys}
            saving={saving}
            ownerOf={ownerOf}
            onToggle={toggle}
            onPair={(listing, requiresReview = false) =>
              pair([
                {
                  source,
                  listing,
                  key: resultKey(source, listing.url ?? ""),
                  requiresReview,
                },
              ])
            }
            onResume={() => setRequestSequence((value) => value + 1)}
          />
        ))}

        <PhantomResults
          loading={phantom.isLoading || phantom.isFetching}
          error={
            phantom.error
              ? phantom.error instanceof Error
                ? phantom.error.message
                : "A fantom ingatlanok most nem tölthetők be."
              : ""
          }
          matches={phantom.data?.matches ?? []}
          pairedCodes={pairedPhantomCodes}
          selectedCodes={selectedPhantomCodes}
          saving={saving}
          onToggle={(code, checked) =>
            setSelectedPhantomCodes((current) =>
              checked ? [...new Set([...current, code])] : current.filter((item) => item !== code),
            )
          }
          onPair={pairPhantoms}
        />

        {available.length > 0 ? (
          <>
            <p className="notice ms-note">
              <Check size={15} /> Jelölj ki egy vagy több ingatlant akár több forrásból. A párosítás
              után a lista nyitva marad, és nem indul új háttérkeresés.
            </p>
            <label className="ms-select-all">
              <input
                type="checkbox"
                checked={allSelected}
                disabled={saving}
                onChange={(event) =>
                  setSelectedKeys(event.target.checked ? available.map((item) => item.key) : [])
                }
              />
              <span>Az összes még nem párosított találat kijelölése</span>
            </label>
          </>
        ) : null}
      </div>
    </Modal>
  );
}

function SourceResults({
  source,
  state,
  pairedKeys,
  selectedKeys,
  saving,
  ownerOf,
  onToggle,
  onPair,
  onResume,
}: {
  source: SearchSource;
  state: SourceState;
  pairedKeys: Set<string>;
  selectedKeys: string[];
  saving: boolean;
  ownerOf: (listing: SearchListing) => string;
  onToggle: (key: string, checked: boolean) => void;
  onPair: (listing: SearchListing, requiresReview?: boolean) => void;
  onResume: () => void;
}) {
  const search = state.payload?.search;
  const progressText = state.progress?.totalPages
    ? `${state.progress.pagesChecked ?? 0} / ${state.progress.totalPages} oldal beolvasva`
    : state.progress?.message || "A keresés előkészítése…";
  const results = search?.results ?? [];
  const unchecked = search?.unchecked ?? [];

  return (
    <section className="ms-section">
      <div className="ms-section-head">
        <div>
          <SourcePill source={source} />
          <strong>
            {source === "city_life"
              ? "Saját irodai kínálat"
              : "Csak tulajdonos által feladott hirdetések"}
          </strong>
        </div>
        {search ? (
          <small>
            {search.resultCount ?? results.length} megfelelő · {unchecked.length} ellenőrzendő
          </small>
        ) : null}
      </div>

      {state.status === "loading" ? (
        <div className="notice">
          <LoaderCircle size={20} className="spin" />
          <div>
            <b>Keresés folyamatban</b>
            <p>{progressText}</p>
          </div>
        </div>
      ) : null}

      {state.status === "error" ? (
        <div className="notice notice-warn" role="alert">
          <AlertCircle size={19} />
          <div>
            <b>Ez a forrás most nem adott találati listát</b>
            <p>{state.error}</p>
            {state.canResume ? (
              <button type="button" className="btn btn-sm" onClick={onResume}>
                Folytatás
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {state.status === "success" && search ? (
        <>
          <p className="ms-meta">
            <Clock3 size={14} /> Frissítve: {dateTime(search.checkedAt)}
            {search.pagesChecked ? ` · ${search.pagesChecked} oldal átnézve` : ""} · 24 órás
            gyorsítótár
          </p>
          {results.length ? (
            <div className="ms-table-wrap">
              <table className="ms-table">
                <thead>
                  <tr>
                    <th aria-label="Kijelölés" />
                    <th>#</th>
                    <th>Ingatlan</th>
                    <th>Ár</th>
                    <th>Típus</th>
                    <th>Helyszín</th>
                    <th>Alapterület</th>
                    <th>Telekméret</th>
                    <th>Szoba</th>
                    <th>Teendő</th>
                  </tr>
                </thead>
                <tbody>
                  {results.map((listing, index) => {
                    const paired = pairedKeys.has(listingKey(listing.url ?? ""));
                    const key = resultKey(source, listing.url ?? "");
                    return (
                      <tr key={key}>
                        <td>
                          <input
                            type="checkbox"
                            checked={!paired && selectedKeys.includes(key)}
                            disabled={paired || saving}
                            onChange={(event) => onToggle(key, event.target.checked)}
                            aria-label={`${listing.title} kijelölése`}
                          />
                        </td>
                        <td className="muted">{index + 1}</td>
                        <td>
                          <div className="ms-title">
                            <SourcePill source={source} />
                            <strong>{listing.title}</strong>
                            {listing.url ? (
                              <a
                                href={listing.url}
                                target="_blank"
                                rel="noreferrer"
                                aria-label="Hirdetés megnyitása"
                              >
                                <ExternalLink size={13} />
                              </a>
                            ) : null}
                            {source === "city_life" ? (
                              <small>
                                Referens: <b>{ownerOf(listing) || "betöltés…"}</b>
                              </small>
                            ) : null}
                            <small>{listing.reason}</small>
                          </div>
                        </td>
                        <td>
                          <strong>{listing.price}</strong>
                        </td>
                        <td>{listing.propertyType}</td>
                        <td>{listing.location || "—"}</td>
                        <td>{listing.area || "—"}</td>
                        <td>{listing.lotSize || "—"}</td>
                        <td>{listing.rooms || "—"}</td>
                        <td>
                          {paired ? (
                            <span className="ms-paired">
                              <Check size={14} /> Párosítva
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-sm btn-primary"
                              disabled={saving}
                              onClick={() => onPair(listing)}
                            >
                              <Plus size={14} /> Párosítom
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="notice">
              <Search size={19} />
              <div>
                <b>Nincs biztosan megfelelő {SOURCE_LABEL[source].toLowerCase()}</b>
                <p>A nem teljesen igazolható találatok külön, ellenőrzendőként szerepelnek.</p>
              </div>
            </div>
          )}

          {unchecked.length ? (
            <div className="ms-unchecked">
              <strong>Ellenőrzendő találatok ({unchecked.length})</strong>
              <span className="muted">
                Nyisd meg a hirdetést, ellenőrizd a hiányzó adatot, majd jelöld ki, ha párosítható
                az ügyfélhez.
              </span>
              {unchecked.map((item) => {
                const key = resultKey(source, item.url ?? "");
                const paired = pairedKeys.has(listingKey(item.url ?? ""));
                return (
                  <div
                    key={key}
                    className={paired ? "ms-unchecked-item is-paired" : "ms-unchecked-item"}
                  >
                    {!paired ? (
                      <input
                        type="checkbox"
                        checked={selectedKeys.includes(key)}
                        disabled={saving}
                        onChange={(event) => onToggle(key, event.target.checked)}
                        aria-label={`${item.title} ellenőrzés után kijelölése`}
                      />
                    ) : null}
                    <a href={item.url} target="_blank" rel="noreferrer">
                      <SourcePill source={source} />
                      <b>
                        {item.title} · {item.price}
                      </b>
                      {source === "city_life" ? (
                        <small>
                          Referens: <b>{ownerOf(item) || "betöltés…"}</b>
                        </small>
                      ) : null}
                      <small>{item.reason}</small>
                    </a>
                    {paired ? (
                      <span className="ms-paired">
                        <Check size={14} /> Párosítva
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={saving}
                        onClick={() => onPair(item, true)}
                      >
                        <Plus size={14} /> Párosítom
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : null}

          {search.warning ? (
            <p className="notice ms-note">
              <AlertCircle size={15} /> {search.warning}
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function PhantomResults({
  loading,
  error,
  matches,
  pairedCodes,
  selectedCodes,
  saving,
  onToggle,
  onPair,
}: {
  loading: boolean;
  error: string;
  matches: PhantomMatch[];
  pairedCodes: Set<string>;
  selectedCodes: string[];
  saving: boolean;
  onToggle: (code: string, checked: boolean) => void;
  onPair: (properties: PhantomMatch[]) => void;
}) {
  const available = matches.filter((property) => !pairedCodes.has(property.internalCode));
  const selected = available.filter((property) => selectedCodes.includes(property.internalCode));
  return (
    <section className="ms-section">
      <div className="ms-section-head">
        <div>
          <span className="ms-pill ms-pill-phantom">
            <Ghost size={13} /> FANTOM – BELSŐ
          </span>
          <strong>Nyilvánosan nem hirdethető belső kínálat</strong>
        </div>
        <div className="row-wrap">
          {!loading && !error ? <small>{matches.length} megfelelő találat</small> : null}
          {selected.length ? (
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={saving}
              onClick={() => onPair(selected)}
            >
              <Check size={14} /> {selected.length} kijelölt párosítása
            </button>
          ) : null}
        </div>
      </div>
      <p className="notice ms-note">
        <ShieldAlert size={16} /> A tulajdonos elérhetőségei nem kerülnek erre a találati felületre
        és nem másolódnak az ügyfél párosított ingatlanába.
      </p>
      {loading ? (
        <div className="notice">
          <LoaderCircle size={20} className="spin" />
          <span>A belső fantom kínálat illesztése folyamatban…</span>
        </div>
      ) : null}
      {error ? (
        <div className="notice notice-warn" role="alert">
          <AlertCircle size={19} />
          <span>{error}</span>
        </div>
      ) : null}
      {!loading && !error && !matches.length ? (
        <div className="notice">
          <Search size={19} />
          <span>Nincs az ügyféligénynek megfelelő aktív fantom ingatlan.</span>
        </div>
      ) : null}
      {!loading && matches.length ? (
        <div className="ms-phantom-grid">
          {matches.map((property) => {
            const paired = pairedCodes.has(property.internalCode);
            return (
              <article key={property.internalCode} className="ms-phantom-card">
                <div className="ms-phantom-image">
                  {property.imageUrl ? (
                    <img src={property.imageUrl} alt={`${property.internalCode} fantom ingatlan`} />
                  ) : (
                    <Ghost size={24} />
                  )}
                </div>
                <div className="ms-phantom-copy">
                  <div>
                    <span className="ms-code">{property.internalCode}</span>
                    <strong>{property.title}</strong>
                  </div>
                  <p>{property.shortDescription || property.reason}</p>
                  <dl>
                    <div>
                      <dt>Helyszín</dt>
                      <dd>
                        {[property.city, property.district, property.addressPartial]
                          .filter(Boolean)
                          .join(", ") || "—"}
                      </dd>
                    </div>
                    <div>
                      <dt>Ár</dt>
                      <dd>{property.price || "—"}</dd>
                    </div>
                    <div>
                      <dt>Alapterület</dt>
                      <dd>{property.area ? `${property.area} m²` : "—"}</dd>
                    </div>
                    <div>
                      <dt>Szoba</dt>
                      <dd>{property.roomCount || "—"}</dd>
                    </div>
                  </dl>
                  <span className="muted">
                    Felelős: <b>{property.managerName}</b> ({property.managerInitials})
                  </span>
                  <small>{property.reason}</small>
                </div>
                <div className="ms-phantom-actions">
                  {paired ? (
                    <span className="ms-paired">
                      <Check size={14} /> Párosítva
                    </span>
                  ) : (
                    <>
                      <label>
                        <input
                          type="checkbox"
                          checked={selectedCodes.includes(property.internalCode)}
                          disabled={saving}
                          onChange={(event) =>
                            onToggle(property.internalCode, event.target.checked)
                          }
                        />
                        <span>Kijelölöm</span>
                      </label>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        disabled={saving}
                        onClick={() => onPair([property])}
                      >
                        <Plus size={14} /> Párosítom
                      </button>
                    </>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

type MatchEditDraft = Pick<
  PropertyMatch,
  | "title"
  | "reference"
  | "url"
  | "price"
  | "area"
  | "location"
  | "propertyType"
  | "roomCount"
  | "floor"
  | "condition"
  | "basics"
  | "notes"
  | "listingOwnerName"
>;

const matchEditDraft = (match: PropertyMatch): MatchEditDraft => ({
  title: match.title,
  reference: match.reference,
  url: match.url,
  price: match.price,
  area: match.area,
  location: match.location,
  propertyType: match.propertyType,
  roomCount: match.roomCount,
  floor: match.floor,
  condition: match.condition,
  basics: match.basics,
  notes: match.notes,
  listingOwnerName: match.listingOwnerName,
});

const MATCH_EDIT_FIELDS: [keyof MatchEditDraft, string, string?][] = [
  ["reference", "Hirdetési referencia", "Például: CL-1234"],
  ["url", "URL / hirdetési link", "https://ingatlan.com/…"],
  ["price", "Ár"],
  ["area", "Alapterület"],
  ["location", "Helyszín"],
  ["propertyType", "Ingatlan típusa"],
  ["roomCount", "Szobaszám"],
  ["floor", "Emelet"],
  ["condition", "Állapot"],
  ["listingOwnerName", "Hirdetés referense"],
];

/** Egy párosított ingatlan adatainak szerkesztése (a régi MatchEditDialog); csak a megnevezés kötelező. */
export function MatchEditDialog({ match, onClose }: { match: PropertyMatch; onClose: () => void }) {
  const action = useCrmAction();
  const toast = useToast();
  const [draft, setDraft] = useState(() => matchEditDraft(match));
  const dirty = JSON.stringify(draft) !== JSON.stringify(matchEditDraft(match));

  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft.title.trim()) {
      toast("Az ingatlan megnevezése kötelező.", "error");
      return;
    }
    action.mutate(
      { action: "update_match", leadId: match.leadId, matchId: match.id, ...draft },
      {
        onSuccess: () => {
          toast("A párosított ingatlan adatai frissítve.");
          onClose();
        },
        onError: (error) =>
          toast(error instanceof Error ? error.message : "A mentés nem sikerült.", "error"),
      },
    );
  };

  return (
    <Modal
      open
      title="Ingatlan szerkesztése"
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <ModalCancel />
          <button
            type="submit"
            form="match-edit-form"
            className="btn btn-primary"
            disabled={action.isPending}
          >
            Mentés
          </button>
        </>
      }
    >
      <form id="match-edit-form" className="form-grid" onSubmit={save}>
        <p className="muted full">
          A módosítás ugyanazt a párosított ingatlanrekordot frissíti. Csak a megnevezés kötelező.
        </p>
        <label className="field full">
          <span className="field-label">Megnevezés *</span>
          <input
            className="input"
            value={draft.title}
            onChange={(event) => setDraft({ ...draft, title: event.target.value })}
          />
        </label>
        {MATCH_EDIT_FIELDS.map(([key, label, placeholder]) => (
          <label key={key} className="field">
            <span className="field-label">{label}</span>
            <input
              className="input"
              type={key === "url" ? "url" : "text"}
              value={draft[key]}
              placeholder={placeholder}
              onChange={(event) => setDraft({ ...draft, [key]: event.target.value })}
            />
          </label>
        ))}
        <label className="field full">
          <span className="field-label">Alapadatok</span>
          <input
            className="input"
            value={draft.basics}
            onChange={(event) => setDraft({ ...draft, basics: event.target.value })}
          />
        </label>
        <label className="field full">
          <span className="field-label">Megjegyzés</span>
          <textarea
            className="textarea"
            value={draft.notes}
            onChange={(event) => setDraft({ ...draft, notes: event.target.value })}
          />
        </label>
      </form>
    </Modal>
  );
}
