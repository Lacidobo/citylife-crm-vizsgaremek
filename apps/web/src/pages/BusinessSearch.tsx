import { subtypesByType } from "@crm/domain";
import { AlertTriangle, Briefcase, ExternalLink, Loader2, Search } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "../api/client";
import { useCrm } from "../api/crm";
import type { Lead } from "../api/types";
import { EmptyState } from "../components/PageState";
import { dateTime } from "../lib/format";

const PROPERTY_TYPES = [
  "Lakás",
  "Ház",
  "Telek",
  "Garázs",
  "Nyaraló",
  "Iroda",
  "Üzlethelyiség",
  "Vendéglátás",
  "Raktár",
  "Ipari",
  "Mezőgazdasági",
  "Fejlesztési terület",
  "Intézmény",
];

interface Criteria {
  propertyType: string;
  propertySubtype: string;
  city: string;
  district: string;
  minBudget: string;
  maxBudget: string;
  minArea: string;
  roomCount: string;
  livingRoomRequired: boolean;
  bedroomCount: string;
  floorPreference: string;
  elevatorRequired: boolean;
  balconyRequired: boolean;
  condition: string;
  requiredConditions: string;
}

interface BusinessListing {
  listingId: string;
  title: string;
  url: string;
  price: string;
  location: string;
  area: string;
  rooms: string;
  reason?: string;
  page: number;
  advertiser: string;
  advertiserName: string;
  searchedAt: string;
}

interface BusinessResponse {
  status: "running" | "completed" | "failed";
  error?: string;
  progress?: { pagesChecked?: number; totalPages?: number; message?: string };
  search?: {
    sourceUrl: string;
    checkedAt: string;
    totalListings: number;
    results: BusinessListing[];
    uncertain: BusinessListing[];
    stats: {
      pagesProcessed: number;
      cardsReviewed: number;
      businessKept: number;
      privateExcluded: number;
      ownListingsExcluded: number;
      uncertainDetailsChecked: number;
    };
    cached: boolean;
    warning?: string;
  };
}

const EMPTY: Criteria = {
  propertyType: "Lakás",
  propertySubtype: "",
  city: "",
  district: "",
  minBudget: "",
  maxBudget: "",
  minArea: "",
  roomCount: "",
  livingRoomRequired: false,
  bedroomCount: "",
  floorPreference: "",
  elevatorRequired: false,
  balconyRequired: false,
  condition: "",
  requiredConditions: "",
};

const fromLead = (lead: Lead): Criteria => ({
  propertyType: lead.propertyType || "Lakás",
  propertySubtype: lead.propertySubtype,
  city: lead.city,
  district: lead.district,
  minBudget: lead.minBudget,
  maxBudget: lead.maxBudget,
  minArea: lead.minArea,
  roomCount: lead.roomCount,
  livingRoomRequired: lead.livingRoomRequired,
  bedroomCount: lead.bedroomCount,
  floorPreference: lead.floorPreference,
  elevatorRequired: lead.elevatorRequired,
  balconyRequired: lead.balconyRequired,
  condition: lead.condition,
  requiredConditions: lead.requiredConditions,
});

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const requestId = () => `biz-${crypto.randomUUID()}`;

