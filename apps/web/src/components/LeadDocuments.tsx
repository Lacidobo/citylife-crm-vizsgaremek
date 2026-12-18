// Az ügyfélkarton Dokumentumok szakasza: az ügyfél nyilatkozatai és foglaló okiratai egy helyen,
// közvetlen indítással (a régi kartonról is nyílt a megtekintési nyilatkozat az ügyféllel előtöltve).
import { Download, ExternalLink, FileCheck2, FileText, Pencil, Plus, Share2 } from "lucide-react";
import { useMemo, useState } from "react";
import { documentPdfPath, useCommitmentDocuments, useStatements } from "../api/modules";
import type { CommitmentDocument, Lead, Statement } from "../api/types";
import { shortDate } from "../lib/format";
import { handlePdfLinkClick } from "../lib/pdf-viewer";
import { CommitmentShareButton, ShareDialog } from "./DocumentShare";
import { EmptyState } from "./PageState";

/** Az okirat ingatlana: a cím, vagy település + cím (ha a cím nem tartalmazza a települést). */
function documentProperty(document: CommitmentDocument | null): string {
  const { city, address } = document?.data.property ?? { city: "", address: "" };
  if (!address) return city;
  return city && !address.toLowerCase().includes(city.toLowerCase())
    ? `${city}, ${address}`
    : address;
}

type Row =
  | { kind: "statement"; id: number; updatedAt: string; statement: Statement }
  | { kind: "commitment"; id: number; updatedAt: string; document: CommitmentDocument };

export function LeadDocuments({
  lead,
  onNewStatement,
  onNewCommitment,
  onEditStatement,
  onEditCommitment,
}: {
  lead: Lead;
  onNewStatement: () => void;
  onNewCommitment: () => void;
  onEditStatement: (draft: Statement) => void;
  onEditCommitment: (draft: CommitmentDocument) => void;
}) {
  const statements = useStatements(lead.id);
  const commitments = useCommitmentDocuments(lead.id);
  const [sharing, setSharing] = useState<Statement | null>(null);
  const closed = lead.status === "closed";

  const rows = useMemo<Row[]>(
    () =>
      [
        ...(statements.data?.statements ?? []).map(
          (statement): Row => ({
            kind: "statement",
            id: statement.id,
            updatedAt: statement.updatedAt,
            statement,
          }),
        ),
        ...(commitments.data?.documents ?? []).map(
          (document): Row => ({
            kind: "commitment",
            id: document.id,
            updatedAt: document.updatedAt,
            document,
          }),
        ),
      ].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    [statements.data, commitments.data],
  );
  const loading = statements.isLoading || commitments.isLoading;

  return (
    <section className="card" aria-labelledby="dokumentumok">
      <div className="card-head">
        <div>
          <p className="eyebrow">Dokumentumok</p>
          <h2 id="dokumentumok">Nyilatkozatok és okiratok</h2>
          <p className="muted">Az ügyfél és a párosított ingatlanok adataival előtöltve.</p>
        </div>
        <div className="row-wrap">
          <button type="button" className="btn btn-sm" disabled={closed} onClick={onNewStatement}>
            <Plus size={14} /> Megtekintési nyilatkozat
          </button>
          <button type="button" className="btn btn-sm" disabled={closed} onClick={onNewCommitment}>
            <Plus size={14} /> Foglaló okirat
          </button>
        </div>
      </div>

      {loading ? <p className="muted card-pad">Dokumentumok betöltése…</p> : null}

      {!loading && !rows.length ? (
        <EmptyState icon={<FileText size={22} className="muted" />} title="Még nincs dokumentum">
          A nyilatkozat a megtekintés előtt, a foglaló okirat az ajánlat elfogadása után készül; az
          ügyfél adatai és a párosított ingatlan adatai magától beíródnak.
        </EmptyState>
      ) : null}

      {rows.length ? (
        <ul className="doc-list">
          {rows.map((row) => {
            const statement = row.kind === "statement" ? row.statement : null;
            const document = row.kind === "commitment" ? row.document : null;
            const final = (statement ?? document)?.status === "final";
            const title = statement ? "Megtekintési nyilatkozat" : "Foglaló okirat";
            const id = (statement ?? document)?.documentId || "Piszkozat";
            const pdf = documentPdfPath(statement ? "statement" : "commitment", row.id);
            const detail = statement
              ? `${statement.projects.length} ingatlan`
              : documentProperty(document) || "Ingatlan nélkül";
            return (
              <li key={`${row.kind}-${row.id}`} className="doc-row">
                <span className="doc-icon" aria-hidden="true">
                  {statement ? <FileCheck2 size={18} /> : <FileText size={18} />}
                </span>
                <div className="grow">
                  <b>{title}</b> <span className="muted">· {id}</span>
                  <small className="cell-sub">
                    {detail} · {shortDate(row.updatedAt)}
                  </small>
                </div>
                <span className={final ? "chip chip-ok" : "chip chip-warn"}>
                  {final ? "Végleges" : "Piszkozat"}
                </span>
                <div className="row-wrap">
                  {final ? (
                    <>
                      <a
                        className="btn btn-sm"
                        href={pdf}
                        target="_blank"
                        rel="noreferrer"
                        onClick={(event) => handlePdfLinkClick(event, pdf, title)}
                      >
                        <ExternalLink size={14} /> PDF
                      </a>
                      <a
                        className="btn btn-sm btn-ghost"
                        href={documentPdfPath(statement ? "statement" : "commitment", row.id, true)}
                        download
                        aria-label="PDF letöltése"
                      >
                        <Download size={14} />
                      </a>
                      {statement ? (
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setSharing(statement)}
                        >
                          <Share2 size={14} /> Küldés
                        </button>
                      ) : document ? (
                        <CommitmentShareButton document={document} />
                      ) : null}
                    </>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() =>
                        statement
                          ? onEditStatement(statement)
                          : document && onEditCommitment(document)
                      }
                    >
                      <Pencil size={14} /> Folytatás
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {sharing ? <ShareDialog statement={sharing} onClose={() => setSharing(null)} /> : null}
    </section>
  );
}
