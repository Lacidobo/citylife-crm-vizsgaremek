import {
  ADDRESS_MODE_OPTIONS,
  type AddressMode,
  addressModeLabel,
  type CustomerRole,
  closeReasons,
  commitmentFromLead,
  ingatlanLink,
  MAX_OFFER_MATCHES,
  parseSellerDetails,
  type SellerDetails,
  subtypesByType,
} from "@crm/domain";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Ban,
  Beef,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronDown,
  ExternalLink,
  FileCheck2,
  FileText,
  Ghost,
  KeyRound,
  Mail,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  RotateCcw,
  Search,
  SearchCheck,
  StickyNote,
  UserRound,
  UserRoundPlus,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useCrm, useCrmAction } from "../api/crm";
import { useFreshFeatures, useViewings } from "../api/modules";
import type { CommitmentDocument, CrmAction, Lead, PropertyMatch, Statement } from "../api/types";
import { Avatar, StatusChip } from "../components/Avatar";
import { CityAutocomplete } from "../components/CityAutocomplete";
import { CommitmentEditor } from "../components/CommitmentEditor";
import { CustomerSharingDialog } from "../components/CustomerSharingDialog";
import { BUYER_DEAL_OPTIONS, DealToggle } from "../components/DealToggle";
import { FreshRoles } from "../components/FreshRoles";
import { HistoryNote } from "../components/HistoryNote";
import { LeadDocuments } from "../components/LeadDocuments";
import { type MatchDialog, MatchEditDialog, MatchTools } from "../components/MatchTools";
import { Modal, ModalCancel } from "../components/Modal";
import { OfferComposeDialog } from "../components/OfferComposeDialog";
import { OfferPdfDialog } from "../components/OfferPdfDialog";
import { EmptyState } from "../components/PageState";
import { QuickCalendarDialog } from "../components/QuickCalendarDialog";
import { SaveContactButton } from "../components/SaveContactButton";
import { StatementEditor } from "../components/StatementEditor";
import { useToast } from "../components/Toast";
import { type ViewingRequest, ViewingsSection } from "../components/ViewingsSection";
import {
  askingPriceLabel,
  budgetLabel,
  closeReasonLabel,
  dateTime,
  isOverdue,
  MATCH_SOURCE_LABEL,
  MATCH_STATUS_LABEL,
  relativeTime,
  shortDate,
  telHref,
  todayKey,
} from "../lib/format";
import { useDirty } from "../lib/use-dirty";
import { initialSeller, PROPERTY_TYPES, SellerFields, type SellerValues } from "./NewLead";

type Dialog = "edit" | "requirements" | "seller" | "close" | "share" | null;

const ROLE_LABEL = { buyer: "Vevő", seller: "Eladó", both: "Eladó + vevő" } as const;

