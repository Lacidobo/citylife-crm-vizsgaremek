import {
  amountToHungarianWords,
  digitsToNumber,
  emptyCommitment,
  emptyPayment,
  missingCommitmentFields,
  paymentScheduleTotal,
} from "@crm/domain";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import { type ReactNode, useState } from "react";
import { documentPdfPath, useCommitmentDraft, useCommitmentFinalize } from "../api/modules";
import type { CommitmentData, CommitmentDocument, CommitmentParty } from "../api/types";
import { type DocPage, renderCommitment } from "../lib/document-render";
import { openPdf } from "../lib/pdf-viewer";
import { CommitmentShareButton } from "./DocumentShare";
import { useToast } from "./Toast";
import { WizardShell } from "./WizardShell";

/** A régi rendszer lépései: az okirat pontjainak sorrendjében. */
const STEPS = [
  "Átvevő",
  "Átadó",
  "Ingatlan",
  "Tulajdon",
  "Vételár",
  "Foglaló",
  "Tanúk",
  "Előnézet",
];
const LAST_STEP = STEPS.length;
const MAX_PAYMENTS = 4;

type PartyRole = "receiver" | "transferor";

const huf = (value: number) =>
  `${new Intl.NumberFormat("hu-HU", { maximumFractionDigits: 0 }).format(value).replace(/ /g, " ")} Ft`;

const cloneData = (data: CommitmentData) => JSON.parse(JSON.stringify(data)) as CommitmentData;

function Field({
  label,
  wide = false,
  children,
}: {
  label: string;
  wide?: boolean;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: a címke a gyerekként kapott beviteli mezőt burkolja
    <label className={wide ? "field full" : "field"}>
      <span className="field-label">{label}</span>
      {children}
    </label>
  );
}

function PartyForm({
  title,
  party,
  onChange,
}: {
  title: string;
  party: CommitmentParty;
  onChange: (field: keyof CommitmentParty, value: string) => void;
}) {
  const input = (field: keyof CommitmentParty, placeholder?: string) => (
    <input
      className="input"
      value={party[field]}
      placeholder={placeholder}
      onChange={(event) => onChange(field, event.target.value)}
    />
  );
  return (
    <section className="wiz-card">
      <h3>{title} adatai</h3>
      <p className="wiz-lead">A mezők az eredeti okirat 1. pontjának sorrendjét követik.</p>
      <div className="form-grid">
        <Field label="Név">{input("name")}</Field>
        <Field label="Születési név">{input("birthName")}</Field>
        <Field label="Születési hely / idő" wide>
          {input("birthPlaceDate", "Például: Debrecen, 1980. január 1.")}
        </Field>
        <Field label="Anyja neve">{input("motherName")}</Field>
        <Field label="szaj.">{input("personalId")}</Field>
        <Field label="aaj.">{input("taxId")}</Field>
        <Field label="Lakcím" wide>
          {input("address")}
        </Field>
      </div>
    </section>
  );
}

