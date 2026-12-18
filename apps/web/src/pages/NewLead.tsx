import {
  ADDRESS_MODE_OPTIONS,
  type AddressMode,
  type BuyerDeal,
  defaultFollowUpDate,
  type SellerDeal,
  subtypesByType,
} from "@crm/domain";
import {
  AlertTriangle,
  ArrowLeft,
  House,
  KeyRound,
  Plus,
  SearchCheck,
  Sparkles,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ApiError } from "../api/client";
import { useCrm, useCrmAction } from "../api/crm";
import { useFreshFeatures } from "../api/modules";
import type { CrmSnapshot, DuplicateHit, Lead } from "../api/types";
import { CityAutocomplete } from "../components/CityAutocomplete";
import { BUYER_DEAL_OPTIONS, DealToggle, SELLER_DEAL_OPTIONS } from "../components/DealToggle";
import { Modal, ModalCancel } from "../components/Modal";
import {
  type Extraction,
  type ExtractionField,
  ScreenshotImport,
} from "../components/ScreenshotImport";
import { useToast } from "../components/Toast";
import { todayKey } from "../lib/format";
import { useDirty } from "../lib/use-dirty";
import { Leads } from "./Leads";

const SOURCES = [
  "Telefonos érdeklődés",
  "Személyes megkeresés",
  "Ajánlatkérés",
  "Ingatlan.com",
  "Facebook",
  "City Life kínálat",
  "Ajánlás",
  "Egyéb",
];

