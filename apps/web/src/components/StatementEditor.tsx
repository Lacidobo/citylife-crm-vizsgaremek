import { statementProviderIssues } from "@crm/domain";
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  FileCheck2,
  FileText,
  Plus,
  Save,
  Send,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  captureStatementPreviews,
  documentPdfPath,
  loadStatementPreview,
  useStatementDraft,
  useStatementFinalize,
  useStatementProviders,
} from "../api/modules";
import type { Lead, PropertyMatch, Statement } from "../api/types";
import { type DocPage, renderStatement, statementDocumentId } from "../lib/document-render";
import { openPdf } from "../lib/pdf-viewer";
import { useDirty } from "../lib/use-dirty";
import { ShareDialog } from "./DocumentShare";
import { SignaturePad } from "./SignaturePad";
import { useToast } from "./Toast";
import { WizardShell } from "./WizardShell";

interface EditableProject {
  key: string;
  name: string;
  address: string;
  identifier: string;
  url: string;
  reference: string;
  sourceCategory: "city_life" | "private" | "competitor" | "";
  sourceMatchId: number | null;
  previewDataUrl: string;
  previewCapturedAt: string;
}

const SOURCE_LABEL: Record<string, string> = {
  city_life: "City Life kínálat",
  private: "Magánhirdetés",
  competitor: "Versenyhirdetés",
  "": "Egyéb / ismeretlen",
};

const uid = () => crypto.randomUUID();

const emptyProject = (): EditableProject => ({
  key: uid(),
  name: "",
  address: "",
  identifier: "",
  url: "",
  reference: "",
  sourceCategory: "",
  sourceMatchId: null,
  previewDataUrl: "",
  previewCapturedAt: "",
});

const projectFromMatch = (match: PropertyMatch): EditableProject => ({
  key: uid(),
  name: match.title,
  address: match.location,
  identifier: match.reference,
  url: match.url,
  reference: "",
  sourceCategory:
    match.sourceCategory === "city_life" || match.sourceCategory === "private"
      ? match.sourceCategory
      : "",
  sourceMatchId: match.id,
  previewDataUrl: "",
  previewCapturedAt: "",
});

const projectFromStatement = (
  project: Statement["projects"][number],
  statementId: number,
  index: number,
): EditableProject => ({
  key: uid(),
  name: project.name,
  address: project.address,
  identifier: project.identifier,
  url: project.url,
  reference: project.reference,
  sourceCategory:
    project.sourceCategory === "city_life" ||
    project.sourceCategory === "private" ||
    project.sourceCategory === "competitor"
      ? project.sourceCategory
      : "",
  sourceMatchId: project.sourceMatchId,
  previewDataUrl: project.previewObjectKey
    ? `/api/viewing-statements/preview?id=${statementId}&index=${index}`
    : "",
  previewCapturedAt: project.previewCapturedAt,
});

