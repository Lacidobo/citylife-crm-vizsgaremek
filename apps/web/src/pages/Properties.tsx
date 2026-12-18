import {
  Building2,
  CheckCircle2,
  FilePenLine,
  FileText,
  ImagePlus,
  MapPin,
  Plus,
  Search as SearchIcon,
  ShieldCheck,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useCrm, useCrmAction } from "../api/crm";
import { usePhantomAction, usePhantomSave, usePhantoms } from "../api/modules";
import type { PhantomProperty } from "../api/types";
import { Modal, ModalCancel } from "../components/Modal";
import { OfferPdfDialog } from "../components/OfferPdfDialog";
import { EmptyState, ErrorPanel, LoadingPage } from "../components/PageState";
import { useToast } from "../components/Toast";
import { dateTime, forint, shortDate } from "../lib/format";
import { useDirty } from "../lib/use-dirty";

const STATUS_LABEL: Record<string, string> = {
  draft: "Piszkozat",
  active: "Aktív",
  paused: "Szüneteltetett",
  sold: "Eladva",
  archived: "Archivált",
};
const STATUS_TONE: Record<string, string> = {
  draft: "chip chip-neutral",
  active: "chip chip-ok",
  paused: "chip chip-warn",
  sold: "chip chip-neutral",
  archived: "chip chip-neutral",
};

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

