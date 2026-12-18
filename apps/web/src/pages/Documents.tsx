import { Download, ExternalLink, FileCheck2, FileText, Pencil, Plus, Share2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useCrm } from "../api/crm";
import { documentPdfPath, useCommitmentDocuments, useStatements } from "../api/modules";
import type { CommitmentDocument, Statement } from "../api/types";
import { CommitmentEditor } from "../components/CommitmentEditor";
import { CommitmentShareButton, ShareDialog } from "../components/DocumentShare";
import { EmptyState } from "../components/PageState";
import { StatementEditor } from "../components/StatementEditor";
import { shortDate } from "../lib/format";
import { scopeLeads, useOwnerScope, withSelected } from "../lib/owner-scope";
import { handlePdfLinkClick } from "../lib/pdf-viewer";

type Tab = "statements" | "commitments";
type Editor =
  | { kind: "statement"; draft: Statement | null }
  | { kind: "commitment"; draft: CommitmentDocument | null }
  | null;

export function Documents() {
  const { data } = useCrm();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState<Tab>(
    params.get("tab") === "okiratok" ? "commitments" : "statements",
  );
  const [editor, setEditor] = useState<Editor>(null);
  const [share, setShare] = useState<Statement | null>(null);

  const { scope } = useOwnerScope(data?.viewer.id ?? "");
  const allLeads = data?.leads ?? [];
  const requested = Number(params.get("lead"));
  // Alapból a saját ügyfelekből lehet választani; a kérésben megadott ügyfél akkor is elérhető.
  const scopedLeads = data ? scopeLeads(allLeads, data.viewer, scope) : [];
  const selectedLeadId = allLeads.some((lead) => lead.id === requested)
    ? requested
    : (scopedLeads[0]?.id ?? 0);
  const leads = withSelected(scopedLeads, allLeads, selectedLeadId);
  const [target, setTarget] = useState<number | "standalone">(
    params.get("lead") === "onallo" ? "standalone" : selectedLeadId || "standalone",
  );

  useEffect(() => {
    if (params.get("uj") === "nyilatkozat") {
      setEditor({ kind: "statement", draft: null });
      const next = new URLSearchParams(params);
      next.delete("uj");
      setParams(next, { replace: true });
    }
  }, [params, setParams]);

  if (!data) return null;
  const { viewer } = data;
  const selectedLead = leads.find((lead) => lead.id === target);

  return (
    <>
      <div className="page-head">
        <div>
          <p className="eyebrow">Dokumentumok</p>
          <h1>Nyilatkozatok és okiratok</h1>
          <p>Megtekintési nyilatkozatok és foglaló okiratok készítése, tárolása és megosztása.</p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn"
            onClick={() => setEditor({ kind: "commitment", draft: null })}
          >
            <FileText size={16} /> Foglaló okirat
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setEditor({ kind: "statement", draft: null })}
          >
            <Plus size={16} /> Nyilatkozat
          </button>
        </div>
      </div>

      <div className="card filter-card">
        <div className="filters">
          <fieldset className="segmented">
            <legend className="sr-only">Dokumentumtípus</legend>
            <button
              type="button"
              aria-pressed={tab === "statements"}
              onClick={() => setTab("statements")}
            >
              Nyilatkozatok
            </button>
            <button
              type="button"
              aria-pressed={tab === "commitments"}
              onClick={() => setTab("commitments")}
            >
              Foglaló okiratok
            </button>
          </fieldset>
        </div>
        {tab === "statements" ? (
          <label className="inline-field">
            <span>Ügyfél</span>
            <select
              className="select"
              value={target}
              onChange={(event) =>
                setTarget(
                  event.target.value === "standalone" ? "standalone" : Number(event.target.value),
                )
              }
            >
              {leads.map((lead) => (
                <option key={lead.id} value={lead.id}>
                  {lead.name}
                  {lead.status === "closed" ? " (lezárt)" : ""}
                </option>
              ))}
              <option value="standalone">Önálló nyilatkozatok</option>
            </select>
          </label>
        ) : null}
      </div>

      {tab === "statements" ? (
        <Statements
          target={target}
          viewerName={viewer.name}
          onEdit={(draft) => setEditor({ kind: "statement", draft })}
          onShare={setShare}
          onNew={() => setEditor({ kind: "statement", draft: null })}
        />
      ) : (
        <Commitments onEdit={(draft) => setEditor({ kind: "commitment", draft })} />
      )}

      {tab === "statements" && selectedLead ? (
        <p className="muted row">
          <Link to={`/ugyfelek/${selectedLead.id}`}>{selectedLead.name} kartonja</Link>
          <span>·</span>
          Az új nyilatkozat az ügyfélhez kötve készül, és bekerül az idővonalára.
        </p>
      ) : null}

      {editor?.kind === "statement" ? (
        <StatementEditor
          leads={leads}
          matches={data.matches}
          draft={editor.draft}
          initialLeadId={target === "standalone" ? null : target}
          salespersonName={viewer.name}
          salespersonEmail={viewer.email}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            setTab("statements");
          }}
        />
      ) : null}

      {editor?.kind === "commitment" ? (
        <CommitmentEditor
          draft={editor.draft}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            setTab("commitments");
          }}
        />
      ) : null}

      {share ? <ShareDialog statement={share} onClose={() => setShare(null)} /> : null}
    </>
  );
}