/** Megtekintési nyilatkozat öt lépésben (a régi ablak szerint): ügyfél, projektek, előnézet, aláírás, kész. */
export function StatementEditor({
  leads,
  matches,
  draft,
  initialLeadId,
  initialMatchIds,
  onClose,
  onSaved,
}: {
  leads: Lead[];
  matches: PropertyMatch[];
  draft?: Statement | null;
  initialLeadId?: number | null;
  /** Az ügyfél párosításai közül ezek induljanak ismertetett projektként (a karton adja). */
  initialMatchIds?: number[];
  salespersonName: string;
  salespersonEmail?: string;
  onClose: () => void;
  onSaved: (statement: Statement) => void;
}) {
  const toast = useToast();
  const saveDraft = useStatementDraft();
  const finalize = useStatementFinalize();

  const startLeadId = draft?.leadId
    ? String(draft.leadId)
    : initialLeadId
      ? String(initialLeadId)
      : "";
  const startLead = leads.find((lead) => String(lead.id) === startLeadId);
  const [leadId, setLeadId] = useState(startLeadId);
  const [draftId, setDraftId] = useState<number | null>(draft?.id ?? null);
  const [customerName, setCustomerName] = useState(draft?.customerName ?? startLead?.name ?? "");
  const [customerAddress, setCustomerAddress] = useState(
    draft?.customerAddress ?? startLead?.address ?? "",
  );
  const [customerPhone, setCustomerPhone] = useState(
    draft?.customerPhone ?? startLead?.phone ?? "",
  );
  const [customerEmail, setCustomerEmail] = useState(
    draft?.customerEmail ?? startLead?.email ?? "",
  );
  const [projects, setProjects] = useState<EditableProject[]>(
    draft?.projects.length
      ? draft.projects.map((project, index) => projectFromStatement(project, draft.id, index))
      : matches
          .filter(
            (match) => match.leadId === startLead?.id && (initialMatchIds ?? []).includes(match.id),
          )
          .map(projectFromMatch),
  );
  const [step, setStep] = useState(draft ? Math.min(4, Math.max(1, draft.draftStep)) : 1);
  const STEPS = ["Ügyfél", "Projektek", "Előnézet", "Aláírás", "Kész"];
  const [documentId, setDocumentId] = useState(() => statementDocumentId());
  const [pages, setPages] = useState<DocPage[] | null>(null);
  const renderedProjects = useRef<EditableProject[]>([]);
  const [rendering, setRendering] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [signature, setSignature] = useState("");
  // A „Kelt” sor a nyilatkozat létrehozásának idejét mutatja, nem a megnyitás utáni újrarenderelését.
  const [createdAt] = useState(() => draft?.createdAt ?? new Date().toISOString());
  const [error, setError] = useState("");
  // A véglegesítés után a „Kész” lépés mutatja a dokumentumot és a további műveleteket.
  const [saved, setSaved] = useState<Statement | null>(null);
  const [sharing, setSharing] = useState(false);

  const lead = leads.find((item) => String(item.id) === leadId);
  const providers = useStatementProviders(leadId ? Number(leadId) : null);
  const [providerUserId, setProviderUserId] = useState(draft?.provider?.userId ?? "");
  const selectedProviderId = providerUserId || providers.data?.defaultUserId || "";
  const provider =
    providers.data?.providers?.find((item) => item.userId === selectedProviderId)?.profile ?? null;
  const providerIssues = statementProviderIssues(provider);
  useEffect(() => {
    setPages(null);
    setSignature("");
    if (provider) setStep((current) => (current >= 3 && current < 5 ? 2 : current));
  }, [provider]);
  const leadMatches = useMemo(
    () => (lead ? matches.filter((match) => match.leadId === lead.id) : []),
    [matches, lead],
  );
  const usedMatchIds = new Set(projects.map((project) => project.sourceMatchId).filter(Boolean));

  // Nem mentett módosítás: bármelyik mező vagy az aláírás eltér a legutóbb mentett állapottól.
  const draftState = useDirty({
    leadId,
    customerName,
    customerAddress,
    customerPhone,
    customerEmail,
    providerUserId: selectedProviderId,
    projects,
    signature,
  });
  const busy = saveDraft.isPending || finalize.isPending;

  function chooseLead(value: string) {
    setLeadId(value);
    const next = leads.find((item) => String(item.id) === value);
    if (!next) return;
    setCustomerName(next.name);
    setCustomerAddress(next.address);
    setProviderUserId("");
    setCustomerPhone(next.phone);
    setCustomerEmail(next.email);
    setProjects((prev) =>
      prev.length
        ? prev
        : matches
            .filter((match) => match.leadId === next.id)
            .slice(0, 20)
            .map(projectFromMatch),
    );
  }

  const patchProject = (key: string, patch: Partial<EditableProject>) =>
    setProjects((prev) =>
      prev.map((project) => (project.key === key ? { ...project, ...patch } : project)),
    );

  function draftBody(nextStep: number) {
    return {
      ...(draftId ? { draftId } : {}),
      providerUserId: selectedProviderId,
      leadId: leadId ? Number(leadId) : null,
      standalone: !leadId,
      customerName: customerName.trim(),
      customerAddress: customerAddress.trim(),
      customerPhone: customerPhone.trim(),
      customerEmail: customerEmail.trim(),
      projects: projects.map((project) => ({
        name: project.name.trim(),
        address: project.address.trim(),
        identifier: project.identifier.trim(),
        url: project.url.trim(),
        reference: project.reference.trim(),
        sourceCategory: project.sourceCategory,
        sourceMatchId: project.sourceMatchId,
        previewDataUrl: project.previewDataUrl,
        previewCapturedAt: project.previewCapturedAt,
      })),
      draftStep: nextStep,
    };
  }

  function persist(nextStep: number) {
    if (!customerName.trim()) {
      setError("Az ügyfél neve kötelező a piszkozathoz is.");
      return;
    }
    setError("");
    saveDraft.mutate(draftBody(nextStep), {
      onSuccess: (result) => {
        setDraftId(result.statement.id);
        setStep(nextStep);
        draftState.reset();
        toast("A piszkozat elmentve.");
      },
      onError: (cause) =>
        setError(cause instanceof Error ? cause.message : "A piszkozat mentése nem sikerült."),
    });
  }

  async function projectPreviews(
    source: EditableProject[],
    refresh = false,
  ): Promise<EditableProject[]> {
    const loaded = await Promise.all(
      source.map(async (project) => {
        if (!project.previewDataUrl.startsWith("/api/viewing-statements/preview?")) return project;
        const dataUrl = await loadStatementPreview(project.previewDataUrl);
        return { ...project, previewDataUrl: dataUrl };
      }),
    );
    const urls = [
      ...new Set(
        loaded
          .filter((project) => refresh || !project.previewDataUrl)
          .map((project) => project.url.trim())
          .filter((url) => /^https:\/\/([a-z0-9-]+\.)*ingatlan\.com\//i.test(url)),
      ),
    ];
    if (!urls.length) return loaded;
    const previews = await captureStatementPreviews(urls);
    return loaded.map((project) => {
      const preview = previews.find((item) => item.url === project.url.trim() && item.dataUrl);
      return preview
        ? { ...project, previewDataUrl: preview.dataUrl, previewCapturedAt: preview.capturedAt }
        : project;
    });
  }

  async function capture() {
    const urls = projects
      .map((project) => project.url.trim())
      .filter((url) => /^https:\/\/([a-z0-9-]+\.)*ingatlan\.com\//i.test(url));
    if (!urls.length) {
      toast("Csak ingatlan.com hirdetéshez készíthető előnézet.", "error");
      return;
    }
    setCapturing(true);
    try {
      const prepared = await projectPreviews(projects, true);
      const found = prepared.filter((project) => project.previewDataUrl).length;
      setProjects(prepared);
      toast(
        found
          ? `${found} hirdetés-előnézet elkészült.`
          : "Nem készült előnézet. Ellenőrizd a hirdetés linkjét.",
        found ? undefined : "error",
      );
    } catch (cause) {
      toast(cause instanceof Error ? cause.message : "Az előnézet nem készült el.", "error");
    } finally {
      setCapturing(false);
    }
  }

  async function renderPreview(signed = false): Promise<DocPage[] | null> {
    let named = projects.filter((project) => project.name.trim());
    if (!named.length) {
      setError("Legalább egy ismertetett projektet adj meg.");
      return null;
    }
    if (!provider || providers.isLoading) {
      setError("Válassz közreműködőt és add meg a szolgáltatói adatait az Adminisztrációban.");
      return null;
    }
    setRendering(true);
    setError("");
    try {
      try {
        const prepared = await projectPreviews(projects);
        setProjects(prepared);
        named = prepared.filter((project) => project.name.trim());
        if (
          named.some((project) => project.url.includes("ingatlan.com/") && !project.previewDataUrl)
        )
          toast(
            "Nem minden hirdetéshez készült előnézet. A projektek lépésén újrapróbálhatod.",
            "error",
          );
      } catch (cause) {
        if (projects.some((project) => project.previewDataUrl.startsWith("/api/"))) throw cause;
        toast(cause instanceof Error ? cause.message : "Hirdetés-előnézet nem készült.", "error");
      }
      renderedProjects.current = named;
      const rendered = await renderStatement({
        documentId,
        provider,
        customerName: customerName.trim(),
        customerAddress: customerAddress.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim(),
        salespersonName: provider.contactName,
        salespersonEmail: provider.email,
        standalone: !leadId,
        createdAt,
        signatureDataUrl: signed ? signature : undefined,
        projects: named.map((project) => ({
          name: project.name.trim(),
          address: project.address.trim(),
          identifier: project.identifier.trim(),
          url: project.url.trim(),
          reference: project.reference.trim(),
          sourceCategory: project.sourceCategory,
          sourceMatchId: project.sourceMatchId,
          previewDataUrl: project.previewDataUrl,
          previewCapturedAt: project.previewCapturedAt,
        })),
      });
      setPages(rendered);
      return rendered;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Az előnézet nem készült el.");
      return null;
    } finally {
      setRendering(false);
    }
  }

  async function finalizeDocument() {
    if (!customerName.trim()) {
      setError("Az ügyfél neve kötelező.");
      return;
    }
    if (providerIssues.length) {
      setError(`Hiányzó szolgáltatói adatok: ${providerIssues.join(", ")}.`);
      return;
    }
    if (!signature) {
      setError("Az ügyfél aláírása kötelező a véglegesítéshez.");
      return;
    }
    const rendered = await renderPreview(true);
    if (!rendered) return;
    const named = renderedProjects.current;
    finalize.mutate(
      {
        ...(draftId ? { draftId } : {}),
        leadId: leadId ? Number(leadId) : null,
        standalone: !leadId,
        documentId,
        providerUserId: selectedProviderId,
        provider,
        customerName: customerName.trim(),
        customerAddress: customerAddress.trim(),
        customerPhone: customerPhone.trim(),
        customerEmail: customerEmail.trim(),
        projects: named.map((project) => ({
          name: project.name.trim(),
          address: project.address.trim(),
          identifier: project.identifier.trim(),
          url: project.url.trim(),
          reference: project.reference.trim(),
          sourceCategory: project.sourceCategory,
          sourceMatchId: project.sourceMatchId,
          previewDataUrl: project.previewDataUrl,
          previewCapturedAt: project.previewCapturedAt,
        })),
        pages: rendered.map((page) => ({
          dataUrl: page.dataUrl,
          width: page.width,
          height: page.height,
          links: page.links,
        })),
      },
      {
        onSuccess: (result) => {
          toast("A nyilatkozat elkészült.");
          setSaved(result.statement);
          setStep(5);
        },
        onError: (cause) => {
          const message = cause instanceof Error ? cause.message : "A véglegesítés nem sikerült.";
          setError(message);
          if (/dokumentumazonosító ütközött/i.test(message)) setDocumentId(statementDocumentId());
        },
      },
    );
  }

  /** Tovább: mentés nélkül lép (a piszkozatot a „Piszkozat mentése” gomb menti, mint a régi ablakban). */
  function next() {
    setError("");
    if (step === 1 && !customerName.trim()) {
      setError("Az ügyfél neve kötelező.");
      return;
    }
    if (step === 3 && providerIssues.length) {
      setError(`Hiányzó szolgáltatói adatok: ${providerIssues.join(", ")}.`);
      return;
    }
    if (step === 2 && !projects.some((project) => project.name.trim())) {
      setError("Legalább egy ismertetett projektet adj meg.");
      return;
    }
    setStep((current) => Math.min(4, current + 1));
  }

  // A harmadik lépésre érve az előnézet az aktuális adatokból készül.
  // biome-ignore lint/correctness/useExhaustiveDependencies: csak a lépésváltás indítja az előnézetet
  useEffect(() => {
    if (step === 3) void renderPreview();
  }, [step]);

  const toggleMatch = (match: PropertyMatch, checked: boolean) =>
    setProjects((prev) =>
      checked
        ? prev.some((project) => project.sourceMatchId === match.id)
          ? prev
          : [
              ...prev.filter((project) => project.name.trim() || project.url),
              projectFromMatch(match),
            ]
        : prev.filter((project) => project.sourceMatchId !== match.id),
    );

  const pdfPath = saved ? documentPdfPath("statement", saved.id) : "";

  return (
    <WizardShell
      title="Megtekintési nyilatkozat"
      badge={draftId && step < 5 ? "PISZKOZAT" : undefined}
      steps={STEPS}
      step={step}
      dirty={step < 5 && draftState.dirty}
      onClose={step === 5 && saved ? () => onSaved(saved) : onClose}
      error={error || undefined}
      banner={
        draftId && step < 5 ? (
          <div className="wiz-banner">
            <strong>PISZKOZAT</strong>
            <span>A részleges adatok mentve vannak; később ugyanitt folytathatod.</span>
          </div>
        ) : null
      }
      footer={
        step === 5
          ? null
          : {
              left:
                step > 1 ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={busy}
                    onClick={() => setStep(step - 1)}
                  >
                    <ArrowLeft size={16} /> Vissza
                  </button>
                ) : null,
              center: (
                <button
                  type="button"
                  className="btn"
                  disabled={busy || rendering || Boolean(signature)}
                  title={
                    signature
                      ? "Az aláírás nem kerül piszkozatba; aláírás után véglegesítsd a dokumentumot."
                      : "A jelenlegi adatok mentése piszkozatként"
                  }
                  onClick={() => persist(step)}
                >
                  <Save size={16} />{" "}
                  {saveDraft.isPending
                    ? "Mentés…"
                    : draftId
                      ? "Piszkozat frissítése"
                      : "Piszkozat mentése"}
                </button>
              ),
              right:
                step < 4 ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || rendering}
                    onClick={next}
                  >
                    Tovább <ArrowRight size={16} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || rendering || !signature}
                    onClick={finalizeDocument}
                  >
                    <FileCheck2 size={16} />{" "}
                    {finalize.isPending ? "PDF készítése…" : "Véglegesítés és mentés"}
                  </button>
                ),
            }
      }
    >
      {step === 1 ? (
        <section className="wiz-card">
          <h3>Ügyfél adatai</h3>
          <p className="wiz-lead">
            {leadId
              ? "A CRM-ből átvett adatokat szükség esetén itt kiegészítheted. A módosítás csak erre a nyilatkozatra vonatkozik."
              : "Önálló / biankó nyilatkozat. Add meg kézzel az ügyfél adatait."}
          </p>
          <div className="stack">
            <label className="field">
              <span className="field-label">Közreműködő / szolgáltató</span>
              <select
                className="select"
                value={selectedProviderId}
                disabled={providers.isLoading}
                onChange={(event) => setProviderUserId(event.target.value)}
              >
                <option value="">Válassz közreműködőt</option>
                {(providers.data?.providers ?? []).map((item) => (
                  <option key={item.userId} value={item.userId}>
                    {item.name}
                    {item.profile
                      ? ` – ${item.profile.legalForm === "ev" ? "EV" : "Kft."}`
                      : " – hiányzó szolgáltatói profil"}
                  </option>
                ))}
              </select>
            </label>
            {provider ? (
              <p className="field-hint">
                {provider.legalName} · {provider.email} · {provider.phone}
              </p>
            ) : null}
            {providers.error ? (
              <p className="notice notice-danger">A szolgáltatói profilok nem tölthetők be.</p>
            ) : null}
            {providerIssues.length && !providers.isLoading ? (
              <p className="notice notice-warn">
                A véglegesítéshez még szükséges: {providerIssues.join(", ")}. Az admin a munkatárs
                szerkesztésénél adhatja meg.
              </p>
            ) : null}
          </div>
          <div className="form-grid">
            <label className="field full">
              <span className="field-label">Ügyfél</span>
              <select
                className="select"
                value={leadId}
                onChange={(event) => chooseLead(event.target.value)}
              >
                <option value="">Nem ügyfélhez kötött (önálló dokumentum)</option>
                {leads.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                    {item.status === "closed" ? " (lezárt)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span className="field-label">Név *</span>
              <input
                className="input"
                value={customerName}
                onChange={(event) => setCustomerName(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Lakcím</span>
              <input
                className="input"
                value={customerAddress}
                onChange={(event) => setCustomerAddress(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">Telefonszám</span>
              <input
                className="input"
                value={customerPhone}
                onChange={(event) => setCustomerPhone(event.target.value)}
              />
            </label>
            <label className="field">
              <span className="field-label">E-mail-cím</span>
              <input
                className="input"
                type="email"
                value={customerEmail}
                onChange={(event) => setCustomerEmail(event.target.value)}
              />
            </label>
          </div>
        </section>
      ) : null}

      {step === 2 ? (
        <section className="wiz-card">
          <h3>Ismertetett projektek / ingatlanok</h3>
          {leadMatches.length ? (
            <div className="wiz-matched">
              <header>
                <strong>Az ügyfél párosított ingatlanjai</strong>
                <span>Jelöld ki azt az egy vagy több ingatlant, amelyet bemutattatok.</span>
              </header>
              <div className="wiz-matched-list">
                {leadMatches.map((match) => {
                  const selected = usedMatchIds.has(match.id);
                  return (
                    <label
                      key={match.id}
                      className={selected ? "wiz-matched-item selected" : "wiz-matched-item"}
                    >
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={(event) => toggleMatch(match, event.target.checked)}
                      />
                      <span>
                        <strong>{match.title}</strong>
                        <small>
                          {[match.location, match.reference, match.price]
                            .filter(Boolean)
                            .join(" · ") || "Alapadatok nélkül párosítva"}
                        </small>
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          ) : null}
          <p className="wiz-lead">
            A kiválasztott ingatlanok adatai automatikusan bekerülnek. Emellett manuálisan is
            hozzáadhatsz további projektet vagy ingatlant. Nem szükséges, hogy az ingatlan már
            szerepeljen a CRM-ben.
          </p>

          <p className="field-hint">
            A hirdetések előnézetét a következő lépés automatikusan rögzíti. A rögzített kép a
            végleges PDF-ben megmarad.
          </p>
          <div className="wiz-projects">
            {projects.map((project, index) => (
              <div key={project.key} className="wiz-project">
                <span className="num">{index + 1}.</span>
                <div className="wiz-project-fields">
                  <label className="field">
                    <span className="field-label">Megnevezés *</span>
                    <input
                      className="input"
                      value={project.name}
                      onChange={(event) => patchProject(project.key, { name: event.target.value })}
                      placeholder="Például: Orient Park"
                    />
                  </label>
                  <label className="field">
                    <span className="field-label">Cím</span>
                    <input
                      className="input"
                      value={project.address}
                      onChange={(event) =>
                        patchProject(project.key, { address: event.target.value })
                      }
                      placeholder="Például: Debrecen, …"
                    />
                  </label>
                  <div className="form-grid">
                    <label className="field">
                      <span className="field-label">Azonosítószám</span>
                      <input
                        className="input"
                        value={project.identifier}
                        onChange={(event) =>
                          patchProject(project.key, { identifier: event.target.value })
                        }
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Forrás</span>
                      <select
                        className="select"
                        value={project.sourceCategory}
                        onChange={(event) =>
                          patchProject(project.key, {
                            sourceCategory: event.target.value as EditableProject["sourceCategory"],
                          })
                        }
                      >
                        {Object.entries(SOURCE_LABEL).map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <label className="field">
                    <span className="field-label">Ingatlan.com hirdetési URL</span>
                    <input
                      className="input"
                      type="url"
                      value={project.url}
                      onChange={(event) => patchProject(project.key, { url: event.target.value })}
                      placeholder="https://ingatlan.com/…"
                    />
                    {project.previewDataUrl ? (
                      <span className="field-hint">Rögzített hirdetés-előnézet kész.</span>
                    ) : null}
                  </label>
                </div>
                <button
                  type="button"
                  aria-label={`${index + 1}. projekt törlése`}
                  onClick={() =>
                    setProjects((prev) => prev.filter((item) => item.key !== project.key))
                  }
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
          </div>

          <div className="row-wrap">
            <button
              type="button"
              className="btn"
              onClick={() => setProjects((prev) => [...prev, emptyProject()])}
            >
              <Plus size={16} /> Projekt / ingatlan hozzáadása
            </button>
            <button
              type="button"
              className="btn"
              disabled={capturing || !projects.some((project) => project.url)}
              onClick={capture}
            >
              <Camera size={16} /> {capturing ? "Előnézetek…" : "Hirdetés-előnézetek"}
            </button>
          </div>
          <p className="field-hint">
            Az előnézet csak ingatlan.com hirdetéshez készül, és a PDF-be is bekerül.
          </p>
        </section>
      ) : null}

      {step === 3 ? (
        <section className="wiz-preview">
          <div className="wiz-card">
            <h3>Dokumentum előnézete</h3>
            <p className="wiz-lead">
              Azonosító: <b>{documentId}</b> · {projects.filter((p) => p.name.trim()).length}{" "}
              ismertetett projekt. A következő lépésben az ügyfél aláírja.
            </p>
          </div>
          {rendering && !pages ? <p className="muted">Az előnézet készül…</p> : null}
          {pages ? (
            <div className="doc-preview">
              {pages.map((page, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: az oldalak sorrendje rögzített
                <figure key={index} className="doc-page">
                  <img src={page.dataUrl} alt={`A nyilatkozat ${index + 1}. oldala`} />
                  <figcaption>{index + 1}. oldal</figcaption>
                </figure>
              ))}
            </div>
          ) : null}
        </section>
      ) : null}

      {step === 4 ? (
        <section className="wiz-card wiz-signature">
          <h3>Ügyfél aláírása</h3>
          <p className="wiz-lead">
            {customerName.trim()} · {documentId}. Az ügyfél a telefon kijelzőjén ujjal, számítógépen
            egérrel írhat alá.
          </p>
          <SignaturePad
            value={signature}
            onChange={(value) => {
              setSignature(value);
              setError("");
            }}
          />
          <div className="wiz-notice">
            A „Véglegesítés és mentés” gomb elkészíti az aláírt PDF-et, és automatikusan elmenti a
            City Life rendszerében. Az ügyfélnek nem küldünk semmit automatikusan.
          </div>
        </section>
      ) : null}

      {step === 5 && saved ? (
        <section className="wiz-success">
          <CheckCircle2 size={44} />
          <h3>A megtekintési nyilatkozat elkészült és elmentésre került.</h3>
          <p className="doc-id">{saved.documentId}</p>
          <div className="wiz-success-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => openPdf(pdfPath, "Megtekintési nyilatkozat")}
            >
              <FileText size={18} /> PDF megnyitása
            </button>
            <button type="button" className="btn" onClick={() => setSharing(true)}>
              <Send size={18} /> Küldés ügyfélnek
            </button>
            <button type="button" className="btn" onClick={() => onSaved(saved)}>
              <ArrowLeft size={18} /> Vissza a CRM-be
            </button>
          </div>
          {sharing ? <ShareDialog statement={saved} onClose={() => setSharing(false)} /> : null}
        </section>
      ) : null}
    </WizardShell>
  );
}