/** Belső (fantom) ingatlankínálat kezelése. */
export function Properties() {
  const { data, isLoading, error, refetch } = usePhantoms();
  const check = usePhantomAction();
  const toast = useToast();
  const [searchParams] = useSearchParams();
  // A párosított ingatlan „Fantom adatlap” gombja ?kod=<belső kód> címmel nyitja az oldalt.
  const [query, setQuery] = useState(() => searchParams.get("kod") ?? "");
  const [status, setStatus] = useState("all");
  const [onlyStale, setOnlyStale] = useState(false);
  // Legördülő szűrők (a régi fantom lista): település, városrész, típus, felelős; üres = minden.
  const [city, setCity] = useState("");
  const [district, setDistrict] = useState("");
  const [type, setType] = useState("");
  const [manager, setManager] = useState("");
  const [editor, setEditor] = useState<PhantomProperty | "new" | null>(null);
  const [offerCode, setOfferCode] = useState("");

  const properties = data?.properties ?? [];
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("hu");
    return properties.filter((property) => {
      if (status !== "all" && property.status !== status) return false;
      if (onlyStale && !property.needsCheck) return false;
      if (city && property.city !== city) return false;
      if (district && property.district !== district) return false;
      if (type && property.propertyType !== type) return false;
      if (manager && property.managedById !== manager) return false;
      if (!needle) return true;
      return [
        property.internalCode,
        property.city,
        property.district,
        property.addressPartial,
        property.propertyType,
        property.ownerName,
      ]
        .join(" ")
        .toLocaleLowerCase("hu")
        .includes(needle);
    });
  }, [properties, query, status, onlyStale, city, district, type, manager]);

  /** Egy szűrő lehetőségei a lista adataiból, egyedi értékekkel, ábécében. */
  const options = (pick: (property: PhantomProperty) => string) =>
    [...new Set(properties.map(pick).filter(Boolean))].sort((a, b) => a.localeCompare(b, "hu"));
  const managers = [
    ...new Map(properties.map((p) => [p.managedById, p.managedByName] as const)).entries(),
  ].sort((a, b) => a[1].localeCompare(b[1], "hu"));
  const filtersActive = Boolean(city || district || type || manager);

  if (isLoading) return <LoadingPage label="Ingatlanok betöltése…" />;
  if (error) return <ErrorPanel error={error} onRetry={() => refetch()} />;

  const counts = {
    active: properties.filter((property) => property.status === "active").length,
    draft: properties.filter((property) => property.status === "draft").length,
    stale: properties.filter((property) => property.needsCheck).length,
  };

  const verify = (property: PhantomProperty) =>
    check.mutate(
      { action: "check", id: property.id },
      {
        onSuccess: () => toast("Az aktualitás igazolva."),
        onError: (cause) =>
          toast(cause instanceof Error ? cause.message : "Az ellenőrzés nem sikerült.", "error"),
      },
    );

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Ingatlanok</p>
          <h1>Fantom Ingatlanok</h1>
          <p>
            {counts.active} aktív fantom ingatlan · {counts.draft} piszkozat
            {counts.stale ? ` · ${counts.stale} ellenőrzésre vár` : ""}
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className={onlyStale ? "btn btn-dark" : "btn"}
            aria-pressed={onlyStale}
            onClick={() => setOnlyStale((value) => !value)}
          >
            <ShieldCheck size={16} /> Ellenőrizendők
            {counts.stale ? <span className="btn-count">{counts.stale}</span> : null}
          </button>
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
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Kód, település, cím, típus…"
            aria-label="Keresés a belső kínálatban"
          />
        </div>
        <div className="filters">
          {[
            ["Település", city, setCity, options((p) => p.city), "Minden település"],
            ["Városrész", district, setDistrict, options((p) => p.district), "Minden városrész"],
            ["Típus", type, setType, options((p) => p.propertyType), "Minden típus"],
          ].map(([label, value, setValue, choices, all]) => (
            <select
              key={label as string}
              className="select select-sm"
              aria-label={`${label as string} szerinti szűrés`}
              value={value as string}
              onChange={(event) => (setValue as (v: string) => void)(event.target.value)}
            >
              <option value="">{all as string}</option>
              {(choices as string[]).map((choice) => (
                <option key={choice} value={choice}>
                  {choice}
                </option>
              ))}
            </select>
          ))}
          <select
            className="select select-sm"
            aria-label="Felelős szerinti szűrés"
            value={manager}
            onChange={(event) => setManager(event.target.value)}
          >
            <option value="">Minden felelős</option>
            {managers.map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
          {filtersActive ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => {
                setCity("");
                setDistrict("");
                setType("");
                setManager("");
              }}
            >
              Szűrők törlése
            </button>
          ) : null}
          <fieldset className="segmented">
            <legend className="sr-only">Státusz szerinti szűrés</legend>
            {[
              ["all", "Mind"],
              ["active", "Aktív"],
              ["draft", "Piszkozat"],
              ["paused", "Szünetel"],
              ["sold", "Eladva"],
              ["archived", "Archivált"],
            ].map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={status === value}
                onClick={() => setStatus(value as string)}
              >
                {label}
              </button>
            ))}
          </fieldset>
        </div>
      </div>

      {filtered.length ? (
        <div className="property-grid">
          {filtered.map((property) => (
            <article key={property.id} className="card property-card">
              <PropertyMedia property={property} />
              <div className="property-body">
                <div className="property-top">
                  <span className="chip chip-gold">{property.internalCode}</span>
                  <span className="property-deal">
                    {property.transactionType === "rent" ? "Kiadó" : "Eladó"}
                  </span>
                </div>
                <div className="property-heading">
                  <h2>
                    {[property.propertyType, property.city, property.district]
                      .filter(Boolean)
                      .join(" · ") || "Névtelen ingatlan"}
                  </h2>
                  {property.addressPartial ? (
                    <p className="cell-sub">
                      <MapPin size={13} /> {property.addressPartial}
                    </p>
                  ) : null}
                </div>
                <div className="property-price">
                  {property.price ? forint(property.price) : "Ár nincs megadva"}
                </div>
                {[
                  property.area && `${property.area} m²`,
                  property.roomCount && `${property.roomCount} szoba`,
                  property.floor,
                  property.condition,
                ].some(Boolean) ? (
                  <div className="row-wrap property-facts">
                    {property.area ? <span>{property.area} m²</span> : null}
                    {property.roomCount ? <span>{property.roomCount} szoba</span> : null}
                    {property.floor ? <span>{property.floor}</span> : null}
                    {property.condition ? <span>{property.condition}</span> : null}
                  </div>
                ) : null}
                {property.shortDescription ? (
                  <p className="property-desc">{property.shortDescription}</p>
                ) : null}
                <dl className="property-info">
                  <div>
                    <dt>Felelős</dt>
                    <dd>{property.managedByName || "–"}</dd>
                  </div>
                  {property.ownerName ? (
                    <div>
                      <dt>Tulajdonos</dt>
                      <dd>{property.ownerName}</dd>
                    </div>
                  ) : null}
                  <div>
                    <dt>Ellenőrizve</dt>
                    <dd>{property.lastCheckedAt ? shortDate(property.lastCheckedAt) : "–"}</dd>
                  </div>
                </dl>
                <div className="property-actions">
                  {property.canEdit ? (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setEditor(property)}
                    >
                      <FilePenLine size={14} /> Szerkesztés
                    </button>
                  ) : null}
                  {property.canEdit && property.status === "active" ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      disabled={check.isPending}
                      onClick={() => verify(property)}
                    >
                      <CheckCircle2 size={14} /> Aktuális
                    </button>
                  ) : null}
                  {property.status === "active" ? (
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost property-offer"
                      onClick={() => setOfferCode(property.internalCode)}
                    >
                      <FileText size={14} /> City Life Ajánlat PDF
                    </button>
                  ) : null}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="card">
          <EmptyState
            icon={<Building2 size={24} className="muted" />}
            title={
              properties.length
                ? "Nincs a szűrésnek megfelelő ingatlan"
                : "Még nincs belső ingatlan"
            }
          >
            {properties.length
              ? "Próbálj más keresőszót vagy státuszt."
              : "Rögzítsd az első fantom ingatlant; piszkozatként is menthető, később aktiválható."}
          </EmptyState>
        </div>
      )}

      {offerCode ? <OfferPdfDialog code={offerCode} onClose={() => setOfferCode("")} /> : null}

      {editor ? (
        <PropertyDialog
          property={editor === "new" ? null : editor}
          onClose={() => setEditor(null)}
        />
      ) : null}

      <p className="muted row">
        <ShieldCheck size={15} /> A fantom ingatlanok belső kínálatot jelentenek; a nyilvános
        hirdetéseknél csak az aktív, ellenőrzött rekordok párosíthatók.
      </p>
    </>
  );
}