/** Foglaló okirat nyolc lépésben (a régi commitment-document-module szerint); a véglegesítés két A4-es oldalt ment. */
export function CommitmentEditor({
  draft,
  leadId = null,
  initialData,
  onClose,
  onSaved,
}: {
  draft?: CommitmentDocument | null;
  /** Az ügyfél, akihez az okirat tartozik (a karton adja); piszkozatnál a mentett kötés érvényes. */
  leadId?: number | null;
  /** Előtöltött adatok új okirathoz (ügyfél és párosított ingatlan). */
  initialData?: CommitmentData;
  onClose: () => void;
  onSaved: (document: CommitmentDocument) => void;
}) {
  const toast = useToast();
  const saveDraft = useCommitmentDraft();
  const finalize = useCommitmentFinalize();
  const [draftId, setDraftId] = useState<number | null>(draft?.id ?? null);
  const [data, setData] = useState<CommitmentData>(() =>
    draft ? cloneData(draft.data) : initialData ? cloneData(initialData) : emptyCommitment(),
  );
  const linkedLeadId = draft?.leadId ?? leadId;
  const [step, setStep] = useState(() =>
    draft ? Math.max(1, Math.min(LAST_STEP, draft.draftStep)) : 1,
  );
  const [pages, setPages] = useState<DocPage[]>([]);
  const [rendering, setRendering] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [missing, setMissing] = useState<string[]>([]);
  // A véglegesítés után a „Kész” nézet mutatja az okiratot és a további műveleteket.
  const [done, setDone] = useState<CommitmentDocument | null>(null);

  const busy = saveDraft.isPending || finalize.isPending || rendering;
  const scheduleTotal = paymentScheduleTotal(data.paymentSchedule);
  const purchasePrice = digitsToNumber(data.sale.purchasePriceNumeric);
  const hasPaymentAmount = data.paymentSchedule.some(
    (item) => digitsToNumber(item.amountNumeric) !== null,
  );
  const paymentDifference =
    purchasePrice !== null && hasPaymentAmount ? scheduleTotal - purchasePrice : null;

  /** Minden módosítás után törli a korábbi hibát, a hiányzó-listát és az elavult előnézetet. */
  const edit = (change: (current: CommitmentData) => CommitmentData) => {
    setData(change);
    setDirty(true);
    setError("");
    setMissing([]);
    setPages([]);
  };

  const patchParty = (role: PartyRole, field: keyof CommitmentParty, value: string) =>
    edit((current) => ({ ...current, [role]: { ...current[role], [field]: value } }));
  const patchProperty = (field: keyof CommitmentData["property"], value: string) =>
    edit((current) => ({ ...current, property: { ...current.property, [field]: value } }));
  const patchSale = (field: keyof CommitmentData["sale"], value: string) =>
    edit((current) => {
      const sale = { ...current.sale, [field]: value };
      if (field === "purchasePriceNumeric") sale.purchasePriceWords = amountToHungarianWords(value);
      return { ...current, sale };
    });
  const patchPayment = (index: number, field: string, value: string) =>
    edit((current) => ({
      ...current,
      paymentSchedule: current.paymentSchedule.map((item, itemIndex) => {
        if (itemIndex !== index) return item;
        const updated = { ...item, [field]: value };
        if (field === "amountNumeric") updated.amountWords = amountToHungarianWords(value);
        return updated;
      }),
    }));
  const addPayment = () =>
    edit((current) =>
      current.paymentSchedule.length >= MAX_PAYMENTS
        ? current
        : {
            ...current,
            paymentSchedule: [
              ...current.paymentSchedule,
              emptyPayment(`payment-${Date.now()}-${current.paymentSchedule.length + 1}`),
            ],
          },
    );
  const removePayment = (index: number) =>
    edit((current) =>
      current.paymentSchedule.length <= 1
        ? current
        : {
            ...current,
            paymentSchedule: current.paymentSchedule.filter((_, itemIndex) => itemIndex !== index),
          },
    );
  const patchDeposit = (field: keyof CommitmentData["deposit"], value: string) =>
    edit((current) => {
      const deposit = { ...current.deposit, [field]: value };
      if (field === "amountNumeric") deposit.amountWords = amountToHungarianWords(value);
      return { ...current, deposit: deposit as CommitmentData["deposit"] };
    });
  const patchDated = (field: keyof CommitmentData["dated"], value: string) =>
    edit((current) => ({ ...current, dated: { ...current.dated, [field]: value } }));
  const patchWitness = (index: number, field: string, value: string) =>
    edit((current) => ({
      ...current,
      witnesses: current.witnesses.map((witness, witnessIndex) =>
        witnessIndex === index ? { ...witness, [field]: value } : witness,
      ) as CommitmentData["witnesses"],
    }));

  const goBack = () => {
    setStep((current) => Math.max(1, current - 1));
    setError("");
    setMissing([]);
  };

  async function goForward() {
    if (step === 6) {
      if (!data.deposit.paymentMethod) {
        setError("Kérlek, válaszd ki a foglaló fizetési módját.");
        return;
      }
      if (
        data.deposit.paymentMethod === "bank_transfer" &&
        !data.deposit.receiverBankAccount.trim()
      ) {
        setError("Banki átutalás esetén az Átvevő bankszámlaszámának megadása kötelező.");
        return;
      }
    }
    setError("");
    setMissing([]);
    if (step === LAST_STEP - 1) {
      // A hetedik lépés után készül el a két oldalas előnézet, pontosan az, ami a PDF-be kerül.
      setRendering(true);
      try {
        setPages(await renderCommitment(data));
        setStep(LAST_STEP);
      } catch {
        setError("A dokumentum előnézete nem készíthető el.");
      } finally {
        setRendering(false);
      }
      return;
    }
    setStep((current) => Math.min(LAST_STEP, current + 1));
  }

  function save() {
    setError("");
    setMissing([]);
    saveDraft.mutate(
      {
        ...(draftId ? { draftId } : {}),
        ...(linkedLeadId ? { leadId: linkedLeadId } : {}),
        data,
        draftStep: step,
      },
      {
        onSuccess: (result) => {
          setDraftId(result.document.id);
          setDirty(false);
          toast("Piszkozat elmentve.");
        },
        onError: (cause) =>
          setError(cause instanceof Error ? cause.message : "A piszkozat mentése nem sikerült."),
      },
    );
  }

  async function finalizeDocument() {
    const absent = missingCommitmentFields(data);
    if (absent.length) {
      setError("A végleges okirat mentése nem sikerült: hiányzó adatok vannak.");
      setMissing(absent);
      return;
    }
    setError("");
    setMissing([]);
    try {
      const rendered = pages.length === 2 ? pages : await renderCommitment(data);
      finalize.mutate(
        {
          ...(draftId ? { draftId } : {}),
          ...(linkedLeadId ? { leadId: linkedLeadId } : {}),
          data,
          pages: rendered.map((page) => ({
            dataUrl: page.dataUrl,
            width: page.width,
            height: page.height,
          })),
        },
        {
          onSuccess: (result) => {
            setDirty(false);
            toast("A foglaló okirat elkészült.");
            setDone(result.document);
          },
          onError: (cause) =>
            setError(
              cause instanceof Error ? cause.message : "A végleges okirat mentése nem sikerült.",
            ),
        },
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Az okirat előállítása nem sikerült.");
    }
  }

  const pdfPath = done ? documentPdfPath("commitment", done.id) : "";

  return (
    <WizardShell
      title="Foglaló okirat"
      badge={draftId && !done ? "PISZKOZAT" : undefined}
      steps={STEPS}
      step={step}
      dirty={!done && dirty}
      onClose={done ? () => onSaved(done) : onClose}
      error={
        error ? (
          <>
            <strong>{error}</strong>
            {missing.length ? (
              <ul>
                {missing.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            ) : null}
          </>
        ) : undefined
      }
      banner={
        draftId && !done ? (
          <div className="wiz-banner">
            <strong>PISZKOZAT</strong>
            <span>A részleges adatok mentve vannak; később ugyanitt folytathatod.</span>
          </div>
        ) : null
      }
      footer={
        done
          ? null
          : {
              left:
                step > 1 ? (
                  <button type="button" className="btn" disabled={busy} onClick={goBack}>
                    <ArrowLeft size={16} /> Vissza
                  </button>
                ) : null,
              center: (
                <button type="button" className="btn" disabled={busy} onClick={save}>
                  <Save size={16} />{" "}
                  {saveDraft.isPending
                    ? "Mentés…"
                    : draftId
                      ? "Piszkozat frissítése"
                      : "Piszkozat mentése"}
                </button>
              ),
              right:
                step < LAST_STEP ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy}
                    onClick={() => void goForward()}
                  >
                    {rendering ? "Előnézet készítése…" : "Tovább"} <ArrowRight size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || pages.length !== 2}
                    onClick={() => void finalizeDocument()}
                  >
                    <FileCheck2 size={16} />{" "}
                    {finalize.isPending ? "PDF készítése…" : "Véglegesítés és mentés"}
                  </button>
                ),
            }
      }
    >
      {done ? (
        <section className="wiz-success">
          <CheckCircle2 size={44} />
          <h3>A foglaló okirat végleges PDF-je elkészült.</h3>
          <p className="doc-id">{done.documentId}</p>
          <p className="muted">
            A rendszer az eredeti PDF-et tartósan eltárolta. Későbbi megnyitáskor nem készül új
            változat.
          </p>
          <div className="wiz-success-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openPdf(pdfPath, "Foglaló okirat")}
            >
              <FileText size={18} /> PDF megnyitása
            </button>
            <a
              className="btn"
              href={documentPdfPath("commitment", done.id, true)}
              download={done.fileName}
            >
              <Download size={18} /> PDF letöltése
            </a>
            <CommitmentShareButton document={done} />
            <button type="button" className="btn" onClick={() => onSaved(done)}>
              <ArrowLeft size={18} /> Vissza a CRM-be
            </button>
          </div>
        </section>
      ) : null}
      {!done ? (
        <>
          {step === 1 ? (
            <PartyForm
              title="Átvevő"
              party={data.receiver}
              onChange={(field, value) => patchParty("receiver", field, value)}
            />
          ) : null}
          {step === 2 ? (
            <PartyForm
              title="Átadó"
              party={data.transferor}
              onChange={(field, value) => patchParty("transferor", field, value)}
            />
          ) : null}

          {step === 3 ? (
            <section className="wiz-card">
              <h3>Ingatlan adatai</h3>
              <p className="wiz-lead">Az adatok az okirat 2. és 2.1 pontjába kerülnek.</p>
              <div className="form-grid">
                <Field label="Település">
                  <input
                    className="input"
                    value={data.property.city}
                    onChange={(event) => patchProperty("city", event.target.value)}
                  />
                </Field>
                <Field label="Helyrajzi szám">
                  <input
                    className="input"
                    value={data.property.parcelNumber}
                    onChange={(event) => patchProperty("parcelNumber", event.target.value)}
                  />
                </Field>
                <Field label="Alapterület (m²)">
                  <input
                    className="input"
                    inputMode="decimal"
                    value={data.property.area}
                    onChange={(event) => patchProperty("area", event.target.value)}
                  />
                </Field>
                <Field label="Ingatlan megnevezése">
                  <input
                    className="input"
                    value={data.property.designation}
                    onChange={(event) => patchProperty("designation", event.target.value)}
                  />
                </Field>
                <Field label="Tényleges cím" wide>
                  <input
                    className="input"
                    value={data.property.address}
                    onChange={(event) => patchProperty("address", event.target.value)}
                  />
                </Field>
              </div>
            </section>
          ) : null}

          {step === 4 ? (
            <section className="wiz-card">
              <h3>Tulajdonosi / tulajdoni adatok</h3>
              <div className="form-grid">
                <Field label="Tulajdonos / tulajdonosok" wide>
                  <textarea
                    className="textarea"
                    value={data.property.owners}
                    onChange={(event) => patchProperty("owners", event.target.value)}
                  />
                </Field>
                <Field label="Tulajdoni hányad">
                  <input
                    className="input"
                    value={data.property.ownershipShare}
                    placeholder="Például: 1/1"
                    onChange={(event) => patchProperty("ownershipShare", event.target.value)}
                  />
                </Field>
                <Field label="Tulajdoni lap száma">
                  <input
                    className="input"
                    value={data.property.titleDeedNumber}
                    onChange={(event) => patchProperty("titleDeedNumber", event.target.value)}
                  />
                </Field>
              </div>
            </section>
          ) : null}

          {step === 5 ? (
            <section className="wiz-card">
              <h3>Vételár és fizetési ütemezés</h3>
              <div className="form-grid">
                <Field label="Adásvételi szerződés megkötésének határideje" wide>
                  <input
                    className="input"
                    type="date"
                    value={data.sale.contractDeadline}
                    onChange={(event) => patchSale("contractDeadline", event.target.value)}
                  />
                </Field>
                <Field label="Vételár számmal">
                  <input
                    className="input"
                    inputMode="numeric"
                    value={data.sale.purchasePriceNumeric}
                    placeholder="Például: 50 000 000"
                    onChange={(event) => patchSale("purchasePriceNumeric", event.target.value)}
                  />
                </Field>
                <Field label="Vételár betűvel">
                  <input
                    className="input"
                    value={data.sale.purchasePriceWords}
                    onChange={(event) => patchSale("purchasePriceWords", event.target.value)}
                  />
                </Field>
              </div>

              <div className="section-head">
                <div>
                  <h4>A vételár megfizetésének ütemezése</h4>
                  <p className="muted">
                    Legalább 1, legfeljebb 4 tényleges fizetési ütem rögzíthető.
                  </p>
                </div>
                {data.paymentSchedule.length < MAX_PAYMENTS ? (
                  <button type="button" className="btn btn-sm" onClick={addPayment}>
                    <Plus size={15} /> Fizetési ütem hozzáadása
                  </button>
                ) : null}
              </div>

              {data.paymentSchedule.map((payment, index) => (
                <div key={payment.id || index} className="card card-pad stack">
                  <div className="section-head">
                    <b>{index + 1}. fizetési ütem</b>
                    <button
                      type="button"
                      className="btn btn-sm btn-ghost"
                      disabled={data.paymentSchedule.length === 1}
                      onClick={() => removePayment(index)}
                      aria-label={`${index + 1}. fizetési ütem törlése`}
                    >
                      <Trash2 size={14} /> Törlés
                    </button>
                  </div>
                  <div className="form-grid">
                    <Field label="Megnevezés / jogcím" wide>
                      <input
                        className="input"
                        value={payment.title}
                        placeholder="Például: Foglaló, vételárrész, bankhitel"
                        onChange={(event) => patchPayment(index, "title", event.target.value)}
                      />
                    </Field>
                    <Field label="Összeg">
                      <input
                        className="input"
                        inputMode="numeric"
                        value={payment.amountNumeric}
                        placeholder="Például: 5 000 000"
                        onChange={(event) =>
                          patchPayment(index, "amountNumeric", event.target.value)
                        }
                      />
                    </Field>
                    <Field label="Összeg betűvel">
                      <input
                        className="input"
                        value={payment.amountWords}
                        onChange={(event) => patchPayment(index, "amountWords", event.target.value)}
                      />
                    </Field>
                    <Field label="Fizetési határidő">
                      <input
                        className="input"
                        type="date"
                        value={payment.dueDate}
                        onChange={(event) => patchPayment(index, "dueDate", event.target.value)}
                      />
                    </Field>
                    <Field label="Megjegyzés / feltétel (opcionális)" wide>
                      <textarea
                        className="textarea"
                        value={payment.note}
                        onChange={(event) => patchPayment(index, "note", event.target.value)}
                      />
                    </Field>
                  </div>
                </div>
              ))}

              <div className="row-wrap">
                <span>
                  Ütemek összege: <b>{huf(scheduleTotal)}</b>
                </span>
                {purchasePrice !== null ? (
                  <span>
                    Teljes vételár: <b>{huf(purchasePrice)}</b>
                  </span>
                ) : null}
              </div>
              {paymentDifference !== null && paymentDifference !== 0 ? (
                <p className="notice notice-warn">
                  <AlertTriangle size={16} /> A fizetési ütemek összege{" "}
                  {huf(Math.abs(paymentDifference))}-tal eltér a teljes vételártól.
                </p>
              ) : null}
            </section>
          ) : null}

          {step === 6 ? (
            <section className="wiz-card">
              <h3>Foglaló adatai</h3>
              <div className="form-grid">
                <Field label="Foglaló összege számmal">
                  <input
                    className="input"
                    inputMode="numeric"
                    value={data.deposit.amountNumeric}
                    placeholder="Például: 5 000 000"
                    onChange={(event) => patchDeposit("amountNumeric", event.target.value)}
                  />
                </Field>
                <Field label="Foglaló összege betűvel">
                  <input
                    className="input"
                    value={data.deposit.amountWords}
                    onChange={(event) => patchDeposit("amountWords", event.target.value)}
                  />
                </Field>
                <Field label="Foglaló fizetési módja" wide>
                  <select
                    className="select"
                    value={data.deposit.paymentMethod}
                    onChange={(event) => patchDeposit("paymentMethod", event.target.value)}
                  >
                    <option value="">Válassz fizetési módot…</option>
                    <option value="cash">Készpénz</option>
                    <option value="bank_transfer">Banki átutalás</option>
                  </select>
                </Field>
                {data.deposit.paymentMethod === "bank_transfer" ? (
                  <Field label="Átvevő bankszámlaszáma" wide>
                    <input
                      className="input"
                      value={data.deposit.receiverBankAccount}
                      autoComplete="off"
                      placeholder="Magyar bankszámlaszám, IBAN vagy más számlaformátum"
                      onChange={(event) => patchDeposit("receiverBankAccount", event.target.value)}
                    />
                  </Field>
                ) : null}
              </div>
              <p className="notice">
                A modul nem rögzít pénzmozgást. A kitöltött okiratot a felek papíron írják alá.
              </p>
            </section>
          ) : null}

          {step === 7 ? (
            <section className="wiz-card">
              <h3>Kelt és tanúk</h3>
              <div className="form-grid">
                <Field label="Kelt helye">
                  <input
                    className="input"
                    value={data.dated.place}
                    onChange={(event) => patchDated("place", event.target.value)}
                  />
                </Field>
                <Field label="Kelt dátuma">
                  <input
                    className="input"
                    type="date"
                    value={data.dated.date}
                    onChange={(event) => patchDated("date", event.target.value)}
                  />
                </Field>
              </div>
              {data.witnesses.map((witness, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a tanúk sorrendje rögzített
                <div key={index} className="stack">
                  <h4>Tanú {index + 1}</h4>
                  <div className="form-grid">
                    <Field label="Név">
                      <input
                        className="input"
                        value={witness.name}
                        onChange={(event) => patchWitness(index, "name", event.target.value)}
                      />
                    </Field>
                    <Field label="Személyi igazolvány szám">
                      <input
                        className="input"
                        value={witness.identityCardNumber}
                        onChange={(event) =>
                          patchWitness(index, "identityCardNumber", event.target.value)
                        }
                      />
                    </Field>
                    <Field label="Lakcím" wide>
                      <input
                        className="input"
                        value={witness.address}
                        onChange={(event) => patchWitness(index, "address", event.target.value)}
                      />
                    </Field>
                  </div>
                </div>
              ))}
            </section>
          ) : null}

          {step === LAST_STEP ? (
            <section className="wiz-preview">
              <div className="wiz-card">
                <h3>Dokumentum előnézet</h3>
                <p className="wiz-lead">
                  Pontosan ez a két A4-es oldal kerül a végleges PDF-be. Az aláírások a kinyomtatott
                  példányon történnek.
                </p>
              </div>
              <div className="doc-preview">
                {pages.map((page, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: az oldalak sorrendje rögzített
                  <figure key={index} className="doc-page">
                    <img src={page.dataUrl} alt={`Foglaló okirat ${index + 1}. oldal`} />
                    <figcaption>{index + 1}. oldal</figcaption>
                  </figure>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}
    </WizardShell>
  );
}
