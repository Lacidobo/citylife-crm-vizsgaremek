import type { ProjectColumn } from "@crm/domain";
// A modulok saját API-hívásai. Minden művelet a szerver válaszát adja vissza; a listákat
// a kapcsolódó lekérdezés kulcsán invalidáljuk, hogy a felület azonnal frissüljön.

import type { StatementProvider } from "@crm/domain";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PhantomOffer } from "../lib/offer-pdf";
import { openPdf } from "../lib/pdf-viewer";
import { api, apiBlob, apiForm } from "./client";
import type {
  AdminEventsResponse,
  AdminOverview,
  AdminSettingsResponse,
  AuditActivityReport,
  AuditEventReport,
  AuditLoginReport,
  CalendarSettings,
  CommitmentDocument,
  FreshFeatures,
  FreshPairing,
  FreshProperty,
  NamedayResult,
  PhantomListResponse,
  PhantomMatch,
  ProjectResponse,
  ProjectsResponse,
  SettingKey,
  Statement,
  UnitFields,
  Viewing,
  ViewingList,
} from "./types";

export interface FreshListResponseWithProperties {
  properties: FreshProperty[];
}

// --- Fantom ingatlanok ------------------------------------------------------------------------

export const phantomKey = ["phantom-properties"] as const;

export function usePhantoms() {
  return useQuery({
    queryKey: phantomKey,
    queryFn: () => api<PhantomListResponse>("/api/phantom-properties"),
  });
}

export function usePhantomMatches(leadId: number | null) {
  return useQuery({
    queryKey: ["phantom-matches", leadId],
    queryFn: () =>
      api<{ matches: PhantomMatch[] }>(`/api/phantom-properties?mode=matches&leadId=${leadId}`),
    enabled: !!leadId && leadId > 0,
  });
}

export function usePhantomSave() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (form: FormData) => apiForm<PhantomListResponse>("/api/phantom-properties", form),
    onSuccess: (data) => client.setQueryData(phantomKey, data),
  });
}

export function usePhantomAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { action: string; id: number }) =>
      api<PhantomListResponse>("/api/phantom-properties", { body }),
    onSuccess: (data) => client.setQueryData(phantomKey, data),
  });
}

// --- Fresh Meat -------------------------------------------------------------------------------

export function useFreshFeatures() {
  return useQuery({
    queryKey: ["fresh-features"],
    queryFn: () => api<FreshFeatures>("/api/fresh-meat?capabilities=1"),
    retry: false,
  });
}

export function useFreshList(params: Record<string, string> = {}) {
  const search = new URLSearchParams(
    Object.entries(params).filter(([, value]) => value !== ""),
  ).toString();
  return useQuery({
    queryKey: ["fresh-list", search],
    queryFn: () =>
      api<FreshListResponseWithProperties>(`/api/fresh-meat${search ? `?${search}` : ""}`),
    retry: false,
  });
}

export function useFreshProperty(id: number | null) {
  return useQuery({
    queryKey: ["fresh-property", id],
    queryFn: () => api<{ property: FreshProperty }>(`/api/fresh-meat?property=${id}`),
    enabled: !!id && id > 0,
    retry: false,
  });
}

export function useFreshPairings(id: number | null) {
  return useQuery({
    queryKey: ["fresh-pairings", id],
    queryFn: () => api<{ pairings: FreshPairing[] }>(`/api/fresh-meat?pairings=${id}`),
    enabled: !!id && id > 0,
    retry: false,
  });
}

/** A mentett Fresh Meat ingatlan párosítás utáni értesítései (előnézet vagy kézbesített). */
export interface FreshNotificationEvent {
  id: number;
  recipient_id: string;
  kind: string;
  state: string;
  created_at: string;
  payload: { title?: string; body?: string };
}

export function useFreshEvents(id: number | null) {
  return useQuery({
    queryKey: ["fresh-events", id],
    queryFn: () => api<{ events: FreshNotificationEvent[] }>(`/api/fresh-meat?events=${id}`),
    enabled: !!id && id > 0,
    retry: false,
  });
}