function Statements({
  target,
  viewerName,
  onEdit,
  onShare,
  onNew,
}: {
  target: number | "standalone";
  viewerName: string;
  onEdit: (draft: Statement) => void;
  onShare: (statement: Statement) => void;
  onNew: () => void;
}) {
  const { data, isLoading, error } = useStatements(target);

  if (isLoading) return <p className="muted">Nyilatkozatok betöltése…</p>;
  if (error) {
    return (
      <p className="notice notice-warn">
        {error instanceof Error ? error.message : "A nyilatkozatok most nem tölthetők be."}
      </p>
    );
  }
  const statements = data?.statements ?? [];
  if (!statements.length) {
    return (
      <div className="card">
        <EmptyState
          icon={<FileCheck2 size={24} className="muted" />}
          title={
            target === "standalone"
              ? "Még nincs önálló nyilatkozat"
              : "Még nincs nyilatkozat ehhez az ügyfélhez"
          }
        >
          A nyilatkozat a megtekintés előtt készül; a projektek listája a párosított ingatlanokból
          tölthető fel.
        </EmptyState>
        <div className="row-wrap" style={{ padding: "0 24px 24px" }}>
          <button type="button" className="btn btn-primary" onClick={onNew}>
            <Plus size={16} /> Nyilatkozat készítése
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Azonosító</th>
              <th scope="col">Ügyfél</th>
              <th scope="col">Projektek</th>
              <th scope="col">Állapot</th>
              <th scope="col">Frissítve</th>
              <th scope="col" aria-label="Műveletek" />
            </tr>
          </thead>
          <tbody>
            {statements.map((statement) => (
              <tr key={statement.id}>
                <td>
                  <b>{statement.documentId || "Piszkozat"}</b>
                  {statement.standalone ? <span className="chip chip-neutral">Önálló</span> : null}
                </td>
                <td>
                  {statement.customerName}
                  <small className="cell-sub">{statement.salespersonName || viewerName}</small>
                </td>
                <td>{statement.projects.length} ingatlan</td>
                <td>
                  <span
                    className={statement.status === "final" ? "chip chip-ok" : "chip chip-warn"}
                  >
                    {statement.status === "final" ? "Végleges" : "Piszkozat"}
                  </span>
                </td>
                <td>{shortDate(statement.updatedAt)}</td>
                <td>
                  <div className="row-wrap table-actions">
                    {statement.status === "final" ? (
                      <>
                        <a
                          className="btn btn-sm"
                          href={documentPdfPath("statement", statement.id)}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(event) =>
                            handlePdfLinkClick(
                              event,
                              documentPdfPath("statement", statement.id),
                              "Megtekintési nyilatkozat",
                            )
                          }
                        >
                          <ExternalLink size={14} /> PDF
                        </a>
                        <a
                          className="btn btn-sm btn-ghost"
                          href={documentPdfPath("statement", statement.id, true)}
                          download
                        >
                          <Download size={14} aria-label="Letöltés" />
                        </a>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => onShare(statement)}
                        >
                          <Share2 size={14} /> Megosztás
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onEdit(statement)}
                      >
                        <Pencil size={14} /> Folytatás
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Commitments({ onEdit }: { onEdit: (draft: CommitmentDocument) => void }) {
  const { data, isLoading, error } = useCommitmentDocuments();

  if (isLoading) return <p className="muted">Foglaló okiratok betöltése…</p>;
  if (error) {
    return (
      <p className="notice notice-warn">
        {error instanceof Error ? error.message : "A foglaló okiratok most nem tölthetők be."}
      </p>
    );
  }
  const documents = data?.documents ?? [];
  if (!documents.length) {
    return (
      <div className="card">
        <EmptyState
          icon={<FileText size={24} className="muted" />}
          title="Még nincs foglaló okirat"
        >
          Az okirat két A4-es oldalon készül el; a felek, az ingatlan és a fizetési ütemek adatai
          menthetők piszkozatként.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Azonosító</th>
              <th scope="col">Átvevő</th>
              <th scope="col">Ingatlan</th>
              <th scope="col">Állapot</th>
              <th scope="col">Frissítve</th>
              <th scope="col" aria-label="Műveletek" />
            </tr>
          </thead>
          <tbody>
            {documents.map((document) => (
              <tr key={document.id}>
                <td>
                  <b>{document.documentId || "Piszkozat"}</b>
                  <small className="cell-sub">{document.createdByName}</small>
                </td>
                <td>{document.data.receiver.name || "–"}</td>
                <td className="truncate">
                  {[document.data.property.city, document.data.property.address]
                    .filter(Boolean)
                    .join(", ") || "–"}
                </td>
                <td>
                  <span className={document.status === "final" ? "chip chip-ok" : "chip chip-warn"}>
                    {document.status === "final" ? "Végleges" : "Piszkozat"}
                  </span>
                </td>
                <td>{shortDate(document.updatedAt)}</td>
                <td>
                  <div className="row-wrap table-actions">
                    {document.status === "final" ? (
                      <>
                        <a
                          className="btn btn-sm"
                          href={documentPdfPath("commitment", document.id)}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(event) =>
                            handlePdfLinkClick(
                              event,
                              documentPdfPath("commitment", document.id),
                              "Foglaló okirat",
                            )
                          }
                        >
                          <ExternalLink size={14} /> PDF
                        </a>
                        <a
                          className="btn btn-sm btn-ghost"
                          href={documentPdfPath("commitment", document.id, true)}
                          download
                        >
                          <Download size={14} aria-label="Letöltés" />
                        </a>
                        <CommitmentShareButton document={document} />
                      </>
                    ) : (
                      <button type="button" className="btn btn-sm" onClick={() => onEdit(document)}>
                        <Pencil size={14} /> Folytatás
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