export const PROPERTY_TYPES = [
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

const CONDITIONS = ["Új építésű", "Újszerű", "Felújított", "Jó állapotú", "Felújítandó"];

interface Values {
  name: string;
  phone: string;
  email: string;
  addressMode: AddressMode;
  source: string;
  knownDetails: string;
  inquiryReason: string;
  city: string;
  district: string;
  location: string;
  propertyType: string;
  propertySubtype: string;
  budget: string;
  minBudget: string;
  maxBudget: string;
  minArea: string;
  roomCount: string;
  bedroomCount: string;
  floorPreference: string;
  condition: string;
  livingRoomRequired: boolean;
  elevatorRequired: boolean;
  balconyRequired: boolean;
  requiredConditions: string;
  preferredConditions: string;
  searchCityLife: boolean;
  searchPrivate: boolean;
  buyerDeal: BuyerDeal;
  ownerId: string;
  nextFollowUpAt: string;
  nextFollowUpNote: string;
}

/** Eladónál: az eladó ingatlan adatai és a Fresh Meat kérdés (null: még nem válaszolt). */
export interface SellerValues {
  dealType: SellerDeal;
  propertyType: string;
  propertySubtype: string;
  city: string;
  district: string;
  address: string;
  askingPrice: string;
  area: string;
  rooms: string;
  condition: string;
  freshMeat: boolean | null;
}

export const initialSeller = (): SellerValues => ({
  dealType: "sale",
  propertyType: "",
  propertySubtype: "",
  city: "Debrecen",
  district: "",
  address: "",
  askingPrice: "",
  area: "",
  rooms: "",
  condition: "",
  freshMeat: null,
});

type CustomerKind = "buyer" | "seller";

const initial = (ownerId: string): Values => ({
  name: "",
  phone: "",
  email: "",
  addressMode: "formal",
  source: SOURCES[0] ?? "Telefonos érdeklődés",
  knownDetails: "",
  inquiryReason: "",
  city: "Debrecen",
  district: "",
  location: "",
  propertyType: "",
  propertySubtype: "",
  budget: "",
  minBudget: "",
  maxBudget: "",
  minArea: "",
  roomCount: "",
  bedroomCount: "",
  floorPreference: "",
  condition: "",
  livingRoomRequired: false,
  elevatorRequired: false,
  balconyRequired: false,
  requiredConditions: "",
  preferredConditions: "",
  searchCityLife: true,
  searchPrivate: false,
  buyerDeal: "buy",
  ownerId,
  nextFollowUpAt: defaultFollowUpDate(),
  nextFollowUpNote: "",
});

export function NewLeadDialog({
  open,
  onClose,
}: {
  open: boolean;
  /** `saved`: az ügyfél rögzítve lett, nincs mit elvetni. */
  onClose: (saved?: boolean) => void;
}) {
  const { data } = useCrm();
  const action = useCrmAction();
  const toast = useToast();
  const navigate = useNavigate();
  const fresh = useFreshFeatures();
  // Első lépés: vevő vagy eladó. Vevőnél keresési igény, eladónál az eladó ingatlan + Fresh Meat kérdés.
  const [kind, setKind] = useState<CustomerKind | null>(null);
  const [values, setValues] = useState<Values>(() => initial(""));
  const [seller, setSeller] = useState<SellerValues>(initialSeller);
  const [duplicate, setDuplicate] = useState<DuplicateHit | null>(null);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState<Set<keyof Values>>(new Set());
  const { dirty } = useDirty({ kind, values, seller });

  if (!data) return null;
  const { viewer, team, leads } = data;
  const current = { ...values, ownerId: values.ownerId || viewer.id };
  const subtypes = subtypesByType[current.propertyType] ?? [];
  const renting = current.buyerDeal === "rent";
  const noSource =
    kind === "buyer" && !renting && !current.searchCityLife && !current.searchPrivate;
  const freshEnabled = fresh.data?.enabled === true;

  const set = <K extends keyof Values>(key: K, value: Values[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setUncertain((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };
  const flag = (key: keyof Values, base: string) =>
    uncertain.has(key) ? `${base} input-uncertain` : base;
  const required = (value: boolean) => (value ? "required" : "any");

  function applyExtraction(result: Extraction) {
    const fields: Partial<Record<ExtractionField, keyof Values>> = {
      name: "name",
      phone: "phone",
      email: "email",
      propertyType: "propertyType",
      city: "city",
      district: "district",
      minBudget: "minBudget",
      maxBudget: "maxBudget",
      minArea: "minArea",
      roomCount: "roomCount",
      requirements: "knownDetails",
    };
    const next: Partial<Values> = {};
    const doubtful = new Set<keyof Values>();
    for (const [source, target] of Object.entries(fields) as [ExtractionField, keyof Values][]) {
      const value = result[source].trim();
      if (!value) continue;
      (next as Record<string, string>)[target] = value;
      if (["low", "medium"].includes(result.confidence[source] ?? "")) doubtful.add(target);
    }
    if (result.address.trim()) {
      const line = `Lakcím: ${result.address.trim()}`;
      next.knownDetails = next.knownDetails ? `${next.knownDetails}\n${line}` : line;
    }
    if (next.propertyType) next.propertySubtype = "";
    setValues((prev) => ({ ...prev, ...next }));
    setUncertain(doubtful);
    if (!result.name.trim())
      setError("A név nem volt biztosan felismerhető. Add meg kézzel az előnézetben.");
    toast(
      doubtful.size
        ? "Az adatok bekerültek az űrlapba. A kiemelt mezőket ellenőrizd."
        : "Az adatok bekerültek az űrlapba. Mentés előtt ellenőrizd őket.",
    );
  }

  function submit(force = false) {
    setError("");
    const name = current.name.trim();
    if (!name) {
      setError("A név megadása kötelező.");
      return;
    }
    if (kind === "seller") {
      submitSeller(name, force);
      return;
    }
    if (!current.searchCityLife && !current.searchPrivate) {
      setError("Válassz legalább egy keresési forrást.");
      return;
    }
    if (current.roomCount && !/^\d+$/.test(current.roomCount.trim())) {
      setError("A minimum szobaszám egész szám legyen.");
      return;
    }
    const maxId = leads.reduce((max, lead) => Math.max(max, lead.id), 0);
    const body = {
      action: "create_lead",
      name,
      phone: current.phone.trim(),
      email: current.email.trim(),
      addressMode: current.addressMode,
      source: current.source,
      knownDetails: current.knownDetails.trim(),
      inquiryReason: current.inquiryReason.trim(),
      city: current.city.trim(),
      district: current.district.trim(),
      location: current.location.trim(),
      propertyType: current.propertyType,
      propertySubtype: current.propertySubtype,
      budget: current.budget.trim(),
      minBudget: current.minBudget.trim(),
      maxBudget: current.maxBudget.trim(),
      buyerDeal: current.buyerDeal,
      minArea: current.minArea.trim(),
      roomCount: current.roomCount.trim(),
      bedroomCount: current.bedroomCount.trim(),
      floorPreference: current.floorPreference.trim(),
      condition: current.condition.trim(),
      livingRoomRequired: current.livingRoomRequired,
      elevatorRequired: current.elevatorRequired,
      balconyRequired: current.balconyRequired,
      requiredConditions: current.requiredConditions.trim(),
      preferredConditions: current.preferredConditions.trim(),
      searchCityLife: current.searchCityLife,
      searchPrivate: current.searchPrivate,
      ownerId: current.ownerId,
      nextFollowUpAt: current.nextFollowUpAt,
      nextFollowUpNote: current.nextFollowUpNote.trim(),
    };
    save({ ...body, force }, maxId, "Az új ügyfél rögzítve.");
  }

  function submitSeller(name: string, force: boolean) {
    if (!seller.propertyType || !seller.city.trim()) {
      setError("Add meg az eladó ingatlan típusát és települését.");
      return;
    }
    if (seller.freshMeat === null) {
      setError("Válaszolj a kérdésre: van Fresh Meat-je?");
      return;
    }
    const maxId = leads.reduce((max, lead) => Math.max(max, lead.id), 0);
    const trimmed = Object.fromEntries(
      Object.entries(seller).map(([key, value]) => [
        key,
        typeof value === "string" ? value.trim() : value,
      ]),
    );
    save(
      {
        action: "create_lead",
        role: "seller",
        name,
        phone: current.phone.trim(),
        email: current.email.trim(),
        addressMode: current.addressMode,
        source: current.source,
        inquiryReason: current.inquiryReason.trim(),
        knownDetails: current.knownDetails.trim(),
        ownerId: current.ownerId,
        nextFollowUpAt: current.nextFollowUpAt,
        nextFollowUpNote: current.nextFollowUpNote.trim(),
        seller: trimmed,
        force,
      },
      maxId,
      "Az új eladó rögzítve.",
    );
  }

  function save(body: Record<string, unknown>, maxId: number, message: string) {
    action.mutate(
      { action: "create_lead", ...body },
      {
        onSuccess: (snapshot: CrmSnapshot) => {
          const createdId = snapshot.created?.leadId ?? newestLead(snapshot, maxId)?.id;
          const freshId = snapshot.created?.freshPropertyId;
          const warning = snapshot.created?.freshWarning;
          toast(freshId ? `${message} A Fresh Meat ingatlan piszkozatként rögzítve.` : message);
          if (warning) toast(warning, "error");
          onClose(true);
          navigate(createdId ? `/ugyfelek/${createdId}` : "/ugyfelek");
        },
        onError: (cause) => {
          if (cause instanceof ApiError && cause.status === 409) {
            const payload = cause.body as {
              code?: string;
              duplicate?: DuplicateHit;
            } | null;
            if (payload?.code === "duplicate" && payload.duplicate) {
              setDuplicate(payload.duplicate);
              return;
            }
          }
          setError(cause instanceof Error ? cause.message : "Az ügyfél mentése nem sikerült.");
        },
      },
    );
  }

  const footer = (
    <>
      <ModalCancel>Mégsem</ModalCancel>
      {kind ? (
        <button
          type="button"
          className="btn btn-primary"
          disabled={action.isPending || noSource}
          onClick={() => submit()}
        >
          <Plus size={16} />{" "}
          {action.isPending ? "Mentés…" : kind === "seller" ? "Eladó mentése" : "Vevő mentése"}
        </button>
      ) : null}
    </>
  );

  return (
    <Modal
      open={open}
      title="Új ügyfél rögzítése"
      onClose={() => onClose()}
      footer={footer}
      size="form"
      dirty={dirty}
    >
      {kind === null ? (
        <div className="lead-form">
          <p className="lead-form-lede">Először válaszd ki, milyen ügyfelet rögzítesz.</p>
          <div className="kind-choices">
            <button type="button" className="kind-choice" onClick={() => setKind("buyer")}>
              <span className="kind-choice-icon" aria-hidden="true">
                <SearchCheck size={22} />
              </span>
              <b>Vevő</b>
              <small>Ingatlant keres: rögzítjük a keresési igényét, és párosítunk neki.</small>
            </button>
            <button type="button" className="kind-choice" onClick={() => setKind("seller")}>
              <span className="kind-choice-icon" aria-hidden="true">
                <KeyRound size={22} />
              </span>
              <b>Eladó</b>
              <small>
                Ingatlant ad el: rögzítjük az ingatlana adatait és hogy van-e Fresh Meat-je.
              </small>
            </button>
          </div>
        </div>
      ) : (
        <div className="lead-form">
          <div className="kind-bar">
            <span className={kind === "seller" ? "chip chip-gold" : "chip chip-ok"}>
              {kind === "seller" ? <KeyRound size={13} /> : <SearchCheck size={13} />}{" "}
              {kind === "seller" ? "Eladó" : "Vevő"}
            </span>
            <span className="muted">
              {kind === "seller"
                ? "Az eladó elérhetősége és az eladó ingatlan adatai."
                : "Vidd fel külön mezőkben a keresési igényt, hogy a későbbi szűrés pontos legyen."}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setKind(null);
                setError("");
              }}
            >
              <ArrowLeft size={14} /> Másik típus
            </button>
          </div>

          {duplicate ? (
            <div className="duplicate-panel">
              <AlertTriangle size={20} aria-hidden="true" />
              <div className="grow">
                <b>Ez az ügyfél már szerepel a rendszerben</b>
                {duplicate.visible ? (
                  <p>
                    {duplicate.name}
                    {duplicate.phone ? ` · ${duplicate.phone}` : ""}
                    {duplicate.email ? ` · ${duplicate.email}` : ""}
                  </p>
                ) : (
                  <p className="muted">
                    {duplicate.ownerName ? <b>{duplicate.ownerName}</b> : "Egy kolléga"} ügyfele, a
                    kartonját nem láthatod. Kérd a BOSS-t az ügyfél megosztására; külön, üres
                    munkateret kaphatsz.
                  </p>
                )}
                <div className="row-wrap">
                  {duplicate.visible ? (
                    <Link
                      className="btn btn-primary btn-sm"
                      to={`/ugyfelek/${duplicate.customerId}`}
                      onClick={() => onClose(true)}
                    >
                      Meglévő ügyfél megnyitása
                    </Link>
                  ) : null}

                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setDuplicate(null)}
                  >
                    Adatok javítása
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="notice notice-danger" role="alert">
              <AlertTriangle size={18} /> {error}
            </p>
          ) : null}

          {kind === "buyer" ? <ScreenshotImport onExtracted={applyExtraction} /> : null}

          <div className="form-grid">
            <label className="field">
              <span className="field-label">Név *</span>
              <input
                className={flag("name", "input")}
                value={values.name}
                onChange={(event) => set("name", event.target.value)}
                placeholder={kind === "seller" ? "Eladó neve" : "Ügyfél neve"}
              />
            </label>
            <label className="field">
              <span className="field-label">Telefonszám</span>
              <input
                className={flag("phone", "input")}
                value={values.phone}
                onChange={(event) => set("phone", event.target.value)}
                placeholder="+36…"
                inputMode="tel"
              />
            </label>
            <label className="field">
              <span className="field-label">E-mail-cím</span>
              <input
                className={flag("email", "input")}
                type="email"
                value={values.email}
                onChange={(event) => set("email", event.target.value)}
                placeholder="ugyfel@email.hu"
              />
            </label>
            <label className="field">
              <span className="field-label">Forrás</span>
              <select
                className="select"
                value={values.source}
                onChange={(event) => set("source", event.target.value)}
              >
                {SOURCES.map((source) => (
                  <option key={source} value={source}>
                    {source}
                  </option>
                ))}
              </select>
            </label>
            {viewer.canReassign ? (
              <label className="field full">
                <span className="field-label">Felelős</span>
                <select
                  className="select"
                  value={current.ownerId}
                  onChange={(event) => set("ownerId", event.target.value)}
                >
                  {team.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.name}
                      {member.id === viewer.id ? " (én)" : ""}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>

          <DealToggle
            label="Ügyfél megszólítása"
            value={values.addressMode}
            options={ADDRESS_MODE_OPTIONS}
            onChange={(mode) => set("addressMode", mode)}
            disabled={action.isPending}
          />

          {kind === "seller" ? (
            <SellerFields value={seller} onChange={setSeller} freshEnabled={freshEnabled} />
          ) : (
            <>
              <div className="lead-form-section">
                <span>Vevői keresési igény</span>
                <small>
                  Ugyanezeket a feltételeket használjuk minden bekapcsolt keresési forrásnál.
                </small>
              </div>

              <DealToggle
                label="Mit szeretne?"
                value={values.buyerDeal}
                options={BUYER_DEAL_OPTIONS}
                onChange={(deal) => set("buyerDeal", deal)}
              />

              {renting ? (
                <p className="notice">
                  Bérlésnél az automatikus keresés nem fut (a források eladó ingatlanokat adnak): a
                  bérleményeket kézzel párosíthatod a kartonon.
                </p>
              ) : (
                <fieldset className="source-picker">
                  <div>
                    <legend>Keresési források</legend>
                    <small>
                      A City Life alapértelmezetten bekapcsolva; az ingatlan.com magánhirdetései
                      külön választhatók.
                    </small>
                  </div>
                  <div className="source-options">
                    <label className="source-option">
                      <input
                        type="checkbox"
                        checked={values.searchCityLife}
                        onChange={(event) => set("searchCityLife", event.target.checked)}
                      />
                      <span>
                        <b>City Life saját kínálat</b>
                        <small>Az iroda teljes, naponta frissülő kínálata.</small>
                      </span>
                    </label>
                    <label className="source-option">
                      <input
                        type="checkbox"
                        checked={values.searchPrivate}
                        onChange={(event) => set("searchPrivate", event.target.checked)}
                      />
                      <span>
                        <b>Ingatlan.com magánhirdetések</b>
                        <small>
                          A teljes szűrt találati listából csak a tulajdonos által feladott
                          hirdetések.
                        </small>
                      </span>
                    </label>
                  </div>
                </fieldset>
              )}

              <div className="form-grid">
                <label className="field">
                  <span className="field-label">Ingatlantípus</span>
                  <select
                    className={flag("propertyType", "select")}
                    value={values.propertyType}
                    onChange={(event) => {
                      set("propertyType", event.target.value);
                      set("propertySubtype", "");
                    }}
                  >
                    <option value="">Nincs megadva</option>
                    {PROPERTY_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>
                {subtypes.length ? (
                  <label className="field">
                    <span className="field-label">Alkategória</span>
                    <select
                      className="select"
                      value={values.propertySubtype}
                      onChange={(event) => set("propertySubtype", event.target.value)}
                    >
                      <option value="">Mindegy – összes alkategória</option>
                      {subtypes.map((subtype) => (
                        <option key={subtype} value={subtype}>
                          {subtype}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="field" htmlFor="lead-city">
                  <span className="field-label">Település</span>
                  <CityAutocomplete
                    id="lead-city"
                    className={flag("city", "input")}
                    value={values.city}
                    onChange={(city) => set("city", city)}
                    placeholder="Például Debrecen"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Városrész (opcionális)</span>
                  <input
                    className={flag("district", "input")}
                    value={values.district}
                    onChange={(event) => set("district", event.target.value)}
                    placeholder="Üresen: egész település"
                  />
                </label>
                <label className="field">
                  <span className="field-label">
                    {renting ? "Minimum bérleti díj (ezer Ft/hó)" : "Minimumár (millió forint)"}
                  </span>
                  <input
                    className={flag("minBudget", "input")}
                    value={values.minBudget}
                    onChange={(event) => set("minBudget", event.target.value)}
                    placeholder={renting ? "Például 150" : "Például 50"}
                    inputMode="decimal"
                  />
                </label>
                <label className="field">
                  <span className="field-label">
                    {renting ? "Maximum bérleti díj (ezer Ft/hó)" : "Maximumár (millió forint)"}
                  </span>
                  <input
                    className={flag("maxBudget", "input")}
                    value={values.maxBudget}
                    onChange={(event) => set("maxBudget", event.target.value)}
                    placeholder={renting ? "Például 250" : "Például 70"}
                    inputMode="decimal"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Minimum alapterület (négyzetméter)</span>
                  <input
                    className={flag("minArea", "input")}
                    value={values.minArea}
                    onChange={(event) => set("minArea", event.target.value)}
                    placeholder="Például 50"
                    inputMode="numeric"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Szobaszám (minimum)</span>
                  <input
                    className={flag("roomCount", "input")}
                    value={values.roomCount}
                    onChange={(event) => set("roomCount", event.target.value)}
                    placeholder="Például 2"
                    inputMode="numeric"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Hálószobák száma</span>
                  <input
                    className="input"
                    value={values.bedroomCount}
                    onChange={(event) => set("bedroomCount", event.target.value)}
                    placeholder="Például 1"
                    inputMode="numeric"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Nappali</span>
                  <select
                    className="select"
                    value={required(values.livingRoomRequired)}
                    onChange={(event) =>
                      set("livingRoomRequired", event.target.value === "required")
                    }
                  >
                    <option value="any">Nem kötelező</option>
                    <option value="required">Kötelező</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Emelet</span>
                  <input
                    className="input"
                    value={values.floorPreference}
                    onChange={(event) => set("floorPreference", event.target.value)}
                    placeholder="Például 2. emelet"
                  />
                </label>
                <label className="field">
                  <span className="field-label">Lift</span>
                  <select
                    className="select"
                    value={required(values.elevatorRequired)}
                    onChange={(event) => set("elevatorRequired", event.target.value === "required")}
                  >
                    <option value="any">Nem kötelező</option>
                    <option value="required">Kötelező</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Erkély vagy terasz</span>
                  <select
                    className="select"
                    value={required(values.balconyRequired)}
                    onChange={(event) => set("balconyRequired", event.target.value === "required")}
                  >
                    <option value="any">Nem kötelező</option>
                    <option value="required">Kötelező</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">Állapot</span>
                  <select
                    className="select"
                    value={values.condition}
                    onChange={(event) => set("condition", event.target.value)}
                  >
                    <option value="">Mindegy</option>
                    {CONDITIONS.map((condition) => (
                      <option key={condition} value={condition}>
                        {condition}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="field">
                <span className="field-label">Kötelező feltételek</span>
                <textarea
                  className="textarea"
                  value={values.requiredConditions}
                  onChange={(event) => set("requiredConditions", event.target.value)}
                  placeholder="Például: lift, erkély, külön fürdő és vécé"
                />
              </label>
              <label className="field">
                <span className="field-label">Előnyös, de nem kötelező feltételek</span>
                <textarea
                  className="textarea"
                  value={values.preferredConditions}
                  onChange={(event) => set("preferredConditions", event.target.value)}
                  placeholder="Például: garázs, jó tömegközlekedés, magas emelet"
                />
              </label>
            </>
          )}
          <label className="field">
            <span className="field-label">
              {kind === "seller"
                ? "Miért keresett meg, mit tudtunk meg az eladásról?"
                : "Miért telefonált, mit tudtunk meg róla?"}
            </span>
            <textarea
              className="textarea"
              value={values.inquiryReason}
              onChange={(event) => set("inquiryReason", event.target.value)}
              placeholder="Mire érdeklődött, mi fontos neki, milyen döntési szempontjai vannak…"
            />
          </label>
          <label className="field">
            <span className="field-label">További megjegyzés az első beszélgetéshez</span>
            <textarea
              className={flag("knownDetails", "textarea")}
              value={values.knownDetails}
              onChange={(event) => set("knownDetails", event.target.value)}
              placeholder="Bármi, amit később jó lesz tudni…"
            />
          </label>

          <div className="form-grid">
            <label className="field">
              <span className="field-label">Következő utánkövetés</span>
              <input
                className="input"
                type="date"
                value={values.nextFollowUpAt}
                min={todayKey()}
                onChange={(event) => set("nextFollowUpAt", event.target.value)}
              />
            </label>
            {values.nextFollowUpAt ? (
              <label className="field">
                <span className="field-label">A következő lépés röviden</span>
                <input
                  className="input"
                  value={values.nextFollowUpNote}
                  onChange={(event) => set("nextFollowUpNote", event.target.value)}
                  placeholder="Például: megtekintés egyeztetése"
                />
              </label>
            ) : null}
          </div>

          {noSource ? (
            <div className="form-warning">Válassz legalább egy keresési forrást.</div>
          ) : null}
        </div>
      )}
    </Modal>
  );
}

/** Az eladó ingatlan mezői és a Fresh Meat kérdés (új ügyfél rögzítése és a karton szerkesztése). */
export function SellerFields({
  value,
  onChange,
  freshEnabled,
}: {
  value: SellerValues;
  onChange: (next: SellerValues) => void;
  freshEnabled: boolean;
}) {
  const subtypes = subtypesByType[value.propertyType] ?? [];
  const set = <K extends keyof SellerValues>(key: K, next: SellerValues[K]) =>
    onChange({ ...value, [key]: next });
  const renting = value.dealType === "rent";
  return (
    <>
      <div className="lead-form-section">
        <span>{renting ? "A kiadó ingatlan" : "Az eladó ingatlan"}</span>
        <small>A típus és a település kötelező, a többi később is kiegészíthető.</small>
      </div>
      <DealToggle
        label="Mit szeretne az ingatlannal?"
        value={value.dealType}
        options={SELLER_DEAL_OPTIONS}
        // Bérbeadásnál nincs Fresh Meat kérdés; eladásra visszaváltva újra válaszolni kell.
        onChange={(deal) =>
          onChange({ ...value, dealType: deal, freshMeat: deal === "rent" ? false : null })
        }
      />
      <div className="form-grid">
        <label className="field">
          <span className="field-label">Ingatlantípus *</span>
          <select
            className="select"
            value={value.propertyType}
            onChange={(event) =>
              onChange({ ...value, propertyType: event.target.value, propertySubtype: "" })
            }
          >
            <option value="">Válassz…</option>
            {PROPERTY_TYPES.map((type) => (
              <option key={type} value={type}>
                {type}
              </option>
            ))}
          </select>
        </label>
        {subtypes.length ? (
          <label className="field">
            <span className="field-label">Alkategória</span>
            <select
              className="select"
              value={value.propertySubtype}
              onChange={(event) => set("propertySubtype", event.target.value)}
            >
              <option value="">Nincs megadva</option>
              {subtypes.map((subtype) => (
                <option key={subtype} value={subtype}>
                  {subtype}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="field" htmlFor="seller-city">
          <span className="field-label">Település *</span>
          <CityAutocomplete
            id="seller-city"
            className="input"
            value={value.city}
            onChange={(city) => set("city", city)}
            placeholder="Például Debrecen"
          />
        </label>
        <label className="field">
          <span className="field-label">Városrész</span>
          <input
            className="input"
            value={value.district}
            onChange={(event) => set("district", event.target.value)}
            placeholder="Például Belváros"
          />
        </label>
        <label className="field full">
          <span className="field-label">Az ingatlan címe</span>
          <input
            className="input"
            value={value.address}
            onChange={(event) => set("address", event.target.value)}
            placeholder="Utca, házszám (emelet, ajtó)"
          />
        </label>
        <label className="field">
          <span className="field-label">
            {renting ? "Bérleti díj (ezer Ft/hó)" : "Irányár (millió forint)"}
          </span>
          <input
            className="input"
            value={value.askingPrice}
            onChange={(event) => set("askingPrice", event.target.value)}
            placeholder={renting ? "Például 220" : "Például 54,9"}
            inputMode="decimal"
          />
        </label>
        <label className="field">
          <span className="field-label">Alapterület (négyzetméter)</span>
          <input
            className="input"
            value={value.area}
            onChange={(event) => set("area", event.target.value)}
            placeholder="Például 62"
            inputMode="decimal"
          />
        </label>
        <label className="field">
          <span className="field-label">Szobaszám</span>
          <input
            className="input"
            value={value.rooms}
            onChange={(event) => set("rooms", event.target.value)}
            placeholder="Például 3"
            inputMode="numeric"
          />
        </label>
        <label className="field">
          <span className="field-label">Állapot</span>
          <select
            className="select"
            value={value.condition}
            onChange={(event) => set("condition", event.target.value)}
          >
            <option value="">Nincs megadva</option>
            {CONDITIONS.map((condition) => (
              <option key={condition} value={condition}>
                {condition}
              </option>
            ))}
          </select>
        </label>
      </div>

      {renting ? null : (
        <fieldset className="source-picker">
          <div>
            <legend>Van Fresh Meat-je? *</legend>
            <small>
              Fresh Meat: friss, még sehol nem hirdetett eladó ingatlan, amit elsőként a mi
              vevőinknek ajánlhatunk.
            </small>
          </div>
          <div className="source-options">
            <label className="source-option">
              <input
                type="radio"
                name="seller-fresh-meat"
                checked={value.freshMeat === true}
                onChange={() => set("freshMeat", true)}
              />
              <span>
                <b>
                  <Sparkles size={14} aria-hidden="true" /> Igen, van
                </b>
                <small>
                  {freshEnabled
                    ? "Mentéskor Fresh Meat piszkozatként is rögzítjük, az eladóhoz kapcsolva."
                    : "A kartonon Fresh Meat jelöléssel szerepel."}
                </small>
              </span>
            </label>
            <label className="source-option">
              <input
                type="radio"
                name="seller-fresh-meat"
                checked={value.freshMeat === false}
                onChange={() => set("freshMeat", false)}
              />
              <span>
                <b>
                  <House size={14} aria-hidden="true" /> Nincs
                </b>
                <small>Már hirdetik, vagy csak az eladót rögzítjük.</small>
              </span>
            </label>
          </div>
        </fieldset>
      )}
    </>
  );
}

/** A /ugyfelek/uj cím: az ügyféllista fölött nyílik a rögzítő ablak. */
export function NewLead() {
  const navigate = useNavigate();
  return (
    <>
      <Leads />
      <NewLeadDialog open onClose={() => navigate("/ugyfelek")} />
    </>
  );
}

/** A mentés utáni pillanatképből az újonnan létrehozott ügyfél. */
function newestLead(snapshot: CrmSnapshot, previousMaxId: number): Lead | undefined {
  return snapshot.leads.filter((lead) => lead.id > previousMaxId).sort((a, b) => a.id - b.id)[0];
}