export function useFreshPost<T = unknown>() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api<T>("/api/fresh-meat", { body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["fresh-list"] });
      void client.invalidateQueries({ queryKey: ["fresh-property"] });
      void client.invalidateQueries({ queryKey: ["fresh-pairings"] });
      void client.invalidateQueries({ queryKey: ["fresh-photos"] });
      void client.invalidateQueries({ queryKey: ["crm"] });
    },
  });
}

// --- Megtekintések, naptár, névnapok -----------------------------------------------------------

export function useViewings(leadId: number | null) {
  return useQuery({
    queryKey: ["viewings", leadId],
    queryFn: () => api<ViewingList>(`/api/viewing-sms?leadId=${leadId}`),
    enabled: !!leadId && leadId > 0,
    retry: false,
  });
}

export function useViewingAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{
        viewing?: Viewing;
        sms?: { kind: string; phone: string; text: string };
        status?: string;
      }>("/api/viewing-sms", { body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["viewings"] });
      void client.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
}

export function useCalendarSettings() {
  return useQuery({
    queryKey: ["calendar-settings"],
    queryFn: () => api<CalendarSettings>("/api/calendar-templates"),
  });
}

export function useCalendarTemplateAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<CalendarSettings>("/api/calendar-templates", { body }),
    onSuccess: (data) => client.setQueryData(["calendar-settings"], data),
  });
}

export function useNamedays() {
  return useQuery({
    queryKey: ["namedays"],
    queryFn: () => api<NamedayResult>("/api/namedays"),
    retry: false,
  });
}

export function useNamedayAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api<NamedayResult>("/api/namedays", { body }),
    onSuccess: (data) => {
      client.setQueryData(["namedays"], data);
      void client.invalidateQueries({ queryKey: ["namedays", "settings"] });
    },
  });
}

/** A saját ügyfelek névnapbeállításai (bekapcsolás, keresztnév, kézi dátum). */
export function useNamedaySettings(enabled: boolean) {
  return useQuery({
    queryKey: ["namedays", "settings"],
    queryFn: () => api<NamedayResult>("/api/namedays?settings=1"),
    enabled,
    retry: false,
  });
}

