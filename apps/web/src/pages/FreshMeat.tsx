import { subtypesByType } from "@crm/domain";
import {
  Beef,
  Building2,
  Camera,
  Check,
  FileDown,
  ImagePlus,
  MapPin,
  Pencil,
  Plus,
  Search as SearchIcon,
  Sparkles,
  Trash2,
  Users,
} from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError } from "../api/client";
import {
  fetchFreshOffer,
  uploadFreshPhoto,
  useFreshEvents,
  useFreshFeatures,
  useFreshList,
  useFreshPairings,
  useFreshPhotos,
  useFreshPost,
  useFreshProperty,
} from "../api/modules";
import type {
  FreshComparison,
  FreshPairing,
  FreshProperty,
  FreshSearchResponse,
} from "../api/types";
import { Modal } from "../components/Modal";
import { OfferPdfDialog } from "../components/OfferPdfDialog";
import { EmptyState, ErrorPanel, LoadingPage } from "../components/PageState";
import { useToast } from "../components/Toast";
import { dateTime, shortDate } from "../lib/format";
import type { PhantomOffer } from "../lib/offer-pdf";

const TYPES = [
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

const FEATURES: [string, string][] = [
  ["elevator", "Lift"],
  ["balcony", "Erkély"],
  ["garden", "Kert"],
  ["parking", "Parkolás"],
  ["livingRoom", "Nappali"],
];

const STATUS_LABEL: Record<string, string> = {
  draft: "Piszkozat",
  active: "Aktív",
  archived: "Archivált",
};

const priceLabel = (property: FreshProperty) => {
  if (property.price === null || property.price === undefined) return "Ár nincs megadva";
  const amount = new Intl.NumberFormat("hu-HU").format(property.price);
  return `${amount} ${property.priceUnit === "million" ? "M Ft" : "Ft"}${
    property.transaction === "rent" ? "/hó" : ""
  }`;
};

export function FreshMeat() {
  const features = useFreshFeatures();
  const [filters, setFilters] = useState({
    q: "",
    type: "",
    city: "",
    minPrice: "",
    maxPrice: "",
    sort: "newest",
  });
  const list = useFreshList(filters);
  const [params] = useSearchParams();
  // Az ügyfélkartonról érkező hivatkozás (/fresh-meat?property=12) az adott ingatlant nyitja meg.
  const [selected, setSelected] = useState<number | null>(
    () => Number(params.get("property")) || null,
  );
  const [editor, setEditor] = useState<FreshProperty | "new" | null>(null);

  if (features.isLoading) return <LoadingPage label="Fresh Meat betöltése…" />;
  if (features.error) {
    if (features.error instanceof ApiError && features.error.status === 403) {
      return (
        <div className="page">
          <div className="card card-pad error-state">
            <span className="stat-icon gold" aria-hidden="true">
              <Beef size={22} />
            </span>
            <div>
              <h1>Fresh Meat</h1>
              <p className="muted">
                Ez a tesztfunkció a fiókodban még nincs bekapcsolva. Kérd az adminisztrátort, hogy
                engedélyezze a <code>fresh_meat</code> kapcsolót a felhasználódhoz.
              </p>
            </div>
          </div>
        </div>
      );
    }
    return <ErrorPanel error={features.error} onRetry={() => features.refetch()} />;
  }

  const properties = list.data?.properties ?? [];
  const active = properties.filter((property) => property.status === "active").length;
  const drafts = properties.filter((property) => property.status === "draft").length;

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Fresh Meat</p>
          <h1>Friss ingatlanok</h1>
          <p>
            {active} aktív ingatlan · {drafts} piszkozat ·{" "}
            {properties.reduce((sum, property) => sum + (property.pairCount ?? 0), 0)} párosítás
          </p>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn btn-primary" onClick={() => setEditor("new")}>
            <Plus size={16} /> Új ingatlan
          </button>
        </div>
      </div>

      <div className="card filter-card">
        <div className="search-field">
          <SearchIcon size={17} aria-hidden="true" />
          <input
            className="input"
            type="search"
            value={filters.q}
            onChange={(event) => setFilters({ ...filters, q: event.target.value })}
            placeholder="Cím, település, leírás…"
            aria-label="Keresés a Fresh Meat ingatlanokban"
          />
        </div>
        <div className="filter-grid">
          <label className="inline-field">
            <span>Típus</span>
            <select
              className="select"
              value={filters.type}
              onChange={(event) => setFilters({ ...filters, type: event.target.value })}
            >
              <option value="">Mind</option>
              {TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>
          <label className="inline-field">
            <span>Település</span>
            <input
              className="input"
              value={filters.city}
              onChange={(event) => setFilters({ ...filters, city: event.target.value })}
              placeholder="Debrecen"
            />
          </label>
          <label className="inline-field">
            <span>Min. ár (M Ft)</span>
            <input
              className="input"
              inputMode="numeric"
              value={filters.minPrice}
              onChange={(event) => setFilters({ ...filters, minPrice: event.target.value })}
              placeholder="0"
            />
          </label>
          <label className="inline-field">
            <span>Max. ár (M Ft)</span>
            <input
              className="input"
              inputMode="numeric"
              value={filters.maxPrice}
              onChange={(event) => setFilters({ ...filters, maxPrice: event.target.value })}
              placeholder="100"
            />
          </label>
          <label className="inline-field">
            <span>Rendezés</span>
            <select
              className="select"
              value={filters.sort}
              onChange={(event) => setFilters({ ...filters, sort: event.target.value })}
            >
              <option value="newest">Legújabb</option>
              <option value="oldest">Legrégebbi</option>
            </select>
          </label>
        </div>
      </div>

      {list.isLoading ? <p className="muted">Ingatlanok betöltése…</p> : null}
      {list.error ? (
        <p className="notice notice-warn">
          {list.error instanceof Error ? list.error.message : "A Fresh Meat lista nem tölthető be."}
        </p>
      ) : null}

      {properties.length ? (
        <div className="property-grid">
          {properties.map((property) => (
            <button
              key={property.id}
              type="button"
              className="card property-card fresh-card"
              onClick={() => setSelected(property.id ?? null)}
            >
              <div className="property-media">
                {property.thumbnail ? (
                  <img src={`/api/fresh-meat/photo/${property.thumbnail}`} alt="" loading="lazy" />
                ) : (
                  <span className="property-placeholder" aria-hidden="true">
                    <Building2 size={28} />
                  </span>
                )}
                <span
                  className={property.status === "active" ? "chip chip-ok" : "chip chip-neutral"}
                >
                  {STATUS_LABEL[property.status ?? ""] ?? property.status}
                </span>
                {property.pairCount ? (
                  <span className="chip chip-gold property-flag">
                    {property.pairCount} párosítás
                  </span>
                ) : null}
              </div>
              <div className="property-body">
                <h2>{property.title}</h2>
                <p className="cell-sub">
                  <MapPin size={13} />{" "}
                  {[property.city, property.district].filter(Boolean).join(", ")}
                </p>
                <div className="property-price">{priceLabel(property)}</div>
                <div className="row-wrap property-facts">
                  {property.area ? <span>{property.area} m²</span> : null}
                  {property.rooms ? <span>{property.rooms} szoba</span> : null}
                  {property.plotArea ? <span>{property.plotArea} m² telek</span> : null}
                  {property.condition ? <span>{property.condition}</span> : null}
                </div>
                <div className="property-meta muted">
                  {property.seller ? (
                    <>Tulajdonos: {property.seller.name}</>
                  ) : (
                    <>Felelős: {property.ownerName}</>
                  )}
                  {property.potentialCount !== null && property.potentialCount !== undefined ? (
                    <> · {property.potentialCount} potenciális vevő</>
                  ) : null}
                </div>
              </div>
            </button>
          ))}
        </div>
      ) : null}

      {!list.isLoading && !list.error && !properties.length ? (
        <div className="card">
          <EmptyState
            icon={<Sparkles size={24} className="muted" />}
            title={
              filters.q || filters.type || filters.city
                ? "Nincs a szűrésnek megfelelő ingatlan"
                : "Még nincs Fresh Meat ingatlan"
            }
          >
            {filters.q || filters.type || filters.city
              ? "Próbálj más szűrőt."
              : "Rögzítsd az első friss ingatlant; a rendszer azonnal összeveti a vevőigényekkel."}
          </EmptyState>
        </div>
      ) : null}

      {selected ? (
        <FreshDetail
          id={selected}
          photosEnabled={features.data?.photosEnabled ?? false}
          onClose={() => setSelected(null)}
          onEdit={(property) => {
            setSelected(null);
            setEditor(property);
          }}
        />
      ) : null}

      {editor ? (
        <FreshEditor
          property={editor === "new" ? null : editor}
          onClose={() => setEditor(null)}
          onSaved={(property) => {
            setEditor(null);
            setSelected(property.id ?? null);
          }}
        />
      ) : null}
    </>
  );
}

function FreshDetail({
  id,
  photosEnabled,
  onClose,
  onEdit,
}: {
  id: number;
  photosEnabled: boolean;
  onClose: () => void;
  onEdit: (property: FreshProperty) => void;
}) {
  const detail = useFreshProperty(id);
  const photos = useFreshPhotos(id);
  const pairings = useFreshPairings(id);
  const post = useFreshPost<{ property?: FreshProperty }>();
  const toast = useToast();
  const [search, setSearch] = useState<FreshSearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const [offer, setOffer] = useState<PhantomOffer | null>(null);
  const [hardLead, setHardLead] = useState<number | null>(null);
  // A régi felületen az eltérő (nem megfelelő) igények alapból rejtve voltak; kapcsolóval mutathatók.
  const [showDifferent, setShowDifferent] = useState(false);

  const property = detail.data?.property;
  const events = useFreshEvents(property?.id ?? null);
  const visibleActive = (search?.active ?? []).filter(
    (comparison) => showDifferent || comparison.eligible,
  );
  const fail = (cause: unknown) =>
    toast(cause instanceof Error ? cause.message : "A művelet nem sikerült.", "error");

  const runSearch = () => {
    if (!property) return;
    setSearching(true);
    post.mutate(
      { action: "search", property },
      {
        onSuccess: (result) => {
          setSearch(result as unknown as FreshSearchResponse);
          toast("A vevőigények összevetése elkészült.");
        },
        onError: fail,
        onSettled: () => setSearching(false),
      },
    );
  };

  const pairLead = (leadId: number, confirm = false) => {
    if (!property) return;
    post.mutate(
      {
        action: "pair",
        propertyId: property.id,
        leadId,
        ...(confirm ? { confirmClosed: true, confirmDifference: true } : {}),
      },
      {
        onSuccess: () => {
          setHardLead(null);
          toast("Az ingatlan párosítva az ügyfélhez.");
          void pairings.refetch();
        },
        onError: (cause) => {
          const message = cause instanceof Error ? cause.message : "A párosítás nem sikerült.";
          toast(message, "error");
          if (cause instanceof ApiError && cause.status === 409) setHardLead(leadId);
        },
      },
    );
  };

  const openOffer = async () => {
    if (!property?.id) return;
    try {
      const result = await fetchFreshOffer(property.id);
      setOffer(result.offer);
    } catch (cause) {
      fail(cause);
    }
  };

  const upload = async (file: File) => {
    if (!property?.id) return;
    try {
      await uploadFreshPhoto(property.id, file);
      await photos.refetch();
      toast("A fotó feltöltve.");
    } catch (cause) {
      fail(cause);
    }
  };

  const removePhoto = (photoId: string) => {
    if (!property?.id) return;
    if (!window.confirm("Törlöd ezt a fotót?")) return;
    post.mutate(
      { action: "remove_photo", propertyId: property.id, photoId },
      {
        onSuccess: () => {
          void photos.refetch();
          toast("A fotó törölve.");
        },
        onError: fail,
      },
    );
  };

  return (
    <Modal
      open
      wide
      title={property?.title ?? "Fresh Meat ingatlan"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Bezárás
          </button>
          {property ? (
            <>
              <button type="button" className="btn" onClick={() => onEdit(property)}>
                <Pencil size={15} /> Szerkesztés
              </button>
              <button type="button" className="btn" onClick={openOffer}>
                <FileDown size={15} /> Ajánlat
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={searching}
                onClick={runSearch}
              >
                <Users size={15} /> {searching ? "Összevetés…" : "Vevők keresése"}
              </button>
            </>
          ) : null}
        </>
      }
    >
      {detail.isLoading ? <p className="muted">Ingatlan betöltése…</p> : null}
      {detail.error ? (
        <p className="notice notice-warn">
          {detail.error instanceof Error ? detail.error.message : "Az ingatlan nem tölthető be."}
        </p>
      ) : null}

      {property ? (
        <div className="stack">
          <div className="row-wrap">
            <span className="chip chip-gold">{property.propertyType || "Típus nélkül"}</span>
            <span className="chip chip-neutral">
              {property.transaction === "rent" ? "Kiadó" : "Eladó"}
            </span>
            <span className="chip chip-neutral">FM-{String(property.id).padStart(4, "0")}</span>
            {property.seller ? (
              <a className="chip chip-ok" href={`/ugyfelek/${property.seller.id}`}>
                Tulajdonos: {property.seller.name}
              </a>
            ) : null}
          </div>

          <div className="detail-facts">
            <div>
              <span>Irányár</span>
              <b>{priceLabel(property)}</b>
            </div>
            <div>
              <span>Alapterület</span>
              <b>{property.area ? `${property.area} m²` : "–"}</b>
            </div>
            <div>
              <span>Szobák</span>
              <b>{property.rooms ?? "–"}</b>
            </div>
            <div>
              <span>Telek</span>
              <b>{property.plotArea ? `${property.plotArea} m²` : "–"}</b>
            </div>
            <div>
              <span>Állapot</span>
              <b>{property.condition || "–"}</b>
            </div>
            <div>
              <span>Emelet</span>
              <b>{property.floor || "–"}</b>
            </div>
          </div>

          {property.description ? <p className="pre-wrap">{property.description}</p> : null}
          {property.note ? (
            <p className="muted pre-wrap">Belső megjegyzés: {property.note}</p>
          ) : null}

          <div className="row-wrap">
            {property.listingUrl ? (
              <a className="btn btn-sm" href={property.listingUrl} target="_blank" rel="noreferrer">
                Hirdetés megnyitása
              </a>
            ) : null}
            {property.features
              ? Object.entries(property.features)
                  .filter(([, value]) => value !== "unknown")
                  .map(([key, value]) => (
                    <span key={key} className="chip chip-neutral">
                      {FEATURES.find(([id]) => id === key)?.[1] ?? key}:{" "}
                      {value === "yes" ? "van" : "nincs"}
                    </span>
                  ))
              : null}
          </div>

          <section className="stack">
            <div className="section-head">
              <h3>Fotók</h3>
              {photosEnabled && property.readOnly !== true ? (
                <label className="btn btn-sm">
                  <ImagePlus size={14} /> Feltöltés
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void upload(file);
                      event.target.value = "";
                    }}
                  />
                </label>
              ) : null}
            </div>
            {photos.data?.photos.length ? (
              <div className="photo-grid">
                {photos.data.photos.map((photo) => (
                  <figure key={photo.id} className="photo">
                    <img src={`/api/fresh-meat/photo/${photo.id}`} alt="" loading="lazy" />
                    {property.readOnly !== true ? (
                      <button
                        type="button"
                        className="btn btn-sm btn-icon photo-remove"
                        aria-label="Fotó törlése"
                        onClick={() => removePhoto(photo.id)}
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                  </figure>
                ))}
              </div>
            ) : (
              <p className="muted">
                {photosEnabled
                  ? "Még nincs fotó. Legfeljebb négy kép tölthető fel."
                  : "A fotótár nincs beállítva ebben a környezetben."}
              </p>
            )}
          </section>

          <section className="stack">
            <div className="section-head">
              <h3>Párosított ügyfelek</h3>
              <span className="muted">{pairings.data?.pairings.length ?? 0} párosítás</span>
            </div>
            {pairings.data?.pairings.length ? (
              <ul className="simple-list">
                {pairings.data.pairings.map((pairing: FreshPairing) => (
                  <li key={pairing.id}>
                    <Link to={`/ugyfelek/${pairing.lead_id}`}>{pairing.name}</Link>
                    <span className="muted">
                      {pairing.owner_name} · {pairing.actor_name} · {shortDate(pairing.created_at)}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Még nincs párosított ügyfél. Indíts vevőkeresést.</p>
            )}
          </section>

          {search ? (
            <section className="stack">
              <div className="section-head">
                <h3>Vevőigények összevetése</h3>
                <span className="muted">
                  {search.evaluated} ügyfél · {search.active.length} aktív
                </span>
              </div>
              <p className="field-hint">{search.notice}</p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={showDifferent}
                  onChange={(event) => setShowDifferent(event.target.checked)}
                />
                Eltérő igények megjelenítése is
              </label>
              {visibleActive.length ? (
                <ul className="match-list">
                  {visibleActive.map((comparison) => (
                    <ComparisonRow
                      key={comparison.leadId}
                      comparison={comparison}
                      hard={hardLead === comparison.leadId}
                      pending={post.isPending}
                      onPair={() => pairLead(comparison.leadId)}
                      onConfirmPair={() => pairLead(comparison.leadId, true)}
                    />
                  ))}
                </ul>
              ) : (
                <EmptyState
                  icon={<Users size={20} className="muted" />}
                  title="Nincs aktív egyező vevő"
                >
                  A megadott adatok alapján most nincs aktív vevőigény, amely egyezne.
                </EmptyState>
              )}
              {search.closed.length ? (
                <details className="closed-matches">
                  <summary>{search.closed.length} lezárt ügyfél</summary>
                  <ul className="match-list">
                    {search.closed.map((comparison) => (
                      <ComparisonRow
                        key={comparison.leadId}
                        comparison={comparison}
                        hard={hardLead === comparison.leadId}
                        pending={post.isPending}
                        onPair={() => pairLead(comparison.leadId)}
                        onConfirmPair={() => pairLead(comparison.leadId, true)}
                      />
                    ))}
                  </ul>
                </details>
              ) : null}
            </section>
          ) : null}

          {property ? (
            <details className="closed-matches" id="ertesitesek">
              <summary>
                Értesítések előnézete – más kollégának nem küldünk
                {events.data?.events.length ? ` (${events.data.events.length})` : ""}
              </summary>
              {events.data?.events.length ? (
                <ul className="stack">
                  {events.data.events.map((event) => (
                    <li key={event.id}>
                      <b>{event.payload.title || event.kind}</b>
                      <small className="cell-sub">
                        {event.state === "in-app" ? "Kézbesítve" : "Előnézet"} ·{" "}
                        {event.recipient_id} · {dateTime(event.created_at)}
                      </small>
                      {event.payload.body ? (
                        <p className="field-hint">{event.payload.body}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">Tényleges párosítás után jelenik meg.</p>
              )}
            </details>
          ) : null}
        </div>
      ) : null}

      {offer ? <OfferPdfDialog offer={offer} onClose={() => setOffer(null)} /> : null}
    </Modal>
  );
}

function ComparisonRow({
  comparison,
  hard,
  pending,
  onPair,
  onConfirmPair,
}: {
  comparison: FreshComparison;
  hard: boolean;
  pending: boolean;
  onPair: () => void;
  onConfirmPair: () => void;
}) {
  const tone =
    comparison.score >= 60
      ? "chip chip-ok"
      : comparison.score >= 35
        ? "chip chip-gold"
        : "chip chip-neutral";
  return (
    <li className="match-row">
      <div className="match-score">
        <b>{comparison.score}</b>
        <small>pont</small>
      </div>
      <div className="grow">
        <div className="row-wrap">
          <Link to={`/ugyfelek/${comparison.leadId}`}>{comparison.name}</Link>
          <span className={tone}>{comparison.assessment}</span>
          {comparison.status === "closed" ? (
            <span className="chip chip-neutral">Lezárt · {comparison.closedReasonLabel}</span>
          ) : null}
        </div>
        <p className="cell-sub">
          {comparison.ownerName} · {comparison.checked} ellenőrzött szempont
        </p>
        {comparison.matched.length ? (
          <p className="match-facts">
            <b>Egyezik:</b> {comparison.matched.join(", ")}
          </p>
        ) : null}
        {comparison.different.length ? (
          <p className="match-facts warn">
            <b>Eltér:</b> {comparison.different.join(", ")}
          </p>
        ) : null}
        {comparison.unknown.length ? (
          <p className="match-facts muted">
            <b>Ismeretlen:</b> {comparison.unknown.slice(0, 4).join("; ")}
            {comparison.unknown.length > 4 ? "…" : ""}
          </p>
        ) : null}
        {hard ? (
          <div className="notice notice-warn">
            <Check size={16} />
            <div>
              <b>Megerősítés szükséges</b>
              <p>
                Az ügyfél lezárt vagy eltérő feltételekkel rendelkezik. Csak indokolt esetben
                párosítsd.
              </p>
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={pending}
                onClick={onConfirmPair}
              >
                Mégis párosítom
              </button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            className="btn btn-sm"
            disabled={pending || comparison.restricted}
            title={comparison.restricted ? "Az ügyfél kérte, hogy ne keressük." : undefined}
            onClick={onPair}
          >
            <Plus size={14} /> Párosítás
          </button>
        )}
      </div>
    </li>
  );
}

interface FormValues {
  title: string;
  propertyType: string;
  propertySubtype: string;
  transaction: string;
  price: string;
  priceUnit: string;
  city: string;
  district: string;
  address: string;
  floor: string;
  area: string;
  plotArea: string;
  rooms: string;
  bedrooms: string;
  condition: string;
  description: string;
  note: string;
  listingUrl: string;
  sellerName: string;
  sellerPhone: string;
  sellerEmail: string;
  features: Record<string, string>;
}

const text = (value: unknown) => (value === null || value === undefined ? "" : String(value));

const fromProperty = (property: FreshProperty | null): FormValues => ({
  title: text(property?.title),
  propertyType: text(property?.propertyType),
  propertySubtype: text(property?.propertySubtype),
  transaction: property?.transaction === "rent" ? "rent" : "sale",
  price: text(property?.price),
  priceUnit: text(property?.priceUnit) || (property?.transaction === "rent" ? "huf" : "million"),
  city: text(property?.city),
  district: text(property?.district),
  address: text(property?.address),
  floor: text(property?.floor),
  area: text(property?.area),
  plotArea: text(property?.plotArea),
  rooms: text(property?.rooms),
  bedrooms: text(property?.bedrooms),
  condition: text(property?.condition),
  description: text(property?.description),
  note: text(property?.note),
  listingUrl: text(property?.listingUrl),
  sellerName: text(property?.sellerName ?? property?.seller?.name),
  sellerPhone: text(property?.sellerPhone ?? property?.seller?.phone),
  sellerEmail: text(property?.sellerEmail ?? property?.seller?.email),
  features: {
    elevator: property?.features?.elevator ?? "unknown",
    balcony: property?.features?.balcony ?? "unknown",
    garden: property?.features?.garden ?? "unknown",
    parking: property?.features?.parking ?? "unknown",
    livingRoom: property?.features?.livingRoom ?? "unknown",
  },
});

interface SellerCandidate {
  id: number;
  kind: string;
  name: string;
  ownerName: string;
  canLink: boolean;
  phone?: string;
  email?: string;
}

function FreshEditor({
  property,
  onClose,
  onSaved,
}: {
  property: FreshProperty | null;
  onClose: () => void;
  onSaved: (property: FreshProperty) => void;
}) {
  const post = useFreshPost<{ property: FreshProperty }>();
  const toast = useToast();
  const [requestKey] = useState(() => crypto.randomUUID().replaceAll("-", ""));
  const [values, setValues] = useState<FormValues>(() => fromProperty(property));
  const [error, setError] = useState("");
  const [candidates, setCandidates] = useState<SellerCandidate[] | null>(null);
  const [updateSellerContact, setUpdateSellerContact] = useState(false);
  const [sellerChoice, setSellerChoice] = useState<Record<string, unknown> | null>(null);

  const set = <K extends keyof FormValues>(key: K, value: FormValues[K]) =>
    setValues((prev) => ({ ...prev, [key]: value }));
  const subtypes = subtypesByType[values.propertyType] ?? [];
  const sellerChanged =
    property !== null &&
    (values.sellerName !== text(property.sellerName ?? property.seller?.name) ||
      values.sellerPhone !== text(property.sellerPhone ?? property.seller?.phone) ||
      values.sellerEmail !== text(property.sellerEmail ?? property.seller?.email));

  const submit = (choice: Record<string, unknown> | null = sellerChoice) => {
    setError("");
    if (!values.city.trim() || !values.propertyType) {
      setError("A település és az ingatlantípus megadása kötelező.");
      return;
    }
    if (
      values.sellerName &&
      (values.sellerPhone || values.sellerEmail) &&
      !values.sellerName.trim()
    ) {
      setError("A tulajdonos teljes neve szükséges az elérhetőséghez.");
      return;
    }
    const payload = {
      action: property ? "update" : "save",
      ...(property ? { propertyId: property.id, revision: property.revision } : { requestKey }),
      property: {
        ...values,
        propertySubtype: values.propertySubtype,
        features: values.features,
      },
      ...(choice ? { sellerChoice: choice } : {}),
      ...(property && updateSellerContact ? { updateSellerContact: true } : {}),
    };
    post.mutate(payload, {
      onSuccess: (result) => {
        toast(property ? "Az ingatlan frissítve." : "Az ingatlan rögzítve.");
        onSaved(result.property);
      },
      onError: (cause) => {
        if (cause instanceof ApiError && cause.status === 409 && cause.body) {
          const body = cause.body as { candidates?: SellerCandidate[] };
          if (Array.isArray(body.candidates) && body.candidates.length) {
            setCandidates(body.candidates);
            setError(cause.message);
            return;
          }
        }
        setError(cause instanceof Error ? cause.message : "A mentés nem sikerült.");
      },
    });
  };

  const chooseExisting = (candidate: SellerCandidate) => {
    const choice = { leadId: candidate.id, confirm: true };
    setSellerChoice(choice);
    setCandidates(null);
    submit(choice);
  };

  const chooseNew = () => {
    const choice = { newPerson: true, confirm: true };
    setSellerChoice(choice);
    setCandidates(null);
    submit(choice);
  };

  return (
    <Modal
      open
      wide
      title={property ? `Fresh Meat · ${property.title}` : "Új Fresh Meat ingatlan"}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            Mégse
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={post.isPending}
            onClick={() => submit()}
          >
            {post.isPending ? "Mentés…" : property ? "Mentés" : "Ingatlan rögzítése"}
          </button>
        </>
      }
    >
      <div className="stack">
        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}

        {candidates ? (
          <section className="card card-pad stack">
            <h3>A tulajdonos már szerepelhet a CRM-ben</h3>
            <p className="muted">
              Válaszd ki a meglévő ügyfelet, vagy erősítsd meg, hogy új személy.
            </p>
            <div className="stack">
              {candidates.map((candidate) => (
                <div key={candidate.id} className="row-wrap">
                  <b>{candidate.name}</b>
                  <span className="muted">
                    {[candidate.phone, candidate.email, candidate.ownerName]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!candidate.canLink || post.isPending}
                    onClick={() => chooseExisting(candidate)}
                  >
                    <Check size={14} /> Kapcsolás
                  </button>
                </div>
              ))}
            </div>
            <button type="button" className="btn btn-sm btn-ghost" onClick={chooseNew}>
              <Plus size={14} /> Új személyként rögzítem
            </button>
          </section>
        ) : null}

        <section className="stack">
          <h3>Alapadatok</h3>
          <div className="form-grid">
            <label className="field full">
              <span className="field-label">Megnevezés</span>
              <input
                className="input"
                value={values.title}
                placeholder="Automatikus: típus és település"
                onChange={(event) => set("title", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Ingatlan típusa *</span>
              <select
                className="select"
                value={values.propertyType}
                onChange={(event) => {
                  set("propertyType", event.target.value);
                  set("propertySubtype", "");
                }}
              >
                <option value="">Válassz…</option>
                {TYPES.map((type) => (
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
                value={values.propertySubtype}
                disabled={!subtypes.length}
                onChange={(event) => set("propertySubtype", event.target.value)}
              >
                <option value="">{subtypes.length ? "Nincs megadva" : "A típushoz nincs"}</option>
                {subtypes.map((subtype) => (
                  <option key={subtype} value={subtype}>
                    {subtype}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Tranzakció *</span>
              <select
                className="select"
                value={values.transaction}
                onChange={(event) => {
                  set("transaction", event.target.value);
                  set("priceUnit", event.target.value === "rent" ? "huf" : "million");
                }}
              >
                <option value="sale">Eladás</option>
                <option value="rent">Bérbeadás</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Áregység</span>
              <select
                className="select"
                value={values.priceUnit}
                onChange={(event) => set("priceUnit", event.target.value)}
              >
                <option value="million">millió Ft</option>
                <option value="huf">Ft</option>
              </select>
            </label>
          </div>
        </section>

        <section className="stack">
          <h3>Helyszín</h3>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Település *</span>
              <input
                className="input"
                value={values.city}
                onChange={(event) => set("city", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Városrész</span>
              <input
                className="input"
                value={values.district}
                onChange={(event) => set("district", event.target.value)}
              />
            </label>
            <label className="field full">
              <span className="field-label">Cím</span>
              <input
                className="input"
                value={values.address}
                onChange={(event) => set("address", event.target.value)}
              />
            </label>
            <label className="field full">
              <span className="field-label">ingatlan.com hirdetés</span>
              <input
                className="input"
                type="url"
                value={values.listingUrl}
                placeholder="https://ingatlan.com/…"
                onChange={(event) => set("listingUrl", event.target.value)}
              />
            </label>
          </div>
        </section>

        <section className="stack">
          <h3>Méretek és állapot</h3>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Irányár</span>
              <input
                className="input"
                inputMode="numeric"
                value={values.price}
                onChange={(event) => set("price", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Alapterület (m²)</span>
              <input
                className="input"
                inputMode="decimal"
                value={values.area}
                onChange={(event) => set("area", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Telek (m²)</span>
              <input
                className="input"
                inputMode="decimal"
                value={values.plotArea}
                onChange={(event) => set("plotArea", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Szobák</span>
              <input
                className="input"
                inputMode="decimal"
                value={values.rooms}
                onChange={(event) => set("rooms", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Hálószobák</span>
              <input
                className="input"
                inputMode="numeric"
                value={values.bedrooms}
                onChange={(event) => set("bedrooms", event.target.value)}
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
          </div>
          <div className="form-grid">
            {FEATURES.map(([key, label]) => (
              <label key={key} className="field">
                <span className="field-label">{label}</span>
                <select
                  className="select"
                  value={values.features[key] ?? "unknown"}
                  onChange={(event) =>
                    set("features", { ...values.features, [key]: event.target.value })
                  }
                >
                  <option value="unknown">Nincs adat</option>
                  <option value="yes">Van</option>
                  <option value="no">Nincs</option>
                </select>
              </label>
            ))}
          </div>
        </section>

        <section className="stack">
          <h3>Leírás</h3>
          <label className="field">
            <span className="field-label">Leírás</span>
            <textarea
              className="textarea"
              rows={4}
              value={values.description}
              onChange={(event) => set("description", event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Belső megjegyzés</span>
            <textarea
              className="textarea"
              rows={2}
              value={values.note}
              onChange={(event) => set("note", event.target.value)}
            />
          </label>
        </section>

        <section className="stack">
          <h3>Tulajdonos</h3>
          <p className="field-hint">
            Ha megadod, a rendszer ügyfélkartonként rögzíti vagy egy meglévőhöz kapcsolja.
          </p>
          <div className="form-grid">
            <label className="field">
              <span className="field-label">Név</span>
              <input
                className="input"
                value={values.sellerName}
                onChange={(event) => set("sellerName", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Telefon</span>
              <input
                className="input"
                value={values.sellerPhone}
                onChange={(event) => set("sellerPhone", event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">E-mail</span>
              <input
                className="input"
                type="email"
                value={values.sellerEmail}
                onChange={(event) => set("sellerEmail", event.target.value)}
              />
            </label>
          </div>
          {sellerChanged ? (
            <label className="check">
              <input
                type="checkbox"
                checked={updateSellerContact}
                onChange={(event) => setUpdateSellerContact(event.target.checked)}
              />
              A tulajdonos elérhetőségét a közös ügyfélkartonon is frissítem
            </label>
          ) : null}
        </section>

        <p className="field-hint">
          <Camera size={14} /> A fotók mentés után tölthetők fel a részleteknél (legfeljebb négy).
          {property ? ` Utolsó módosítás: ${dateTime(property.createdAt ?? "")}` : ""}
        </p>
      </div>
    </Modal>
  );
}
