// Az adatbázis-sorok típusát a séma adja (csak típus-import, futásidőben nincs hatása).
// A séma-modult közvetlenül importáljuk, hogy a web build ne húzza be a D1 klienst.
import type * as tables from "@crm/db/schema";
import type { CustomerRole, ProjectColumn, ServiceProvider, StatementProvider } from "@crm/domain";

/** `customerRole`: a pillanatképben a crm_customer_roles alapján (szerepkör-sor nélkül vevő). */
export type Lead = typeof tables.crmLeads.$inferSelect & {
  customerRole?: CustomerRole;
  contactPermissions?: { namePhone: boolean; address: boolean; email: boolean };
};
export type PropertyMatch = typeof tables.crmPropertyMatches.$inferSelect;
export type LeadNote = typeof tables.crmLeadNotes.$inferSelect;
export type Assignment = typeof tables.crmAssignmentHistory.$inferSelect;
export type AppNotification = typeof tables.crmNotifications.$inferSelect & {
  /** Live details, returned only while the current recipient is a booking participant. */
  eventDetails?: { endAt: string; location: string; topic: string; participantNames: string[] };
};

export type Role = "admin" | "sales";

export interface Viewer {
  isBoss?: boolean;
  id: string;
  name: string;
  email: string;
  role: Role;
  canViewAll: boolean;
  canReassign: boolean;
  officialPhone: string;
  /** Saját feltöltött profilkép címe; üres, ha nincs (monogram). */
  avatarUrl: string;
}

export interface TeamMember {
  id: string;
  name: string;
  role: Role;
  avatarUrl: string;
}

/** A GET /api/crm pillanatkép: a néző által látható ügyfelek és kapcsolódó sorok. */
export interface CrmSnapshot {
  mode: "live";
  viewer: Viewer;
  team: TeamMember[];
  leads: Lead[];
  matches: PropertyMatch[];
  notes: LeadNote[];
  assignments: Assignment[];
  /** Csak a create_lead válaszában: a létrehozott ügyfél és az eladónál esetleg rögzített Fresh Meat ingatlan. */
  created?: { leadId: number; freshPropertyId: number | null; freshWarning: string };
}

export interface NotificationsResponse {
  summary: import("@crm/domain").NotificationSummary[];
  notifications: AppNotification[];
  userId: string;
  serverNow: string;
  snoozedUntil: string;
  popupEligible: boolean;
  attentionCount: number;
  pending: AppNotification[];
  hasMore: boolean;
  nextCursor: number | null;
  unreadCount: number;
  pushConfigured: boolean;
  pushEnabled: boolean;
  /** A fiók aktív push-feliratkozásainak végpontjai (az eszközönkénti állapothoz). */
  pushEndpoints: string[];
  morningDigest: boolean;
  eventNotifications: boolean;
  canManagePreferences: boolean;
  /** Irodaszinten be van-e kapcsolva a reggeli lista (Admin → Rendszer). */
  digestEnabled: boolean;
  publicKey: string;
}

/** Az /api/crm POST műveletei (a szerver `action` mezője szerint). */
export type CrmAction = { action: string; [key: string]: unknown };

/** Duplikátum-találat az ügyfél rögzítésekor (a szerver 409-es válasza). */
export type DuplicateHit =
  | {
      visible: true;
      kind: "strong" | "name";
      customerId: number;
      name: string;
      phone: string;
      email: string;
      ownerId: string;
      ownerName: string;
    }
  | { visible: false; kind: "strong" | "name"; ownerName: string };