/** Kártya fotója; hiányzó vagy nem betöltődő képnél márkázott helykitöltő jelenik meg. */
function PropertyMedia({ property }: { property: PhantomProperty }) {
  const [broken, setBroken] = useState(false);
  const showImage = property.imageUrl && !broken;
  return (
    <div className="property-media">
      {showImage ? (
        <img src={property.imageUrl} alt="" loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <span className="property-placeholder" aria-hidden="true">
          <Building2 size={28} />
        </span>
      )}
      <span className={STATUS_TONE[property.status] ?? "chip chip-neutral"}>
        {STATUS_LABEL[property.status] ?? property.status}
      </span>
      {property.needsCheck ? (
        <span className="chip chip-warn property-flag">Ellenőrzendő</span>
      ) : null}
    </div>
  );
}

function PropertyDialog({
  property,
  onClose,
}: {
  property: PhantomProperty | null;
  onClose: () => void;
}) {
  const save = usePhantomSave();
  const toast = useToast();
  const [values, setValues] = useState({
    city: property?.city ?? "",
    district: property?.district ?? "",
    addressPartial: property?.addressPartial ?? "",
    propertyType: property?.propertyType ?? "",
    transactionType: property?.transactionType ?? "sale",
    status: property?.status ?? "active",
    price: property?.price ?? "",
    area: property?.area ?? "",
    roomCount: property?.roomCount ?? "",
    shortDescription: property?.shortDescription ?? "",
    lotArea: property?.lotArea ?? "",
    floor: property?.floor ?? "",
    lift: property?.lift ?? "",
    balconyTerrace: property?.balconyTerrace ?? "",
    garageParking: property?.garageParking ?? "",
    condition: property?.condition ?? "",
    heating: property?.heating ?? "",
    otherParameters: property?.otherParameters ?? "",
    ownerName: property?.ownerName ?? "",
    ownerPhone: property?.ownerPhone ?? "",
    ownerEmail: property?.ownerEmail ?? "",
    internalNote: property?.internalNote ?? "",
  });
  const [image, setImage] = useState<File | null>(null);
  const { dirty } = useDirty({ values, image: image?.name ?? "" });
  const set = (key: keyof typeof values, value: string) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  const submit = (mode: "draft" | "save" | "activate") => {
    if (mode !== "draft") {
      if (!values.city.trim() || !values.propertyType.trim()) {
        toast("A település és az ingatlantípus megadása kötelező.", "error");
        return;
      }
      if (values.ownerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.ownerEmail)) {
        toast("A tulajdonos e-mail-címének formátuma hibás.", "error");
        return;
      }
    }
    const action = property
      ? mode === "draft"
        ? "update_draft"
        : mode === "activate"
          ? "activate"
          : "update"
      : mode === "draft"
        ? "create_draft"
        : "create";
    const form = new FormData();
    form.set("action", action);
    if (property) form.set("id", String(property.id));
    form.set(
      "payload",
      JSON.stringify({
        ...values,
        status: mode === "draft" ? "draft" : mode === "activate" ? "active" : values.status,
      }),
    );
    if (image) form.set("image", image);
    save.mutate(form, {
      onSuccess: () => {
        toast(
          mode === "draft"
            ? "A piszkozat elmentve."
            : property
              ? "Az ingatlan frissítve."
              : "Az ingatlan rögzítve.",
        );
        onClose();
      },
      onError: (cause) =>
        toast(cause instanceof Error ? cause.message : "A mentés nem sikerült.", "error"),
    });
  };

  return (
    <Modal
      open
      title={
        property
          ? `${property.internalCode} · ${property.city || "Fantom ingatlan"}`
          : "Új fantom ingatlan"
      }
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <ModalCancel />
          <button
            type="button"
            className="btn"
            disabled={save.isPending}
            onClick={() => submit("draft")}
          >
            Piszkozat mentése
          </button>
          {property?.status === "draft" || !property ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={save.isPending}
              onClick={() => submit("activate")}
            >
              <CheckCircle2 size={15} /> Aktiválás
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-primary"
              disabled={save.isPending}
              onClick={() => submit("save")}
            >
              Mentés
            </button>
          )}
        </>
      }
    >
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
          <span className="field-label">Részleges cím</span>
          <input
            className="input"
            value={values.addressPartial}
            onChange={(event) => set("addressPartial", event.target.value)}
            placeholder="Például: Belváros, Fő utca környéke"
          />
        </label>
        <label className="field">
          <span className="field-label">Ingatlan típusa *</span>
          <select
            className="select"
            value={values.propertyType}
            onChange={(event) => set("propertyType", event.target.value)}
          >
            <option value="">Válassz…</option>
            {PROPERTY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Tranzakció *</span>
          <select
            className="select"
            value={values.transactionType}
            onChange={(event) => set("transactionType", event.target.value)}
          >
            <option value="sale">Eladó</option>
            <option value="rent">Kiadó</option>
          </select>
        </label>
        {property ? (
          <label className="field">
            <span className="field-label">Státusz</span>
            <select
              className="select"
              value={values.status}
              onChange={(event) => set("status", event.target.value)}
            >
              {["active", "paused", "sold", "archived"].map((value) => (
                <option key={value} value={value}>
                  {STATUS_LABEL[value]}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="field">
          <span className="field-label">Ár</span>
          <input
            className="input"
            value={values.price}
            onChange={(event) => set("price", event.target.value)}
            placeholder="45 millió"
          />
        </label>
        <label className="field">
          <span className="field-label">Alapterület</span>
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
          <span className="field-label">Telek</span>
          <input
            className="input"
            value={values.lotArea}
            onChange={(event) => set("lotArea", event.target.value)}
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
          <span className="field-label">Lift</span>
          <input
            className="input"
            value={values.lift}
            onChange={(event) => set("lift", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Erkély / terasz</span>
          <input
            className="input"
            value={values.balconyTerrace}
            onChange={(event) => set("balconyTerrace", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Garázs / parkolás</span>
          <input
            className="input"
            value={values.garageParking}
            onChange={(event) => set("garageParking", event.target.value)}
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
        <label className="field">
          <span className="field-label">Fűtés</span>
          <input
            className="input"
            value={values.heating}
            onChange={(event) => set("heating", event.target.value)}
          />
        </label>
        <label className="field full">
          <span className="field-label">Rövid leírás</span>
          <textarea
            className="textarea"
            value={values.shortDescription}
            onChange={(event) => set("shortDescription", event.target.value)}
          />
        </label>
        <label className="field full">
          <span className="field-label">Egyéb paraméterek</span>
          <textarea
            className="textarea"
            value={values.otherParameters}
            onChange={(event) => set("otherParameters", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Tulajdonos neve</span>
          <input
            className="input"
            value={values.ownerName}
            onChange={(event) => set("ownerName", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Tulajdonos telefonja</span>
          <input
            className="input"
            value={values.ownerPhone}
            onChange={(event) => set("ownerPhone", event.target.value)}
          />
        </label>
        <label className="field">
          <span className="field-label">Tulajdonos e-mailje</span>
          <input
            className="input"
            type="email"
            value={values.ownerEmail}
            onChange={(event) => set("ownerEmail", event.target.value)}
          />
        </label>
        <div className="field">
          <span className="field-label">Kép</span>
          <label className="file-input">
            <ImagePlus size={16} />
            {image ? image.name : property?.imageFileName || "JPG, PNG vagy WebP (max. 8 MB)"}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => setImage(event.target.files?.[0] ?? null)}
            />
          </label>
        </div>
        <label className="field full">
          <span className="field-label">Belső megjegyzés</span>
          <textarea
            className="textarea"
            value={values.internalNote}
            onChange={(event) => set("internalNote", event.target.value)}
          />
        </label>
      </div>
      {property?.status === "active" ? <PairToLead property={property} /> : null}
      {property ? (
        <p className="field-hint">
          Utolsó módosítás: {property.updatedByName} · {dateTime(property.updatedAt)}
        </p>
      ) : null}
    </Modal>
  );
}

/**
 * „Ügyfélhez párosítás” (a régi fantom adatlapról): az aktív fantom ingatlan egy nyitott ügyfél párosításai
 * közé kerül. A szerver az ingatlan átadható adataiból állítja össze a találatot, a tulajdonos adatai nem másolódnak.
 */
function PairToLead({ property }: { property: PhantomProperty }) {
  const { data } = useCrm();
  const pair = useCrmAction();
  const toast = useToast();
  const [leadId, setLeadId] = useState("");
  const leads = (data?.leads ?? []).filter((lead) => lead.status !== "closed");
  const already = (data?.matches ?? []).some(
    (match) =>
      match.leadId === Number(leadId) &&
      match.sourceCategory === "phantom" &&
      match.reference === property.internalCode,
  );

  const submit = () => {
    const lead = leads.find((item) => item.id === Number(leadId));
    if (!lead) {
      toast("Válaszd ki az ügyfelet a párosításhoz.", "error");
      return;
    }
    pair.mutate(
      {
        action: "create_matches",
        leadId: lead.id,
        matches: [
          {
            sourceCategory: "phantom",
            reference: property.internalCode,
            title: property.internalCode,
          },
        ],
      },
      {
        onSuccess: () => toast("A fantom ingatlan bekerült az ügyfél párosított ingatlanai közé."),
        onError: (cause) =>
          toast(cause instanceof Error ? cause.message : "A párosítás nem sikerült.", "error"),
      },
    );
  };

  return (
    <section className="stack pair-to-lead" aria-labelledby="fantom-parositas">
      <h3 id="fantom-parositas">Fantom ingatlan párosítása ügyfélhez</h3>
      <div className="row-wrap">
        <select
          className="select grow"
          aria-label="Ügyfél a párosításhoz"
          value={leadId}
          onChange={(event) => setLeadId(event.target.value)}
        >
          <option value="">Válassz aktív ügyfelet</option>
          {leads.map((lead) => (
            <option key={lead.id} value={lead.id}>
              {lead.name}
              {lead.city ? ` · ${lead.city}` : ""}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!leadId || already || pair.isPending}
          onClick={submit}
        >
          {already ? "Már párosítva" : pair.isPending ? "Párosítás…" : "Párosítás"}
        </button>
      </div>
      <p className="field-hint">
        Csak a nyilvánosan nem hirdethető, átadható adatok kerülnek az ügyfélhez; a tulajdonos
        adatai nem.
      </p>
    </section>
  );
}
