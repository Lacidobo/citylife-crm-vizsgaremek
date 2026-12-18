// A4-es dokumentumoldalak rajzolása vászonra (150 dpi), JPEG data URL-lel. A szerver csak
// összecsomagolja a képeket PDF-be (packages/domain/src/pdf.ts), ezért a lap tördelése itt történik.
import type { StatementProvider } from "@crm/domain";
import type { CommitmentData } from "../api/types";
import { renderCommitmentSheets } from "./commitment-render";
import { renderStatementPages } from "./statement-render";

export interface DocLink {
  url: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DocPage {
  dataUrl: string;
  width: number;
  height: number;
  links: DocLink[];
}

export interface RenderProject {
  name: string;
  address: string;
  identifier: string;
  url: string;
  reference: string;
  sourceCategory: string;
  sourceMatchId: number | null;
  previewDataUrl: string;
  previewCapturedAt: string;
}

export interface StatementInput {
  documentId: string;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  salespersonName: string;
  salespersonEmail?: string;
  provider: StatementProvider;
  /** Ügyfélhez nem kötött (önálló / biankó) nyilatkozat. */
  standalone?: boolean;
  /** A nyilatkozat létrehozásának ideje (ISO); a „Kelt” sor ezt használja. */
  createdAt?: string;
  projects: RenderProject[];
  /** Az ügyfél aláírása PNG data URL-ként; az előnézetben hiányozhat. */
  signatureDataUrl?: string;
}

/** `CL-MEG-2026-123456` — a szerver ezt a formátumot ellenőrzi. */
export function statementDocumentId(): string {
  const bytes = new Uint32Array(1);
  crypto.getRandomValues(bytes);
  const value = ((bytes[0] as number) % 900000) + 100000;
  return `CL-MEG-${new Date().getFullYear()}-${value}`;
}

/** Megtekintési nyilatkozat: a régi rendszer rajzolója (lásd statement-render.ts). */
export async function renderStatement(input: StatementInput): Promise<DocPage[]> {
  return renderStatementPages({
    documentId: input.documentId,
    customerName: input.customerName,
    customerAddress: input.customerAddress,
    customerPhone: input.customerPhone,
    customerEmail: input.customerEmail,
    salespersonName: input.salespersonName,
    salespersonEmail: input.salespersonEmail,
    provider: input.provider,
    projects: input.projects,
    signatureDataUrl: input.signatureDataUrl,
    createdAt: input.createdAt ?? new Date().toISOString(),
    standalone: Boolean(input.standalone),
  });
}

/** Foglaló okirat: pontosan két oldal, a régi rendszer okiratszövegével (lásd commitment-render.ts). */
export async function renderCommitment(data: CommitmentData): Promise<DocPage[]> {
  return renderCommitmentSheets(data);
}