/** Fantom (belső) ingatlan a szerver DTO-ja szerint. */
export interface PhantomProperty {
  id: number;
  internalCode: string;
  city: string;
  district: string;
  addressPartial: string;
  propertyType: string;
  transactionType: string;
  price: string;
  area: string;
  roomCount: string;
  shortDescription: string;
  lotArea: string;
  floor: string;
  lift: string;
  balconyTerrace: string;
  garageParking: string;
  condition: string;
  heating: string;
  otherParameters: string;
  ownerName: string;
  ownerPhone: string;
  ownerEmail: string;
  internalNote: string;
  status: string;
  imageUrl: string;
  imageFileName: string;
  uploadedById: string;
  uploadedByName: string;
  uploadedByInitials: string;
  managedById: string;
  managedByName: string;
  managedByInitials: string;
  updatedById: string;
  updatedByName: string;
  lastCheckedAt: string;
  createdAt: string;
  updatedAt: string;
  needsCheck: boolean;
  canEdit: boolean;
}

export interface PhantomListResponse {
  viewer: { id: string; name: string; role: string; initials: string };
  properties: PhantomProperty[];
}

export interface PhantomMatch {
  id: number;
  internalCode: string;
  title: string;
  city: string;
  district: string;
  addressPartial: string;
  propertyType: string;
  transactionType: string;
  price: string;
  area: string;
  roomCount: string;
  shortDescription: string;
  lotArea: string;
  floor: string;
  condition: string;
  imageUrl: string;
  managerName: string;
  managerInitials: string;
  reason: string;
}

/** Fresh Meat ingatlan (a szerver a mentett JSON-t lapítja ki). */
export interface FreshProperty {
  id?: number;
  ownerId?: string;
  ownerName?: string;
  status?: string;
  revision?: number;
  createdAt?: string;
  readOnly?: boolean;
  title?: string;
  propertyType?: string;
  propertySubtype?: string;
  transaction?: "sale" | "rent";
  price?: number | null;
  priceUnit?: "huf" | "million";
  city?: string;
  district?: string;
  address?: string;
  floor?: string;
  area?: number | null;
  plotArea?: number | null;
  rooms?: number | null;
  bedrooms?: number | null;
  condition?: string;
  note?: string;
  description?: string;
  listingUrl?: string;
  sellerName?: string;
  sellerPhone?: string;
  sellerEmail?: string;
  features?: Record<string, string>;
  thumbnail?: string | null;
  pairCount?: number;
  potentialCount?: number | null;
  potentialCheckedAt?: string;
  seller?: {
    id?: number;
    name: string;
    phone?: string;
    email?: string;
    ownerId?: string;
    ownerName?: string;
    canOpen?: boolean;
  } | null;
}

export interface FreshComparison {
  leadId: number;
  name: string;
  ownerId: string;
  ownerName: string;
  status: string;
  closedReason: string;
  closedReasonLabel: string;
  closedAt: string;
  matched: string[];
  different: string[];
  unknown: string[];
  checked: number;
  score: number;
  eligible: boolean;
  restricted: boolean;
  warnings: string[];
  assessment: string;
  canPair: boolean;
  canOpenLead: boolean;
  criteria: Record<string, unknown>;
}

export interface FreshSearchResponse {
  active: FreshComparison[];
  closed: FreshComparison[];
  evaluated: number;
  notice: string;
  provided: FreshProperty;
}

export interface FreshPairing {
  id: number;
  lead_id: number;
  actor_id: string;
  created_at: string;
  name: string;
  owner_id: string;
  owner_name: string;
  actor_name: string;
}

export interface FreshFeatures {
  enabled: boolean;
  viewer: { id: string; name: string };
  users: { id: string; name: string }[];
  photosEnabled: boolean;
  notificationMode: string;
}

/** Megtekintés-SMS rekord. */
export interface Viewing {
  id: number;
  title: string;
  contact: string;
  property: string;
  start_at: string;
  duration: number;
  status: string;
  assignee: string;
  location: string;
  created_at: string;
  lead_id: number;
  match_id: number | null;
  responsible_id: string;
  recipient_phone: string;
  revision: number;
  remind_at: string;
  customer_name: string;
  lead_status: string;
  salesperson_name: string;
  user_active: number;
  local_start: string;
  events: { sms_kind: string; event: string; created_at: string }[];
}