export function LeadDetail() {
  const { id } = useParams();
  const leadId = Number(id);
  const { data } = useCrm();
  const action = useCrmAction();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState<Dialog>(null);
  // A szerepkör-ablak előre kijelölt választása.
  const [roleChoice, setRoleChoice] = useState<CustomerRole | null>(null);
  const [matchDialog, setMatchDialog] = useState<MatchDialog>(null);
  const [editingMatch, setEditingMatch] = useState<PropertyMatch | null>(null);
  const [offerSelection, setOfferSelection] = useState<number[]>([]);
  const [composingOffer, setComposingOffer] = useState(false);
  // A kartonról indított dokumentumok és megtekintés: az ügyfél és a párosítás adataival előtöltve.
  const [statementEditor, setStatementEditor] = useState<{
    draft: Statement | null;
    matchIds: number[];
  } | null>(null);
  const [commitmentEditor, setCommitmentEditor] = useState<{
    draft: CommitmentDocument | null;
    match: PropertyMatch | null;
  } | null>(null);
  const [viewingRequest, setViewingRequest] = useState<ViewingRequest | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  // A megtekintés-SMS modul engedélyezése (a régi kartonon is csak ekkor látszott a gomb).
  const viewings = useViewings(leadId);
  const [offerCode, setOfferCode] = useState("");
  const ownerRefresh = useCrmAction();
  const ownersRefreshedFor = useRef<number | null>(null);
  const missingOwners = !!data?.matches.some(
    (match) =>
      match.leadId === leadId &&
      match.sourceCategory === "city_life" &&
      !match.listingOwnerName.trim() &&
      !!match.url,
  );

  // A régi kartonhoz hasonlóan a hiányzó City Life hirdetőket megnyitáskor egyszer lekérjük.
  useEffect(() => {
    if (!missingOwners || ownersRefreshedFor.current === leadId) return;
    ownersRefreshedFor.current = leadId;
    ownerRefresh.mutate({ action: "refresh_match_owners", leadId });
  }, [missingOwners, leadId, ownerRefresh.mutate]);

  if (!data) return null;
  const lead = data.leads.find((item) => item.id === leadId);
  if (!lead) {
    return (
      <div className="card card-pad">
        <EmptyState title="Az ügyfél nem található">
          Lehet, hogy időközben átadták egy kollégának, vagy törölték.{" "}
          <Link to="/ugyfelek">Vissza az ügyféllistához</Link>
        </EmptyState>
      </div>
    );
  }

  const notes = data.notes.filter((note) => note.leadId === lead.id);
  const matches = data.matches.filter((match) => match.leadId === lead.id);
  const assignments = data.assignments.filter((assignment) => assignment.leadId === lead.id);
  const today = todayKey();

  const role = lead.customerRole ?? "buyer";
  const isBuyer = role !== "seller";
  const isSeller = role !== "buyer";
  const sellerDetails = parseSellerDetails(lead.sellerDetails);
  // A fejléc-chip a bérlést is jelzi: bérlő vevő, bérbeadó eladó.
  const buyerWord = lead.buyerDeal === "rent" ? "bérlő" : "vevő";
  const sellerWord = sellerDetails?.dealType === "rent" ? "Bérbeadó" : "Eladó";
  const roleLabel =
    role === "buyer"
      ? buyerWord.charAt(0).toUpperCase() + buyerWord.slice(1)
      : role === "seller"
        ? sellerWord
        : `${sellerWord} + ${buyerWord}`;

  const run = (body: CrmAction, message: string) => {
    action.mutate(body, {
      onSuccess: () => toast(message),
      onError: (error) =>
        toast(error instanceof Error ? error.message : "A művelet nem sikerült.", "error"),
    });
  };

  const criteria: [string, string][] = [
    ["Árkeret", budgetLabel(lead)],
    ["Ingatlan típusa", [lead.propertyType, lead.propertySubtype].filter(Boolean).join(" · ")],
    ["Helyszín", [lead.city, lead.district, lead.location].filter(Boolean).join(" · ")],
    ["Minimum alapterület", lead.minArea ? `${lead.minArea} m²` : ""],
    ["Szobák", lead.roomCount ? `${lead.roomCount} szoba` : ""],
    ["Hálószobák", lead.bedroomCount ? `${lead.bedroomCount} hálószoba` : ""],
    ["Emelet", lead.floorPreference],
    ["Állapot", lead.condition],
  ];

  const conditions: string[] = [];
  const renting = lead.buyerDeal === "rent";
  if (renting) conditions.push("Bérelni szeretne");
  if (lead.livingRoomRequired) conditions.push("Nappali kötelező");
  if (lead.elevatorRequired) conditions.push("Lift szükséges");
  if (lead.balconyRequired) conditions.push("Erkély szükséges");
  if (!renting && lead.searchCityLife) conditions.push("City Life kínálat");
  if (!renting && lead.searchPrivate) conditions.push("Magánhirdető");

  const roleButton = (
    <button
      type="button"
      className={`chip role-chip role-${role}`}
      title="Szerepkör módosítása"
      aria-label={`Szerepkör: ${roleLabel}. Módosítás`}
      disabled={lead.status === "closed"}
      onClick={() => setRoleChoice(role)}
    >
      <RoleIcon role={role} size={13} /> {roleLabel}
      {lead.status === "closed" ? null : <ChevronDown size={13} aria-hidden="true" />}
    </button>
  );

  return (
    <>
      <div className="detail-top">
        <Link to="/ugyfelek" className="back-link">
          <ArrowLeft size={16} /> Ügyfelek
        </Link>
        <div className="page-head">
          <div className="detail-head">
            <Avatar name={lead.name} size="lg" />
            <div>
              <div className="row-wrap">
                <h1>{lead.name}</h1>
                <StatusChip status={lead.status} />
                <span
                  className={
                    lead.addressMode === "informal" ? "chip chip-gold" : "chip chip-neutral"
                  }
                >
                  {addressModeLabel(lead.addressMode)}
                </span>
                {roleButton}
              </div>
              <p className="muted">
                #{lead.id} · Felelős: {lead.ownerName}
                {lead.sharedCustomerId ? " · Megosztott ügyfél – elkülönített munkatér" : ""}
              </p>
            </div>
          </div>
          <div className="row-wrap detail-actions">
            {data.viewer.isBoss ? (
              <button type="button" className="btn" onClick={() => setDialog("share")}>
                <UserRoundPlus size={16} /> Megosztás
              </button>
            ) : null}
            {lead.status === "closed" ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={action.isPending}
                onClick={() =>
                  run({ action: "reopen_lead", leadId: lead.id }, "Az ügy újra megnyitva.")
                }
              >
                <RotateCcw size={16} /> Újranyitás
              </button>
            ) : (
              <button type="button" className="btn btn-danger" onClick={() => setDialog("close")}>
                <Ban size={16} /> Lezárás
              </button>
            )}
          </div>
        </div>
        {/* Hívás, e-mail, megtekintés és SMS, naptár, nyilatkozat. */}
        <nav className="card quick-bar" aria-label="Gyorsműveletek az ügyféllel">
          {lead.phone ? (
            <a
              className="btn btn-primary"
              href={telHref(lead.phone)}
              aria-label={`${lead.name} hívása a(z) ${lead.phone} telefonszámon`}
            >
              <Phone size={16} /> Hívás
            </a>
          ) : null}
          {lead.email ? (
            <a className="btn" href={`mailto:${lead.email}`}>
              <Mail size={16} /> E-mail
            </a>
          ) : null}
          <SaveContactButton contact={lead} />
          {!viewings.error ? (
            <button
              type="button"
              className="btn"
              disabled={lead.status === "closed" || viewings.isLoading}
              onClick={() => {
                setViewingRequest({ nonce: Date.now() });
                document
                  .getElementById("megtekintesek")
                  ?.scrollIntoView({ behavior: "smooth", block: "start" });
              }}
            >
              <MessageSquare size={16} /> Megtekintés és SMS
            </button>
          ) : null}
          <button type="button" className="btn" onClick={() => setCalendarOpen(true)}>
            <CalendarDays size={16} /> Naptár
          </button>
          {!isBuyer ? (
            <button
              type="button"
              className="btn"
              disabled={lead.status === "closed"}
              onClick={() => setDialog("seller")}
            >
              <KeyRound size={16} /> Eladó ingatlan
            </button>
          ) : null}
          <button
            type="button"
            className="btn"
            onClick={() =>
              setStatementEditor({ draft: null, matchIds: matches.map((match) => match.id) })
            }
          >
            <FileCheck2 size={16} /> Megtekintési nyilatkozat
          </button>
        </nav>
      </div>

      <div className="detail-grid customer-detail-grid">
        <section className="card card-pad stack detail-next" aria-labelledby="kovetkezo">
          <div className="section-head">
            <h2 id="kovetkezo">Következő lépés</h2>
            {lead.nextFollowUpAt ? (
              <span
                className={
                  isOverdue(lead, today)
                    ? "chip chip-danger"
                    : lead.nextFollowUpAt === today
                      ? "chip chip-warn"
                      : "chip chip-neutral"
                }
              >
                {isOverdue(lead, today)
                  ? "Lejárt"
                  : lead.nextFollowUpAt === today
                    ? "Ma esedékes"
                    : "Beállítva"}
              </span>
            ) : null}
          </div>
          {lead.nextFollowUpAt ? (
            <p className="next-step">
              <CalendarClock size={16} />
              <b>{shortDate(lead.nextFollowUpAt)}</b>
              {lead.nextFollowUpNote ? (
                <span className="muted">{lead.nextFollowUpNote}</span>
              ) : null}
            </p>
          ) : (
            <p className="muted">Nincs beállított utánkövetés.</p>
          )}
          <FollowUpForm
            key={`${lead.id}-${lead.nextFollowUpAt}-${lead.nextFollowUpNote}`}
            lead={lead}
            disabled={action.isPending}
            onSave={(at, note) =>
              run(
                {
                  action: "set_followup",
                  leadId: lead.id,
                  nextFollowUpAt: at,
                  nextFollowUpNote: note,
                },
                at ? "Az utánkövetés beállítva." : "Az utánkövetés törölve.",
              )
            }
          />
        </section>
        <div className="detail-main">
          <section className="card card-pad stack" aria-labelledby="idovonal">
            <div className="section-head">
              <div>
                <p className="eyebrow">Előzmények</p>
                <h2 id="idovonal">Az ügyfél története</h2>
              </div>
              <span className="muted">{notes.length} bejegyzés</span>
            </div>
            <NoteForm
              disabled={action.isPending}
              onSubmit={(body) =>
                run({ action: "add_note", leadId: lead.id, body }, "A bejegyzés elmentve.")
              }
            />
            {notes.length ? (
              <ul className="timeline timeline-scroll">
                {notes.map((note) => (
                  <HistoryNote
                    key={`${data.viewer.id}:${note.id}`}
                    note={note}
                    viewerId={data.viewer.id}
                    manageWorkspace={!!lead.sharedCustomerId && !!data.viewer.isBoss}
                  />
                ))}
              </ul>
            ) : (
              <EmptyState
                icon={<StickyNote size={20} className="muted" />}
                title="Még nincs bejegyzés"
              >
                Írd le az első hívást vagy a következő lépést.
              </EmptyState>
            )}
          </section>

          <section className="card card-pad stack" aria-labelledby="ugyfeladatai">
            <div className="section-head">
              <p className="eyebrow">Ügyfél</p>
              <h2 id="ugyfeladatai">Ügyfél adatai</h2>
              {roleButton}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setDialog("edit")}
              >
                <Pencil size={14} /> Szerkesztés
              </button>
            </div>
            <div className="facts">
              <Fact label="Telefon">
                {lead.phone ? <a href={telHref(lead.phone)}>{lead.phone}</a> : "–"}
              </Fact>
              <Fact label="E-mail">
                {lead.email ? <a href={`mailto:${lead.email}`}>{lead.email}</a> : "–"}
              </Fact>
              <Fact label="Lakcím">
                {lead.address ? (
                  <span>
                    <MapPin size={13} aria-hidden="true" /> {lead.address}
                  </span>
                ) : (
                  "–"
                )}
              </Fact>
              <Fact label="Forrás">{lead.source || "–"}</Fact>
              <Fact label="Létrehozta">
                {lead.createdByName} · {relativeTime(lead.createdAt)}
              </Fact>
              <Fact label="Utoljára frissítve">{dateTime(lead.updatedAt)}</Fact>
              {lead.status === "closed" ? (
                <Fact label="Lezárás">
                  {closeReasonLabel(lead.closedReason)}
                  {lead.closedAt ? ` · ${dateTime(lead.closedAt)}` : ""}
                </Fact>
              ) : null}
            </div>

            {lead.inquiryReason || lead.knownDetails ? (
              <div className="note-block">
                {lead.inquiryReason ? (
                  <p>
                    <span className="field-label">Megkeresés oka</span>
                    {lead.inquiryReason}
                  </p>
                ) : null}
                {lead.knownDetails ? (
                  <p>
                    <span className="field-label">Ismert részletek</span>
                    {lead.knownDetails}
                  </p>
                ) : null}
              </div>
            ) : null}
          </section>

          {isSeller ? (
            <SellerSection
              details={sellerDetails}
              closed={lead.status === "closed"}
              isBuyer={isBuyer}
              pending={action.isPending}
              onEdit={() => setDialog("seller")}
              onAddBuyer={() => setRoleChoice("both")}
            />
          ) : null}

          {isBuyer ? (
            <>
              <section className="card card-pad stack" aria-labelledby="keresesiigeny">
                <div className="section-head">
                  <p className="eyebrow">Igény</p>
                  <h2 id="keresesiigeny">Keresési igény</h2>
                  <div className="row-wrap">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={lead.status === "closed"}
                      onClick={() => setDialog("requirements")}
                    >
                      <Pencil size={14} /> Igény szerkesztése
                    </button>
                    {conditions.map((condition) => (
                      <span key={condition} className="chip chip-gold">
                        {condition}
                      </span>
                    ))}
                  </div>
                </div>
                <div className="facts">
                  {criteria
                    .filter(([, value]) => value)
                    .map(([label, value]) => (
                      <Fact key={label} label={label}>
                        {value}
                      </Fact>
                    ))}
                </div>
                {lead.requiredConditions || lead.preferredConditions ? (
                  <div className="note-block">
                    {lead.requiredConditions ? (
                      <p>
                        <span className="field-label">Kötelező feltételek</span>
                        {lead.requiredConditions}
                      </p>
                    ) : null}
                    {lead.preferredConditions ? (
                      <p>
                        <span className="field-label">Előnyös feltételek</span>
                        {lead.preferredConditions}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </section>

              <section className="card" aria-labelledby="parositasok">
                <div className="card-head">
                  <div>
                    <p className="eyebrow">Párosított ingatlanok</p>
                    <h2 id="parositasok">
                      {matches.length
                        ? `${matches.length} találat az ügyfélnek`
                        : "Még nincs rögzített találat"}
                    </h2>
                  </div>
                  <div className="row-wrap">
                    <MatchTools
                      lead={lead}
                      matches={matches}
                      dialog={matchDialog}
                      onDialog={setMatchDialog}
                    />
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={!offerSelection.length || offerSelection.length > MAX_OFFER_MATCHES}
                      onClick={() => setComposingOffer(true)}
                    >
                      <Mail size={14} /> Ajánlat küldése
                      {offerSelection.length ? ` (${offerSelection.length})` : ""}
                    </button>
                  </div>
                </div>
                {matches.length ? (
                  <div className="lead-match-list">
                    {matches.map((match) => (
                      <article key={match.id} className="lead-match">
                        <div className="match-main">
                          <div className="match-title">
                            <span
                              className={`ms-pill ms-pill-${match.sourceCategory === "phantom" ? "phantom" : match.sourceCategory}`}
                            >
                              {MATCH_SOURCE_LABEL[match.sourceCategory] ?? match.sourceCategory}
                            </span>
                            <strong>{match.title}</strong>
                            {match.url ? (
                              <a
                                href={match.url}
                                target="_blank"
                                rel="noreferrer"
                                aria-label="Hirdetés megnyitása"
                              >
                                <ExternalLink size={13} />
                              </a>
                            ) : null}
                          </div>
                          <p>{match.basics || "Alapadatok még nincsenek rögzítve."}</p>
                          <div className="match-owner">
                            <span>Hirdetés referense</span>
                            <strong>{match.listingOwnerName || "Nincs megadva"}</strong>
                          </div>
                          {match.reference ? (
                            <small>
                              {match.sourceCategory === "phantom"
                                ? "Belső fantom azonosító"
                                : "Hirdetési referencia"}
                              : {match.reference}
                            </small>
                          ) : null}
                          {match.notes ? <small>{match.notes}</small> : null}
                          {ingatlanLink(match.url) ? (
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={offerSelection.includes(match.id)}
                                onChange={(event) =>
                                  setOfferSelection((current) =>
                                    event.target.checked
                                      ? [...current, match.id]
                                      : current.filter((id) => id !== match.id),
                                  )
                                }
                                aria-label="Ingatlan kijelölése e-mail-ajánlathoz"
                              />
                              Kijelölés e-mail-ajánlathoz
                            </label>
                          ) : null}
                          <div className="row-wrap">
                            {match.sourceCategory === "phantom" && match.reference ? (
                              <>
                                <Link
                                  className="btn btn-sm"
                                  to={`/ingatlanok?kod=${encodeURIComponent(match.reference)}`}
                                >
                                  <Ghost size={13} /> Fantom adatlap
                                </Link>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => setOfferCode(match.reference)}
                                >
                                  <FileText size={13} /> City Life Ajánlat PDF
                                </button>
                              </>
                            ) : null}
                            {lead.status !== "closed" ? (
                              <>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() =>
                                    setViewingRequest({ matchId: match.id, nonce: Date.now() })
                                  }
                                >
                                  <CalendarPlus size={13} /> Megtekintés
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() =>
                                    setStatementEditor({ draft: null, matchIds: [match.id] })
                                  }
                                >
                                  <FileCheck2 size={13} /> Nyilatkozat
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => setCommitmentEditor({ draft: null, match })}
                                >
                                  <FileText size={13} /> Foglaló okirat
                                </button>
                              </>
                            ) : null}
                            <button
                              type="button"
                              className="btn btn-sm"
                              onClick={() => setEditingMatch(match)}
                            >
                              <Pencil size={13} /> Szerkesztés
                            </button>
                          </div>
                        </div>
                        <div className="match-side">
                          <strong>{match.price || "Ár nincs megadva"}</strong>
                          <select
                            className="select select-sm"
                            aria-label={`${match.title} állapota`}
                            value={match.status}
                            disabled={action.isPending || lead.status === "closed"}
                            onChange={(event) =>
                              run(
                                {
                                  action: "update_match",
                                  leadId: lead.id,
                                  matchId: match.id,
                                  status: event.target.value,
                                },
                                "Az ingatlan állapota frissítve.",
                              )
                            }
                          >
                            {Object.entries(MATCH_STATUS_LABEL).map(([value, label]) => (
                              <option key={value} value={value}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <EmptyState
                    icon={<MapPin size={22} className="muted" />}
                    title="Még nincs párosított ingatlan"
                  >
                    {renting ? (
                      "Bérlésnél az automatikus keresés nem fut, mert a források eladó ingatlanokat adnak. A bérleményeket az „Ingatlan hozzáadása” gombbal párosíthatod."
                    ) : (
                      <>
                        A keresés a mentett igény alapján vizsgálja a bekapcsolt forrásokat (
                        {[lead.searchCityLife && "City Life", lead.searchPrivate && "magánhirdetők"]
                          .filter(Boolean)
                          .join(", ") || "nincs forrás bekapcsolva"}
                        ) és a belső fantom kínálatot, külön szakaszokban.
                      </>
                    )}
                    {renting ? null : (
                      <div className="row-wrap" style={{ marginTop: 12, justifyContent: "center" }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          onClick={() => setMatchDialog("search")}
                        >
                          <Search size={16} /> Keresés indítása
                        </button>
                      </div>
                    )}
                  </EmptyState>
                )}
              </section>
            </>
          ) : null}

          {statementEditor ? (
            <StatementEditor
              leads={data.leads}
              matches={data.matches}
              draft={statementEditor.draft}
              initialLeadId={lead.id}
              initialMatchIds={statementEditor.matchIds}
              salespersonName={data.viewer.name}
              salespersonEmail={data.viewer.email}
              onClose={() => setStatementEditor(null)}
              onSaved={() => setStatementEditor(null)}
            />
          ) : null}
          {commitmentEditor ? (
            <CommitmentEditor
              draft={commitmentEditor.draft}
              leadId={lead.id}
              initialData={commitmentFromLead(lead, commitmentEditor.match)}
              onClose={() => setCommitmentEditor(null)}
              onSaved={() => setCommitmentEditor(null)}
            />
          ) : null}
          {composingOffer ? (
            <OfferComposeDialog
              leadId={lead.id}
              initialMatchIds={offerSelection}
              onClose={() => setComposingOffer(false)}
            />
          ) : null}
          {editingMatch ? (
            <MatchEditDialog match={editingMatch} onClose={() => setEditingMatch(null)} />
          ) : null}
          {offerCode ? <OfferPdfDialog code={offerCode} onClose={() => setOfferCode("")} /> : null}

          <LeadDocuments
            lead={lead}
            onNewStatement={() =>
              setStatementEditor({ draft: null, matchIds: matches.map((match) => match.id) })
            }
            onNewCommitment={() => setCommitmentEditor({ draft: null, match: matches[0] ?? null })}
            onEditStatement={(draft) => setStatementEditor({ draft, matchIds: [] })}
            onEditCommitment={(draft) => setCommitmentEditor({ draft, match: null })}
          />

          <ViewingsSection lead={lead} request={viewingRequest} />
        </div>

        <aside className="detail-side">
          <FreshRoles leadId={lead.id} />

          <section className="card card-pad stack" aria-labelledby="statusz">
            <h2 id="statusz">Státusz</h2>
            <fieldset className="segmented segmented-wide">
              <legend className="sr-only">Ügyfél állapota</legend>
              {(["open", "viewing", "follow_up"] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  aria-pressed={lead.status === status}
                  disabled={action.isPending || lead.status === "closed"}
                  onClick={() =>
                    run({ action: "update_lead", leadId: lead.id, status }, "Az állapot frissítve.")
                  }
                >
                  {status === "open"
                    ? "Nyitott"
                    : status === "viewing"
                      ? "Megtekintés"
                      : "Utánkövetés"}
                </button>
              ))}
            </fieldset>
            {lead.status === "closed" ? (
              <p className="notice notice-warn">
                Az ügy lezárva: {closeReasonLabel(lead.closedReason)}. Újranyitással folytatható.
              </p>
            ) : null}
          </section>

          <section className="card card-pad stack" aria-labelledby="felelos">
            <div className="section-head">
              <h2 id="felelos">Felelős</h2>
              {data.viewer.isBoss ? (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => setDialog("share")}
                >
                  <UserRoundPlus size={14} /> Megosztás
                </button>
              ) : null}
            </div>
            <div className="row">
              <Avatar
                name={lead.ownerName}
                src={data.team.find((member) => member.id === lead.ownerId)?.avatarUrl}
              />
              <div className="grow">
                <b>{lead.ownerName}</b>
                <small className="cell-sub">{lead.ownerId}</small>
              </div>
            </div>
            {assignments.length ? (
              <ol className="assignment-list">
                {assignments.map((assignment) => (
                  <li key={assignment.id}>
                    <b>
                      {assignment.fromOwnerName || "–"} → {assignment.toOwnerName}
                    </b>
                    <small>
                      {assignment.actorName} · {dateTime(assignment.createdAt)}
                    </small>
                    {assignment.reason ? <span>{assignment.reason}</span> : null}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="muted">Még nem történt átadás.</p>
            )}
          </section>
        </aside>
      </div>

      {calendarOpen ? (
        <QuickCalendarDialog
          leadId={String(lead.id)}
          initialText={lead.name}
          onClose={() => setCalendarOpen(false)}
        />
      ) : null}

      {dialog === "edit" ? (
        <ProfileDialog
          lead={lead}
          pending={action.isPending}
          onClose={() => setDialog(null)}
          onSave={(values) => {
            run(
              { action: "update_customer_profile", leadId: lead.id, ...values },
              "Az adatok mentve.",
            );
            setDialog(null);
          }}
        />
      ) : null}

      {dialog === "requirements" ? (
        <RequirementsDialog
          lead={lead}
          pending={action.isPending}
          onClose={() => setDialog(null)}
          onSave={(values) => {
            run({ action: "update_lead", leadId: lead.id, ...values }, "A keresési igény mentve.");
            setDialog(null);
          }}
        />
      ) : null}

      {dialog === "seller" ? (
        <SellerDialog
          details={sellerDetails}
          pending={action.isPending}
          onClose={() => setDialog(null)}
          onSave={(seller) =>
            action.mutate(
              { action: "update_seller_details", leadId: lead.id, seller },
              {
                onSuccess: (snapshot) => {
                  queryClient.invalidateQueries({ queryKey: ["fresh-customer", lead.id] });
                  toast(
                    snapshot.created?.freshPropertyId
                      ? "Az eladó ingatlan mentve, Fresh Meat piszkozatként is rögzítve."
                      : "Az eladó ingatlan mentve.",
                  );
                  if (snapshot.created?.freshWarning) toast(snapshot.created.freshWarning, "error");
                  setDialog(null);
                },
                onError: (error) =>
                  toast(error instanceof Error ? error.message : "A mentés nem sikerült.", "error"),
              },
            )
          }
        />
      ) : null}

      {roleChoice ? (
        <RoleDialog
          current={role}
          initial={roleChoice}
          details={sellerDetails}
          pending={action.isPending}
          onClose={() => setRoleChoice(null)}
          onSave={(next, seller) =>
            action.mutate(
              { action: "set_customer_role", leadId: lead.id, role: next, seller },
              {
                onSuccess: (snapshot) => {
                  queryClient.invalidateQueries({ queryKey: ["fresh-customer", lead.id] });
                  setRoleChoice(null);
                  const updated = snapshot.leads.find((item) => item.id === lead.id);
                  // Új vevőnél, amíg nincs igény, rögtön a keresési igény jön.
                  const needsDemand = !isBuyer && next !== "seller" && !updated?.propertyType;
                  toast(
                    needsDemand
                      ? `Szerepkör: ${ROLE_LABEL[next]}. Töltsd ki a keresési igényt.`
                      : `Szerepkör: ${ROLE_LABEL[next]}.`,
                  );
                  if (snapshot.created?.freshPropertyId)
                    toast("Az eladó ingatlan Fresh Meat piszkozatként is rögzítve.");
                  if (snapshot.created?.freshWarning) toast(snapshot.created.freshWarning, "error");
                  if (needsDemand) setDialog("requirements");
                },
                onError: (error) =>
                  toast(error instanceof Error ? error.message : "A mentés nem sikerült.", "error"),
              },
            )
          }
        />
      ) : null}

      {dialog === "close" ? (
        <CloseDialog
          pending={action.isPending}
          onClose={() => setDialog(null)}
          onSave={(reason, note) => {
            run({ action: "close_lead", leadId: lead.id, reason, note }, "Az ügy lezárva.");
            setDialog(null);
          }}
        />
      ) : null}

      {dialog === "share" ? (
        <CustomerSharingDialog lead={lead} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}

/** Eladó ügyfél kártyája: az eladó ingatlan adatai és a Fresh Meat válasz. */
function SellerSection({
  details,
  closed,
  isBuyer,
  pending,
  onEdit,
  onAddBuyer,
}: {
  details: SellerDetails | null;
  closed: boolean;
  isBuyer: boolean;
  pending: boolean;
  onEdit: () => void;
  onAddBuyer: () => void;
}) {
  const facts: [string, string][] = details
    ? [
        [
          "Ingatlan típusa",
          [details.propertyType, details.propertySubtype].filter(Boolean).join(" · "),
        ],
        ["Helyszín", [details.city, details.district].filter(Boolean).join(" · ")],
        ["Cím", details.address],
        [details.dealType === "rent" ? "Bérleti díj" : "Irányár", askingPriceLabel(details)],
        ["Alapterület", details.area ? `${details.area} m²` : ""],
        ["Szobák", details.rooms ? `${details.rooms} szoba` : ""],
        ["Állapot", details.condition],
      ]
    : [];
  return (
    <section className="card card-pad stack" aria-labelledby="eladoingatlan">
      <div className="section-head">
        <p className="eyebrow">{details?.dealType === "rent" ? "Bérbeadó" : "Eladó"}</p>
        <h2 id="eladoingatlan">
          {details?.dealType === "rent" ? "A kiadó ingatlan" : "Az eladó ingatlan"}
        </h2>
        <div className="row-wrap">
          <button type="button" className="btn btn-sm" disabled={closed} onClick={onEdit}>
            <Pencil size={14} /> {details ? "Adatok szerkesztése" : "Adatok megadása"}
          </button>
          {!isBuyer ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              disabled={closed || pending}
              onClick={onAddBuyer}
            >
              <SearchCheck size={14} /> Vevő is
            </button>
          ) : null}
          {details ? (
            <span className={details.freshMeat ? "chip chip-gold" : "chip chip-neutral"}>
              {details.freshMeat ? <Beef size={13} /> : null}
              {details.freshMeat ? " Van Fresh Meat-je" : "Nincs Fresh Meat-je"}
            </span>
          ) : null}
        </div>
      </div>
      {details ? (
        <div className="facts">
          {facts
            .filter(([, value]) => value)
            .map(([label, value]) => (
              <Fact key={label} label={label}>
                {value}
              </Fact>
            ))}
        </div>
      ) : (
        <p className="muted">
          Az eladó ingatlan adatai még nincsenek a kartonon. Fresh Meat-ből érkezett eladónál a
          kapcsolt ingatlan a jobb oldali Fresh Meat dobozban látható.
        </p>
      )}
    </section>
  );
}

function SellerDialog({
  details,
  pending,
  onClose,
  onSave,
}: {
  details: SellerDetails | null;
  pending: boolean;
  onClose: () => void;
  onSave: (seller: SellerValues) => void;
}) {
  const fresh = useFreshFeatures();
  const [values, setValues] = useState<SellerValues>(() =>
    details ? { ...details } : initialSeller(),
  );
  const [error, setError] = useState("");
  const { dirty } = useDirty(values);
  const submit = () => {
    if (!values.propertyType || !values.city.trim()) {
      setError("Add meg az eladó ingatlan típusát és települését.");
      return;
    }
    if (values.freshMeat === null) {
      setError("Válaszolj a kérdésre: van Fresh Meat-je?");
      return;
    }
    onSave(values);
  };
  return (
    <Modal
      open
      title="Az eladó ingatlan"
      size="form"
      dirty={dirty}
      onClose={onClose}
      footer={
        <>
          <ModalCancel>Mégsem</ModalCancel>
          <button type="button" className="btn btn-primary" disabled={pending} onClick={submit}>
            {pending ? "Mentés…" : "Mentés"}
          </button>
        </>
      }
    >
      <div className="lead-form">
        {error ? (
          <p className="notice notice-danger" role="alert">
            {error}
          </p>
        ) : null}
        <SellerFields
          value={values}
          onChange={setValues}
          freshEnabled={fresh.data?.enabled === true}
        />
      </div>
    </Modal>
  );
}

const ROLE_CHOICES: { role: CustomerRole; title: string; hint: string }[] = [
  { role: "buyer", title: "Vevő", hint: "Ingatlant keres: keresési igény és párosítás." },
  { role: "seller", title: "Eladó", hint: "Ingatlant ad el: az eladó ingatlan adatai." },
  { role: "both", title: "Vevő és eladó", hint: "Elad és közben vásárol is." },
];

function RoleIcon({ role, size }: { role: CustomerRole; size: number }) {
  if (role === "buyer") return <SearchCheck size={size} aria-hidden="true" />;
  if (role === "seller") return <KeyRound size={size} aria-hidden="true" />;
  return <UserRound size={size} aria-hidden="true" />;
}

/** Szerepkör-váltás: vevő, eladó vagy mindkettő. Adat nem vész el, csak a szerep változik. */
function RoleDialog({
  current,
  initial,
  details,
  pending,
  onClose,
  onSave,
}: {
  current: CustomerRole;
  initial: CustomerRole;
  details: SellerDetails | null;
  pending: boolean;
  onClose: () => void;
  onSave: (role: CustomerRole, seller: SellerValues | undefined) => void;
}) {
  const fresh = useFreshFeatures();
  const [choice, setChoice] = useState<CustomerRole>(initial);
  const [seller, setSeller] = useState<SellerValues>(() =>
    details ? { ...details } : initialSeller(),
  );
  const [error, setError] = useState("");
  const { dirty } = useDirty({ choice, seller });
  const wasBuyer = current !== "seller";
  const wasSeller = current !== "buyer";
  const addsSeller = choice !== "buyer" && !wasSeller;
  const dropsBuyer = choice === "seller" && wasBuyer;
  const dropsSeller = choice === "buyer" && wasSeller;
  const addsBuyer = choice !== "seller" && !wasBuyer;

  // Az eladó ingatlan adatai nem kötelezők: típus nélkül csak a szerepkör változik, az adatok
  // később a kartonon ("Adatok megadása") is megadhatók.
  const sendsSeller = addsSeller && (seller.propertyType !== "" || seller.freshMeat === true);

  const submit = () => {
    if (sendsSeller) {
      if (!seller.propertyType || !seller.city.trim()) {
        setError("Add meg az eladó ingatlan típusát és települését, vagy hagyd üresen a típust.");
        return;
      }
      if (seller.freshMeat === null) {
        setError("Válaszolj a kérdésre: van Fresh Meat-je?");
        return;
      }
    }
    onSave(choice, sendsSeller ? seller : undefined);
  };

  return (
    <Modal
      open
      title="Szerepkör"
      size="form"
      dirty={dirty && choice !== initial}
      onClose={onClose}
      footer={
        <>
          <ModalCancel>Mégsem</ModalCancel>
          <button
            type="button"
            className="btn btn-primary"
            disabled={pending || choice === current}
            onClick={submit}
          >
            {pending ? "Mentés…" : "Mentés"}
          </button>
        </>
      }
    >
      <div className="lead-form">
        <fieldset className="kind-choices kind-choices-3">
          <legend className="sr-only">Szerepkör</legend>
          {ROLE_CHOICES.map((item) => (
            <button
              key={item.role}
              type="button"
              aria-pressed={choice === item.role}
              className={`kind-choice role-${item.role}`}
              onClick={() => {
                setChoice(item.role);
                setError("");
              }}
            >
              <span className="kind-choice-icon" aria-hidden="true">
                <RoleIcon role={item.role} size={20} />
              </span>
              <b>{item.title}</b>
              <small>{item.hint}</small>
              {current === item.role ? <span className="chip chip-neutral">Jelenlegi</span> : null}
            </button>
          ))}
        </fieldset>

        {dropsBuyer ? (
          <p className="notice notice-warn">
            A vevői keresés és az ajánlások leállnak. A keresési igény és a párosítások megmaradnak,
            visszaváltáskor újra élnek.
          </p>
        ) : null}
        {dropsSeller ? (
          <p className="notice">
            Az eladó ingatlan adatai a kartonon elrejtődnek, de megmaradnak. A kapcsolt Fresh Meat
            ingatlanok nem változnak.
          </p>
        ) : null}
        {addsBuyer ? (
          <p className="notice">
            Mentés után a keresési igényt is kitöltheted; addig a City Life kínálatban keresünk.
          </p>
        ) : null}

        {addsSeller ? (
          <>
            <p className="notice">
              Az eladó ingatlan adatai nem kötelezők: hagyd üresen, és később a kartonon is
              megadhatod.
            </p>
            {error ? (
              <p className="notice notice-danger" role="alert">
                {error}
              </p>
            ) : null}
            <SellerFields
              value={seller}
              onChange={setSeller}
              freshEnabled={fresh.data?.enabled === true}
            />
          </>
        ) : null}
      </div>
    </Modal>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="fact">
      <small>{label}</small>
      <b>{children}</b>
    </div>
  );
}

function NoteForm({ disabled, onSubmit }: { disabled: boolean; onSubmit: (body: string) => void }) {
  const [body, setBody] = useState("");
  return (
    <form
      className="note-form"
      onSubmit={(event) => {
        event.preventDefault();
        const text = body.trim();
        if (!text) return;
        onSubmit(text);
        setBody("");
      }}
    >
      <label className="sr-only" htmlFor="note-body">
        Új bejegyzés
      </label>
      <textarea
        id="note-body"
        className="textarea"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
            event.preventDefault();
            const text = body.trim();
            if (!text || disabled) return;
            onSubmit(text);
            setBody("");
          }
        }}
        placeholder="Mit történt? Hívás, megtekintés, ajánlat…"
      />
      <div className="row">
        <span className="field-hint">Ctrl+Enterrel is küldhető</span>
        <span className="spacer" />
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={disabled || !body.trim()}
        >
          <StickyNote size={15} /> Bejegyzés mentése
        </button>
      </div>
    </form>
  );
}

function FollowUpForm({
  lead,
  disabled,
  onSave,
}: {
  lead: Lead;
  disabled: boolean;
  onSave: (at: string, note: string) => void;
}) {
  const [at, setAt] = useState(lead.nextFollowUpAt);
  const [note, setNote] = useState(lead.nextFollowUpNote);

  const nextMonday = () => {
    const day = new Date(`${todayKey()}T12:00:00Z`);
    day.setUTCDate(day.getUTCDate() + ((8 - day.getUTCDay()) % 7 || 7));
    setAt(day.toISOString().slice(0, 10));
  };

  const addDays = (days: number) => {
    const base = /^\d{4}-\d{2}-\d{2}$/.test(at) ? new Date(`${at}T12:00:00`) : new Date();
    base.setDate(base.getDate() + days);
    setAt(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Budapest" }).format(base));
  };

  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        onSave(at, note);
      }}
    >
      <label className="field">
        <span className="field-label">Dátum</span>
        <input
          className="input"
          type="date"
          value={at}
          onChange={(event) => setAt(event.target.value)}
        />
      </label>
      <div className="row-wrap">
        <button type="button" className="btn btn-sm" onClick={() => addDays(1)}>
          + 1 nap
        </button>
        <button type="button" className="btn btn-sm" onClick={() => addDays(7)}>
          +1 hét
        </button>
        <button type="button" className="btn btn-sm" onClick={() => addDays(14)}>
          +2 hét
        </button>
        <button type="button" className="btn btn-sm" onClick={nextMonday}>
          Jövő hétfő
        </button>
      </div>
      <label className="field">
        <span className="field-label">Megjegyzés</span>
        <input
          className="input"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Mit kell tenni?"
        />
      </label>
      <div className="row-wrap">
        <button type="submit" className="btn btn-primary btn-sm" disabled={disabled}>
          <CalendarPlus size={15} /> Mentés
        </button>
        {at ? (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={disabled}
            onClick={() => {
              setAt("");
              onSave("", "");
            }}
          >
            Törlés
          </button>
        ) : null}
      </div>
    </form>
  );
}

function ProfileDialog({
  lead,
  pending,
  onClose,
  onSave,
}: {
  lead: Lead;
  pending: boolean;
  onClose: () => void;
  onSave: (values: {
    name: string;
    phone: string;
    email: string;
    address: string;
    addressMode: AddressMode;
  }) => void;
}) {
  const [name, setName] = useState(lead.name);
  const [phone, setPhone] = useState(lead.phone);
  const [email, setEmail] = useState(lead.email);
  const [address, setAddress] = useState(lead.address);
  const [addressMode, setAddressMode] = useState<AddressMode>(lead.addressMode ?? "formal");
  const { dirty } = useDirty({ name, phone, email, address, addressMode });

  return (
    <Modal
      open
      title="Ügyfél alapadatai"
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <ModalCancel />
          <button type="submit" form="profile-form" className="btn btn-primary" disabled={pending}>
            Mentés
          </button>
        </>
      }
    >
      {lead.sharedCustomerId ? (
        <p className="field-hint">
          A nevet és telefont az eredeti létrehozó módosíthatja. A cím és e-mail első kitöltés után
          csak a BOSS által módosítható.
        </p>
      ) : null}
      <form
        id="profile-form"
        className="form-grid"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ name, phone, email, address, addressMode });
        }}
      >
        <label className="field full">
          <span className="field-label">Név</span>
          <input
            className="input"
            value={name}
            disabled={!!lead.sharedCustomerId && !lead.contactPermissions?.namePhone}
            onChange={(event) => setName(event.target.value)}
            required
          />
        </label>
        <label className="field">
          <span className="field-label">Telefon</span>
          <input
            className="input"
            value={phone}
            disabled={!!lead.sharedCustomerId && !lead.contactPermissions?.namePhone}
            onChange={(event) => setPhone(event.target.value)}
            placeholder="+36301234567"
          />
        </label>
        <label className="field">
          <span className="field-label">E-mail</span>
          <input
            className="input"
            type="email"
            value={email}
            disabled={!!lead.sharedCustomerId && !lead.contactPermissions?.email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="field full">
          <span className="field-label">Lakcím</span>
          <input
            className="input"
            value={address}
            disabled={!!lead.sharedCustomerId && !lead.contactPermissions?.address}
            onChange={(event) => setAddress(event.target.value)}
          />
        </label>
        <div className="full">
          <DealToggle
            label="Ügyfél megszólítása"
            value={addressMode}
            options={ADDRESS_MODE_OPTIONS}
            disabled={pending}
            onChange={setAddressMode}
          />
        </div>
      </form>
    </Modal>
  );
}