/** Üzleti (irodai) hirdetők keresése az ingatlan.com-on, a magán- és saját hirdetések kizárásával. */
export function BusinessSearch() {
  const { data } = useCrm();
  const [leadId, setLeadId] = useState("");
  const [criteria, setCriteria] = useState<Criteria>(EMPTY);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  const [result, setResult] = useState<BusinessResponse["search"] | null>(null);
  const cancelled = useRef(false);

  const leads = (data?.leads ?? [])
    .filter((lead) => lead.status !== "closed")
    .sort((a, b) => a.name.localeCompare(b.name, "hu"));
  const subtypes = subtypesByType[criteria.propertyType] ?? [];
  const set = <K extends keyof Criteria>(key: K, value: Criteria[K]) =>
    setCriteria((prev) => ({ ...prev, [key]: value }));

  function chooseLead(id: string) {
    setLeadId(id);
    const lead = leads.find((item) => String(item.id) === id);
    setCriteria(lead ? fromLead(lead) : EMPTY);
  }

  async function run() {
    setError("");
    if (!criteria.city.trim() || !criteria.propertyType) {
      setError("A település és az ingatlantípus megadása kötelező.");
      return;
    }
    cancelled.current = false;
    setRunning(true);
    setResult(null);
    setProgress("A keresés előkészítése…");
    const id = requestId();
    try {
      for (let attempt = 0; attempt < 48; attempt += 1) {
        const response = await api<BusinessResponse>("/api/business-advertiser-search", {
          body: { requestId: id, criteria },
        });
        if (cancelled.current) return;
        if (response.status === "completed" && response.search) {
          setResult(response.search);
          return;
        }
        if (response.status === "failed")
          throw new Error(response.error || "A keresés nem sikerült.");
        const pages = response.progress?.pagesChecked;
        setProgress(
          `${response.progress?.message ?? "Keresés folyamatban…"}${pages ? ` · ${pages} oldal átnézve` : ""}`,
        );
        await delay(2_500);
      }
      setError(
        "A keresés a vártnál tovább tart. Az eddigi munka megmaradt; indítsd újra ugyanazokkal a feltételekkel.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "A keresés nem sikerült.");
    } finally {
      setRunning(false);
      setProgress("");
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Eszközök · ingatlan.com</p>
          <h1>Üzleti hirdetők keresése</h1>
          <p>Külön modul az irodai / üzleti hirdetésekhez. Ügyfélkartont nem módosít.</p>
        </div>
      </div>

      <div className="detail-grid">
        <section className="card card-pad stack detail-side" aria-labelledby="feltetelek">
          <div className="section-head">
            <h2 id="feltetelek">Keresési feltételek</h2>
          </div>
          <p className="muted">Válassz ügyféligényt, vagy add meg kézzel.</p>
          <label className="field">
            <span className="field-label">Ügyféligényből</span>
            <select
              className="select"
              value={leadId}
              onChange={(event) => chooseLead(event.target.value)}
            >
              <option value="">Kézi keresés</option>
              {leads.map((lead) => (
                <option key={lead.id} value={lead.id}>
                  {lead.name}
                  {lead.city ? ` · ${lead.city}` : ""}
                </option>
              ))}
            </select>
          </label>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Település *</span>
              <input
                className="input"
                value={criteria.city}
                onChange={(event) => set("city", event.target.value)}
                placeholder="Debrecen"
              />
            </label>
            <label className="field">
              <span className="field-label">Városrész</span>
              <input
                className="input"
                value={criteria.district}
                onChange={(event) => set("district", event.target.value)}
                placeholder="például Belváros"
              />
            </label>
            <label className="field">
              <span className="field-label">Ingatlantípus *</span>
              <select
                className="select"
                value={criteria.propertyType}
                onChange={(event) => {
                  set("propertyType", event.target.value);
                  set("propertySubtype", "");
                }}
              >
                {PROPERTY_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Alkategória</span>
              <select
                className="select"
                value={criteria.propertySubtype}
                disabled={!subtypes.length}
                onChange={(event) => set("propertySubtype", event.target.value)}
              >
                <option value="">Összes alkategória</option>
                {subtypes.map((subtype) => (
                  <option key={subtype} value={subtype}>
                    {subtype}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Minimum ár (M Ft)</span>
              <input
                className="input"
                inputMode="decimal"
                value={criteria.minBudget}
                onChange={(event) => set("minBudget", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Maximum ár (M Ft)</span>
              <input
                className="input"
                inputMode="decimal"
                value={criteria.maxBudget}
                onChange={(event) => set("maxBudget", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Minimum alapterület</span>
              <input
                className="input"
                inputMode="numeric"
                value={criteria.minArea}
                onChange={(event) => set("minArea", event.target.value)}
                placeholder="m²"
              />
            </label>
            <label className="field">
              <span className="field-label">Minimum szobaszám</span>
              <input
                className="input"
                inputMode="numeric"
                value={criteria.roomCount}
                onChange={(event) => set("roomCount", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Emelet</span>
              <input
                className="input"
                value={criteria.floorPreference}
                onChange={(event) => set("floorPreference", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Állapot</span>
              <input
                className="input"
                value={criteria.condition}
                onChange={(event) => set("condition", event.target.value)}
                placeholder="például felújított"
              />
            </label>
            <label className="field full">
              <span className="field-label">További kötelező feltételek</span>
              <textarea
                className="textarea"
                value={criteria.requiredConditions}
                onChange={(event) => set("requiredConditions", event.target.value)}
                placeholder="például külön WC, klíma"
              />
            </label>
          </div>
          <div className="row-wrap">
            <label className="check">
              <input
                type="checkbox"
                checked={criteria.livingRoomRequired}
                onChange={(event) => set("livingRoomRequired", event.target.checked)}
              />
              Nappali kötelező
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={criteria.elevatorRequired}
                onChange={(event) => set("elevatorRequired", event.target.checked)}
              />
              Lift
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={criteria.balconyRequired}
                onChange={(event) => set("balconyRequired", event.target.checked)}
              />
              Erkély
            </label>
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={running}
            onClick={() => void run()}
          >
            <Search size={16} /> {running ? "Keresés folyamatban…" : "Keresés indítása"}
          </button>
          <p className="field-hint">
            A listaoldalak az elsők; részletes oldal csak bizonytalan hirdetőnél nyílik meg. A
            magánhirdetőket és a felismerhető City Life-hirdetéseket a modul kizárja.
          </p>
        </section>

        <div className="detail-main stack">
          {error ? (
            <div className="notice notice-danger" role="alert">
              <AlertTriangle size={18} />
              <div>
                <b>A keresés nem fejeződött be</b>
                <p>{error}</p>
              </div>
            </div>
          ) : null}
          {running ? (
            <div className="notice" role="status">
              <Loader2 size={18} className="spin" />
              <div>
                <b>Dolgozunk a találatokon</b>
                <p>{progress}</p>
              </div>
            </div>
          ) : null}
          {result ? <Results result={result} /> : null}
          {!result && !running ? (
            <div className="card">
              <EmptyState
                icon={<Briefcase size={24} className="muted" />}
                title="Itt jelennek meg az üzleti hirdetések"
              >
                Add meg a feltételeket, majd indítsd a keresést.
              </EmptyState>
            </div>
          ) : null}
        </div>
      </div>
    </>
  );
}

function Results({ result }: { result: NonNullable<BusinessResponse["search"]> }) {
  return (
    <>
      <section className="card card-pad stack" aria-labelledby="eredmeny">
        <div className="section-head">
          <h2 id="eredmeny">Keresési eredmény</h2>
          <span className="muted">
            {result.results.length} üzleti találat · {result.stats.pagesProcessed} oldal ·{" "}
            {result.stats.cardsReviewed} hirdetés átnézve
            {result.cached ? " · 24 órás gyorsítótár" : " · friss beolvasás"}
          </span>
        </div>
        <p className="muted">
          Kizárva: {result.stats.privateExcluded} magánhirdetés · {result.stats.ownListingsExcluded}{" "}
          saját irodai hirdetés
          {result.sourceUrl ? (
            <>
              {" · "}
              <a href={result.sourceUrl} target="_blank" rel="noreferrer">
                Forráslista <ExternalLink size={12} />
              </a>
            </>
          ) : null}
        </p>
        {result.warning ? <p className="notice notice-warn">{result.warning}</p> : null}
        {result.results.length ? (
          <ul className="search-results">
            {result.results.map((listing) => (
              <BusinessCard key={listing.url} listing={listing} />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Search size={20} className="muted" />}
            title="Nincs üzleti hirdetői találat"
          >
            A megadott feltételekre most nem maradt igazolt irodai / üzleti hirdetés.
          </EmptyState>
        )}
      </section>
      {result.uncertain.length ? (
        <section className="card card-pad stack" aria-labelledby="ellenorzendo">
          <div className="section-head">
            <h2 id="ellenorzendo">Ellenőrzendő hirdetések</h2>
            <span className="chip chip-warn">{result.uncertain.length}</span>
          </div>
          <p className="muted">
            Ezeket a rendszer nem sorolja automatikusan az üzleti találatok közé.
          </p>
          <ul className="search-results">
            {result.uncertain.map((listing) => (
              <BusinessCard key={listing.url} listing={listing} uncertain />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

function BusinessCard({ listing, uncertain }: { listing: BusinessListing; uncertain?: boolean }) {
  return (
    <li className="search-result">
      <div className="grow">
        <b>{listing.title}</b>
        <small className="cell-sub">
          {[
            listing.price || "Nincs kiolvasható ár",
            listing.location || "Nincs kiolvasható helyszín",
            listing.area,
            listing.rooms && `${listing.rooms} szoba`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </small>
        {listing.reason ? <p className="field-hint">{listing.reason}</p> : null}
        <div className="row-wrap">
          <span className={uncertain ? "chip chip-warn" : "chip chip-neutral"}>
            {listing.advertiserName || (uncertain ? "Nem azonosítható biztosan" : "Üzleti hirdető")}
          </span>
          <span className="muted cell-sub">
            Hirdetésazonosító: {listing.listingId || "—"} · Találati oldal: {listing.page} ·
            Keresés: {dateTime(listing.searchedAt)}
          </span>
        </div>
      </div>
      <a className="btn btn-sm btn-ghost" href={listing.url} target="_blank" rel="noreferrer">
        ingatlan.com <ExternalLink size={13} />
      </a>
    </li>
  );
}