export interface ViewingList {
  lead: { id: number; name: string; phone: string; status: string };
  viewer: { id: string; name: string };
  matches: {
    id: number;
    title: string;
    reference: string;
    location: string;
    price: string;
    area: string;
    basics: string;
    url: string;
  }[];
  viewings: Viewing[];
}

export interface CalendarTemplate {
  id: string;
  name: string;
  suffix: string;
  durationMinutes: number;
  reminders: number[];
  builtin: boolean;
  uses: number;
  lastUsed: string;
}

export interface CalendarSettings {
  templates: CalendarTemplate[];
  preferences: { durationMinutes: number; reminders: number[] };
}

export interface NamedayEntry {
  id: number;
  name: string;
  phone: string;
  recipient: string;
  firstName: string;
  greetingName: string;
  officialName: string;
  monthDay: string;
  dates: string[];
  automatic: boolean;
  manualOverride: boolean;
  reviewRequired: boolean;
  reviewCandidates: string[];
  reviewReason: string;
  enabled: boolean;
  sentAt: string;
  text: string;
}

export interface NamedayResult {
  day: string;
  todayNames: string[];
  pending: number;
  entries: NamedayEntry[];
  reviewEntries: NamedayEntry[];
  customers?: NamedayEntry[];
}

/** Megtekintési nyilatkozat DTO. */
export interface StatementProject {
  name: string;
  address: string;
  identifier: string;
  url: string;
  reference: string;
  sourceMatchId: number | null;
  sourceCategory: string;
  previewObjectKey: string;
  previewCapturedAt: string;
}