/** A néző saját megtekintései egy időablakban (Naptár rácsnézet). */
export function useViewingRange(from: string, to: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["viewings", "range", from, to],
    queryFn: () =>
      api<{ viewings: Viewing[] }>(
        `/api/viewing-sms?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
      ),
    retry: false,
    placeholderData: (previous) => previous,
  });
}

/** A megtekintés inline ICS-címe: Apple-eszközön a „Hozzáadás a Naptárhoz” lapot nyitja. */
export const viewingIcsUrl = (leadId: number, viewingId: number) =>
  `/api/viewing-sms?leadId=${leadId}&format=ics&viewingId=${viewingId}&inline=1`;

/** Csak a CRM naptárába ment, külső naptár megnyitása nélkül. */
export async function saveCustomerCalendar(form: Record<string, string>): Promise<void> {
  await apiBlob("/api/customer-calendar", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...form, target: "crm" }).toString(),
  });
}

/** Ügyfél-naptár esemény hivatkozása a választott naptárhoz (Google: új esemény, Apple: inline ICS). */
export async function customerCalendarLink(
  form: Record<string, string>,
  target: "google" | "apple",
): Promise<string> {
  // A végpont űrlapos kérést vár (a régi ICS-letöltéssel azonos ellenőrzés), a válasz JSON.
  const { blob } = await apiBlob("/api/customer-calendar", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...form, target }).toString(),
  });
  return (JSON.parse(await blob.text()) as { url: string }).url;
}

// --- Dokumentumok -----------------------------------------------------------------------------

export function useStatements(leadId: number | null | "standalone") {
  const path =
    leadId === "standalone"
      ? "/api/viewing-statements?standalone=1"
      : `/api/viewing-statements?leadId=${leadId ?? 0}`;
  return useQuery({
    queryKey: ["statements", leadId],
    queryFn: () => api<{ statements: Statement[] }>(path),
    retry: false,
  });
}

export function useStatementSave() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ success: boolean; statement: Statement }>("/api/viewing-statements", {
        method: "PUT",
        body,
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["statements"] }),
  });
}

/** Foglaló okiratok; `leadId` megadásával csak az adott ügyfélhez kötöttek. */
export function useCommitmentDocuments(leadId?: number) {
  return useQuery({
    queryKey: ["commitment-documents", leadId ?? "all"],
    queryFn: () =>
      api<{ documents: CommitmentDocument[] }>(
        leadId ? `/api/commitment-documents?leadId=${leadId}` : "/api/commitment-documents",
      ),
    retry: false,
  });
}

// --- Admin és audit ---------------------------------------------------------------------------

export function useAdminUsers(enabled = true) {
  return useQuery({
    queryKey: ["admin-users"],
    queryFn: () => api<AdminOverview>("/api/admin/users"),
    enabled,
    retry: false,
  });
}

export function useAdminAction() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => api<AdminOverview>("/api/admin/users", { body }),
    onSuccess: (data) => {
      client.setQueryData(["admin-users"], data);
      void client.invalidateQueries({ queryKey: ["admin-events"] });
    },
  });
}

// --- Adminisztráció: rendszerbeállítások és napló --------------------------------------------------

export function useAdminSettings() {
  return useQuery({
    queryKey: ["admin-settings"],
    queryFn: () => api<AdminSettingsResponse>("/api/admin/settings"),
    retry: false,
  });
}

export function useAdminSettingSave() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { key: SettingKey; value?: unknown; reset?: boolean }) =>
      api<AdminSettingsResponse>("/api/admin/settings", { body }),
    onSuccess: (data) => {
      client.setQueryData(["admin-settings"], data);
      void client.invalidateQueries({ queryKey: ["admin-events"] });
      // A funkciókapcsolók a menüt és a modulokat is érintik.
      void client.invalidateQueries({ queryKey: ["business-search-enabled"] });
      void client.invalidateQueries({ queryKey: ["fresh-features"] });
    },
  });
}

export function useAdminEvents(type: string) {
  return useInfiniteQuery({
    queryKey: ["admin-events", type],
    initialPageParam: 0,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: "50" });
      if (type) params.set("type", type);
      if (pageParam) params.set("before", String(pageParam));
      return api<AdminEventsResponse>(`/api/admin/events?${params}`);
    },
    getNextPageParam: (last) => last.nextBefore ?? undefined,
  });
}

export async function downloadAdminEvents(type: string) {
  const params = new URLSearchParams({ format: "csv" });
  if (type) params.set("type", type);
  return apiBlob(`/api/admin/events?${params}`);
}

export type AuditKind = "activity" | "logins" | "events";

export interface AuditFilters {
  from: string;
  to: string;
  userId: string;
  mode: "day" | "week" | "month";
  cursor?: string;
}

const auditQuery = (kind: AuditKind, filters: AuditFilters) => {
  const params = new URLSearchParams({
    kind,
    from: filters.from,
    to: filters.to,
    userId: filters.userId,
    mode: filters.mode,
  });
  if (filters.cursor) params.set("cursor", filters.cursor);
  return params.toString();
};

export function useAuditCapabilities() {
  return useQuery({
    queryKey: ["audit-capabilities"],
    queryFn: () => api<{ menus: AuditKind[] }>("/api/crm-audit/capabilities"),
    retry: false,
  });
}

export function useAuditReport(kind: AuditKind, filters: AuditFilters, enabled = true) {
  return useQuery({
    queryKey: ["audit", kind, filters],
    queryFn: () =>
      api<AuditActivityReport | AuditLoginReport | AuditEventReport>(
        `/api/crm-audit/report?${auditQuery(kind, filters)}`,
      ),
    enabled,
    retry: false,
  });
}

export async function downloadAuditCsv(kind: AuditKind, filters: AuditFilters) {
  const { blob, fileName } = await apiBlob(`/api/crm-audit/export?${auditQuery(kind, filters)}`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileName.replace(/\.csv$/i, "")}-${kind}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2_000);
}

/** PDF megnyitása: iPhone-on és telepített alkalmazásban a beépített nézegetőben, egyébként új lapon. */
export function openDocument(path: string, title?: string) {
  openPdf(path, title);
}

// --- Megtekintési nyilatkozat és foglaló okirat -----------------------------------------------

export function useStatementProviders(leadId: number | null) {
  return useQuery({
    queryKey: ["statement-providers", leadId],
    queryFn: () =>
      api<{
        providers: {
          userId: string;
          name: string;
          profile: StatementProvider | null;
          issues: string[];
        }[];
        defaultUserId: string;
      }>(`/api/viewing-statements/providers${leadId ? `?leadId=${leadId}` : ""}`),
    retry: false,
  });
}

export interface StatementDraftBody {
  providerUserId?: string;
  draftId?: number;
  leadId?: number | null;
  standalone?: boolean;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  projects: Record<string, unknown>[];
  draftStep: number;
}

export function useStatementDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: StatementDraftBody) =>
      api<{ success: boolean; statement: Statement }>("/api/viewing-statements", {
        method: "PUT",
        body,
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["statements"] }),
  });
}

export function useStatementFinalize() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ success: boolean; statement: Statement }>("/api/viewing-statements", { body }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["statements"] });
      void client.invalidateQueries({ queryKey: ["crm"] });
    },
  });
}

export function useStatementShare() {
  return useMutation({
    mutationFn: (body: { id: number; recipientEmail: string; mode?: string }) =>
      api<{ success: boolean }>("/api/viewing-statements/share", { body }),
  });
}

export async function loadStatementPreview(path: string): Promise<string> {
  if (!path.startsWith("/api/viewing-statements/preview?"))
    throw new Error("Hibás előnézeti hivatkozás.");
  const { blob } = await apiBlob(path);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("A rögzített hirdetés-előnézet nem tölthető be."));
    reader.readAsDataURL(blob);
  });
}

export interface StatementPreview {
  url: string;
  dataUrl: string;
  capturedAt: string;
}

export async function captureStatementPreviews(urls: string[]): Promise<StatementPreview[]> {
  const result = await api<{ previews: StatementPreview[]; warning?: string }>(
    "/api/viewing-statements/previews",
    { body: { urls } },
  );
  // Ha a kredit-őr miatt egyik előnézet sem készült el, az okot (szünet, tartalék) mutatjuk.
  if (result.warning && !result.previews.some((preview) => preview.dataUrl))
    throw new Error(result.warning);
  return result.previews;
}

export function useCommitmentDraft() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ success: boolean; document: CommitmentDocument }>("/api/commitment-documents", {
        method: "PUT",
        body,
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["commitment-documents"] }),
  });
}

export function useCommitmentFinalize() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) =>
      api<{ success: boolean; document: CommitmentDocument }>("/api/commitment-documents", {
        body,
      }),
    onSuccess: () => void client.invalidateQueries({ queryKey: ["commitment-documents"] }),
  });
}

/** PDF megnyitása új lapon (a böngésző beépített olvasójában). */
export function documentPdfPath(kind: "statement" | "commitment", id: number, download = false) {
  const base =
    kind === "statement" ? "/api/viewing-statements/pdf" : "/api/commitment-documents/pdf";
  return `${base}?id=${id}${download ? "&download=1" : ""}`;
}

// --- Fresh Meat: fotók és ajánlat --------------------------------------------------------------

export interface FreshPhoto {
  id: string;
  bytes: number;
  content_type: string;
}

export function useFreshPhotos(id: number | null, enabled = true) {
  return useQuery({
    queryKey: ["fresh-photos", id],
    queryFn: () => api<{ photos: FreshPhoto[] }>(`/api/fresh-meat?photos=${id}`),
    enabled: enabled && !!id && id > 0,
    retry: false,
  });
}

export async function fetchFreshOffer(id: number) {
  return api<{ offer: PhantomOffer }>(`/api/fresh-meat?offer=${id}`);
}

export async function uploadFreshPhoto(propertyId: number, file: File) {
  const response = await fetch(`/api/fresh-meat/photos?property=${propertyId}`, {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": file.type },
    body: file,
  });
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(body?.error ?? "A fotó feltöltése nem sikerült.");
  }
  return response.json();
}

// --- Projektek (Orient Park és a többi lakásprojekt) ----------------------------------------------

export const projectsKey = ["projects"] as const;
export const projectKey = (id: string) => ["projects", id] as const;

export function useProjects() {
  return useQuery({
    queryKey: projectsKey,
    queryFn: () => api<ProjectsResponse>("/api/projects"),
  });
}

export function useProject(id: string) {
  return useQuery({
    queryKey: projectKey(id),
    queryFn: () => api<ProjectResponse>(`/api/projects/${encodeURIComponent(id)}`),
  });
}

/** A projekt minden módosítása a friss lakáslistát adja vissza; a projektlista (darabszámok) újratölt. */
function useProjectMutation<T>(
  id: string,
  request: (base: string, input: T) => Promise<ProjectResponse>,
) {
  const client = useQueryClient();
  const base = `/api/projects/${encodeURIComponent(id)}`;
  return useMutation({
    mutationFn: (input: T) => request(base, input),
    onSuccess: (data) => {
      client.setQueryData(projectKey(id), data);
      void client.invalidateQueries({ queryKey: projectsKey, exact: true });
    },
    onError: () => client.invalidateQueries({ queryKey: projectKey(id) }),
  });
}

export const useUnitStatus = (projectId: string) =>
  useProjectMutation<{ action: "reserve" | "release" | "sell"; unitId: string }>(
    projectId,
    (base, { action, unitId }) =>
      api(`${base}/units/${encodeURIComponent(unitId)}/status`, { body: { action } }),
  );

export const useSaveUnit = (projectId: string) =>
  useProjectMutation<{ unitId?: string; fields: UnitFields }>(
    projectId,
    (base, { unitId, fields }) =>
      unitId
        ? api(`${base}/units/${encodeURIComponent(unitId)}`, { method: "PATCH", body: fields })
        : api(`${base}/units`, { body: { unit: fields } }),
  );

export const useImportUnits = (projectId: string) =>
  useProjectMutation<UnitFields[]>(projectId, (base, units) =>
    api(`${base}/units`, { body: { units } }),
  );

export const useDeleteUnit = (projectId: string) =>
  useProjectMutation<string>(projectId, (base, unitId) =>
    api(`${base}/units/${encodeURIComponent(unitId)}`, { method: "DELETE" }),
  );

export const useDeleteUnits = (projectId: string) =>
  useProjectMutation<string[]>(projectId, (base, unitIds) =>
    api(`${base}/units/bulk-delete`, { body: { unitIds } }),
  );

export const useFloorPlan = (projectId: string) =>
  useProjectMutation<{ unitId: string; file: File | null }>(projectId, (base, { unitId, file }) =>
    api(`${base}/units/${encodeURIComponent(unitId)}/floor-plan`, {
      method: file ? "PUT" : "DELETE",
      blob: file ?? undefined,
    }),
  );

export const useUpdateProject = (projectId: string) =>
  useProjectMutation<{
    name?: string;
    description?: string;
    active?: boolean;
    columns?: ProjectColumn[] | null;
  }>(projectId, (base, body) => api(base, { method: "PATCH", body }));

export function useCreateProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { name: string; description: string; columns?: ProjectColumn[] | null }) =>
      api<ProjectResponse>("/api/projects", { body }),
    onSuccess: (data) => {
      client.setQueryData(projectKey(data.project.id), data);
      void client.invalidateQueries({ queryKey: projectsKey, exact: true });
    },
  });
}

export function useDeleteProject() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api<ProjectsResponse>(`/api/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),
    onSuccess: (data) => client.setQueryData(projectsKey, data),
  });
}

// --- Üzleti hirdetők keresése (funkciókapcsolós) -------------------------------------------------

export function useBusinessSearchEnabled() {
  return useQuery({
    queryKey: ["business-search-enabled"],
    queryFn: () => api<{ enabled: boolean }>("/api/business-advertiser-search"),
    staleTime: 10 * 60_000,
    retry: false,
  });
}