const REQUIREMENT_TEXT_FIELDS = [
  ["city", "Település"],
  ["district", "Városrész"],
  ["location", "Kívánt helyszín / utca"],
  ["budget", "Árkeret szövegesen"],
  ["minBudget", "Minimum ár (millió Ft)"],
  ["maxBudget", "Maximum ár (millió Ft)"],
  ["minArea", "Minimum alapterület (m²)"],
  ["roomCount", "Minimum szobaszám"],
  ["bedroomCount", "Hálószobák"],
  ["floorPreference", "Emelet"],
  ["condition", "Állapot"],
] as const;

function RequirementsDialog({
  lead,
  pending,
  onClose,
  onSave,
}: {
  lead: Lead;
  pending: boolean;
  onClose: () => void;
  onSave: (values: Record<string, string | boolean>) => void;
}) {
  const [text, setText] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      [
        ...REQUIREMENT_TEXT_FIELDS.map(([key]) => key),
        "propertyType",
        "propertySubtype",
        "requiredConditions",
        "preferredConditions",
      ].map((key) => [key, String((lead as Record<string, unknown>)[key] ?? "")]),
    ),
  );
  const [flags, setFlags] = useState({
    livingRoomRequired: !!lead.livingRoomRequired,
    elevatorRequired: !!lead.elevatorRequired,
    balconyRequired: !!lead.balconyRequired,
    searchCityLife: !!lead.searchCityLife,
    searchPrivate: !!lead.searchPrivate,
  });
  const [deal, setDeal] = useState(lead.buyerDeal === "rent" ? "rent" : "buy");
  const setField = (key: string, value: string) => setText((prev) => ({ ...prev, [key]: value }));
  const setFlag = (key: keyof typeof flags, value: boolean) =>
    setFlags((prev) => ({ ...prev, [key]: value }));
  const subtypes = subtypesByType[text.propertyType ?? ""] ?? [];
  const renting = deal === "rent";
  const noSource = !renting && !flags.searchCityLife && !flags.searchPrivate;
  const { dirty } = useDirty({ text, flags, deal });

  return (
    <Modal
      open
      title="Keresési igény szerkesztése"
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <ModalCancel />
          <button
            type="submit"
            form="requirements-form"
            className="btn btn-primary"
            disabled={pending || noSource}
          >
            Mentés
          </button>
        </>
      }
    >
      <form
        id="requirements-form"
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ ...text, ...flags, buyerDeal: deal });
        }}
      >
        <DealToggle
          label="Mit szeretne?"
          value={deal}
          options={BUYER_DEAL_OPTIONS}
          onChange={setDeal}
        />
        <div className="form-grid">
          <label className="field">
            <span className="field-label">Ingatlan típusa</span>
            <select
              className="select"
              value={text.propertyType}
              onChange={(event) => {
                setField("propertyType", event.target.value);
                setField("propertySubtype", "");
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
          <label className="field">
            <span className="field-label">Alkategória</span>
            <select
              className="select"
              value={text.propertySubtype}
              disabled={!subtypes.length}
              onChange={(event) => setField("propertySubtype", event.target.value)}
            >
              <option value="">{subtypes.length ? "Nincs megadva" : "A típushoz nincs"}</option>
              {subtypes.map((subtype) => (
                <option key={subtype} value={subtype}>
                  {subtype}
                </option>
              ))}
            </select>
          </label>
          {REQUIREMENT_TEXT_FIELDS.map(([key, label]) => (
            <label
              key={key}
              htmlFor={`requirement-${key}`}
              className={`field${key === "location" ? " full" : ""}`}
            >
              <span className="field-label">
                {renting && key === "minBudget"
                  ? "Minimum bérleti díj (ezer Ft/hó)"
                  : renting && key === "maxBudget"
                    ? "Maximum bérleti díj (ezer Ft/hó)"
                    : label}
              </span>
              {key === "city" ? (
                <CityAutocomplete
                  id={`requirement-${key}`}
                  value={text[key] ?? ""}
                  onChange={(city) => setField(key, city)}
                  placeholder="Például Debrecen"
                />
              ) : (
                <input
                  id={`requirement-${key}`}
                  className="input"
                  value={text[key]}
                  onChange={(event) => setField(key, event.target.value)}
                />
              )}
            </label>
          ))}
        </div>
        <div className="row-wrap">
          <label className="check">
            <input
              type="checkbox"
              checked={flags.livingRoomRequired}
              onChange={(event) => setFlag("livingRoomRequired", event.target.checked)}
            />
            Nappali kötelező
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={flags.elevatorRequired}
              onChange={(event) => setFlag("elevatorRequired", event.target.checked)}
            />
            Lift szükséges
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={flags.balconyRequired}
              onChange={(event) => setFlag("balconyRequired", event.target.checked)}
            />
            Erkély szükséges
          </label>
        </div>
        <div className="form-grid">
          <label className="field">
            <span className="field-label">Kötelező feltételek</span>
            <textarea
              className="textarea"
              value={text.requiredConditions}
              onChange={(event) => setField("requiredConditions", event.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Előnyös feltételek</span>
            <textarea
              className="textarea"
              value={text.preferredConditions}
              onChange={(event) => setField("preferredConditions", event.target.value)}
            />
          </label>
        </div>
        {renting ? (
          <p className="notice">
            Bérlésnél az automatikus keresés nem fut; a bérleményeket kézzel párosíthatod.
          </p>
        ) : (
          <fieldset className="field">
            <legend className="field-label">Keresési források</legend>
            <div className="row-wrap">
              <label className="check">
                <input
                  type="checkbox"
                  checked={flags.searchCityLife}
                  onChange={(event) => setFlag("searchCityLife", event.target.checked)}
                />
                City Life kínálat
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  checked={flags.searchPrivate}
                  onChange={(event) => setFlag("searchPrivate", event.target.checked)}
                />
                ingatlan.com magánhirdetések
              </label>
            </div>
            <span className="field-hint">Legalább az egyik forrást be kell kapcsolni.</span>
          </fieldset>
        )}
      </form>
    </Modal>
  );
}

function CloseDialog({
  pending,
  onClose,
  onSave,
}: {
  pending: boolean;
  onClose: () => void;
  onSave: (reason: string, note: string) => void;
}) {
  const first = Object.keys(closeReasons)[0] ?? "";
  const [reason, setReason] = useState(first);
  const [note, setNote] = useState("");
  const { dirty } = useDirty({ reason, note });

  return (
    <Modal
      open
      narrow
      title="Ügy lezárása"
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          <ModalCancel />
          <button type="submit" form="close-form" className="btn btn-danger" disabled={pending}>
            Lezárás
          </button>
        </>
      }
    >
      <form
        id="close-form"
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(reason, note);
        }}
      >
        <label className="field">
          <span className="field-label">Lezárás oka</span>
          <select
            className="select"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
          >
            {Object.entries(closeReasons).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Megjegyzés (nem kötelező)</span>
          <textarea
            className="textarea"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </form>
    </Modal>
  );
}