export interface Statement {
  id: number;
  documentId: string;
  leadId: number | null;
  standalone: boolean;
  status: "draft" | "final" | string;
  draftStep: number;
  customerName: string;
  customerAddress: string;
  customerPhone: string;
  customerEmail: string;
  salespersonName: string;
  provider?: StatementProvider;
  projects: StatementProject[];
  fileName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CommitmentParty {
  name: string;
  birthName: string;
  birthPlaceDate: string;
  motherName: string;
  personalId: string;
  taxId: string;
  address: string;
}

export interface CommitmentPayment {
  id: string;
  title: string;
  amountNumeric: string;
  amountWords: string;
  dueDate: string;
  note: string;
}

export interface CommitmentData {
  receiver: CommitmentParty;
  transferor: CommitmentParty;
  property: {
    city: string;
    parcelNumber: string;
    area: string;
    designation: string;
    address: string;
    ownershipShare: string;
    owners: string;
    titleDeedNumber: string;
  };
  sale: { contractDeadline: string; purchasePriceNumeric: string; purchasePriceWords: string };
  paymentSchedule: CommitmentPayment[];
  deposit: {
    amountNumeric: string;
    amountWords: string;
    paymentMethod: "" | "cash" | "bank_transfer";
    receiverBankAccount: string;
  };
  dated: { place: string; date: string };
  witnesses: [
    { name: string; address: string; identityCardNumber: string },
    {
      name: string;
      address: string;
      identityCardNumber: string;
    },
  ];
}

export interface CommitmentDocument {
  id: number;
  /** Az ügyfél, akihez az okirat tartozik; `null`, ha önálló. */
  leadId: number | null;
  documentId: string;
  status: "draft" | "final" | string;
  draftStep: number;
  data: CommitmentData;
  fileName: string;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
  finalizedAt: string;
  createdByName: string;
}

/** Admin felhasználókezelés. */
export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  canViewAll: boolean;
  canReassign: boolean;
  officialPhone: string;
  senderEmail: string;
  serviceProvider?: ServiceProvider | null;
  avatarUrl: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminOverview {
  currentUserId: string;
  users: AdminUser[];
  invitationPath: string;
}

/** Audit riport sorok (a szerver oszlopneveivel). */
export interface AuditUser {
  id: string;
  name: string;
}

export interface AuditActivityRow {
  userId: string;
  name: string;
  period: string;
  firstActivity: number | null;
  lastActivity: number | null;
  activeSeconds: number;
  openSeconds: number;
  sessions: number;
  devices: number;
}

export interface AuditActivityReport {
  rows: AuditActivityRow[];
  users: AuditUser[];
  from: string;
  to: string;
  mode: "day" | "week" | "month";
  timezone: string;
}

export interface AuditLoginRow {
  id: number;
  user_id: string;
  user_name: string;
  session_id: string;
  device_id: string;
  started_day: string;
  started_at_ms: number;
  ended_at_ms: number | null;
  last_activity_ms: number;
}

export interface AuditLoginReport {
  rows: AuditLoginRow[];
  users: AuditUser[];
  from: string;
  to: string;
  nextCursor: string | null;
  timezone: string;
}

export interface AuditEventRow {
  id: number;
  actor_id: string;
  actor_name: string;
  action_type: string;
  label: string;
  entity_type: string;
  entity_id: string;
  summary: string;
  happened_day: string;
  happened_at_ms: number;
}

export interface AuditEventReport {
  rows: AuditEventRow[];
  users: AuditUser[];
  from: string;
  to: string;
  nextCursor: string | null;
  timezone: string;
}

/** Orient Park lakás (projekt-kínálat), foglalási állapottal. */
export interface OrientUnit {
  id: string;
  building: string;
  code: string;
  floor: string;
  status: "available" | "reserved" | "sold" | string;
  areaSqm: string;
  terraceSqm: string;
  totalSqm: string;
  price: string;
  reservedById: string;
  reservedByName: string;
  reservedByInitials: string;
  reservedAt: string;
  soldById: string;
  soldByName: string;
  soldAt: string;
  updatedAt: string;
}

export interface OrientResponse {
  viewer: { id: string; name: string; role: Role; initials: string };
  units: OrientUnit[];
}

/** Projekt-lakás: az Orient lakás mezői és a (nem kötelező) alaprajz. */
export interface ProjectUnit extends OrientUnit {
  /** Az alaprajz címe; üres, ha nincs feltöltve. */
  floorPlanUrl: string;
  floorPlanType: "" | "image/jpeg" | "image/png" | "image/webp" | "application/pdf";
}

/** Admin által létrehozható lakásprojekt (pl. Orient Park). */
export interface Project {
  columns?: ProjectColumn[] | null;
  id: string;
  name: string;
  /** Rövid leírás / árazási megjegyzés; a lista fölött és a PDF-ben jelenik meg. */
  description: string;
  active: boolean;
  sortOrder: number;
  updatedAt: string;
  counts: { total: number; available: number; reserved: number; sold: number };
}

export interface ProjectsResponse {
  viewer: OrientResponse["viewer"];
  projects: Project[];
}

export interface ProjectResponse {
  viewer: OrientResponse["viewer"];
  project: Project;
  units: ProjectUnit[];
}

/** Lakás szerkeszthető mezői (admin). */
export type UnitFields = Pick<
  OrientUnit,
  "building" | "code" | "floor" | "areaSqm" | "terraceSqm" | "totalSqm" | "price"
>;

/** Admin felületről szerkeszthető rendszerbeállítás (a megfelelő környezeti változó neve a kulcs). */
export type SettingKey =
  | "CRM_FEATURE_FLAGS"
  | "CRM_AUDIT_CONFIG"
  | "CRM_EMAIL_ALIASES"
  | "CRM_MORNING_DIGEST"
  | "CRM_PUSH_ENABLED"
  | "CRM_BOSS_ID";

export interface AdminSetting {
  key: SettingKey;
  label: string;
  value: string;
  source: "admin" | "default";
  defaultValue: string;
  updatedAt: string;
  updatedByName: string;
}

export interface AdminSettingsResponse {
  settings: AdminSetting[];
  features: string[];
}

export interface AdminEvent {
  id: number;
  actorId: string;
  actorName: string;
  action: string;
  targetType: "user" | "setting" | string;
  targetId: string;
  summary: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export interface AdminEventsResponse {
  events: AdminEvent[];
  nextBefore: number | null;
}
