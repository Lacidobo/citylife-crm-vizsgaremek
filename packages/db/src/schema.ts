// GENERÁLT (scripts/gen-schema.mjs), utána kézzel tartott. A FK-k és CHECK-ek a migrations/0000_baseline.sql-ben vannak.
import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

export const crmPartners = sqliteTable(
  "crm_partners",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    company: text("company").notNull().default(""),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    city: text("city").notNull().default(""),
    area: text("area").notNull().default(""),
    categoriesJson: text("categories_json").notNull().default("[]"),
    tagsJson: text("tags_json").notNull().default("[]"),
    searchText: text("search_text").notNull().default(""),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    shared: integer("shared", { mode: "boolean" }).notNull().default(false),
    revision: integer("revision").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("crm_partners_owner").on(t.createdById, t.id),
    index("crm_partners_shared").on(t.shared, t.id),
  ],
);
export const crmPartnerCategories = sqliteTable("crm_partner_categories", {
  name: text("name").primaryKey(),
});
export const crmPartnerPrivate = sqliteTable(
  "crm_partner_private",
  {
    partnerId: integer("partner_id").notNull(),
    userId: text("user_id").notNull(),
    notes: text("notes").notNull().default(""),
    revision: integer("revision").notNull().default(1),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.partnerId, t.userId] })],
);
export const crmPartnerNotes = sqliteTable(
  "crm_partner_notes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    partnerId: integer("partner_id").notNull(),
    userId: text("user_id").notNull(),
    actorName: text("actor_name").notNull(),
    body: text("body").notNull(),
    createdAt: text("created_at").notNull(),
    editedAt: text("edited_at").notNull().default(""),
    revision: integer("revision").notNull().default(1),
  },
  (t) => [index("crm_partner_notes_personal").on(t.userId, t.partnerId, t.id)],
);

export const crmOfficeBookings = sqliteTable(
  "crm_office_bookings",
  {
    id: text("id").primaryKey(),
    organizerId: text("organizer_id").notNull(),
    room: text("room").notNull(),
    kind: text("kind").notNull(),
    localStart: text("local_start").notNull(),
    localEnd: text("local_end").notNull(),
    startAt: text("start_at").notNull(),
    endAt: text("end_at").notNull(),
    topic: text("topic").notNull(),
    subject: text("subject").notNull().default(""),
    customerName: text("customer_name").notNull().default(""),
    customerPhone: text("customer_phone").notNull().default(""),
    customerEmail: text("customer_email").notNull().default(""),
    kitchen: integer("kitchen", { mode: "boolean" }).notNull().default(false),
    kitchenProject: text("kitchen_project").notNull().default(""),
    kitchenApartment: text("kitchen_apartment").notNull().default(""),
    participantsJson: text("participants_json").notNull(),
    responsesJson: text("responses_json").notNull(),
    proposalsJson: text("proposals_json").notNull().default("[]"),
    state: text("state").notNull(),
    revision: integer("revision").notNull().default(1),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [
    index("idx_office_room_time").on(t.room, t.startAt, t.endAt),
    index("idx_office_organizer_time").on(t.organizerId, t.startAt),
  ],
);

export const crmActivities = sqliteTable(
  "crm_activities",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind").notNull().default("note"),
    summary: text("summary").notNull(),
    actor: text("actor").notNull().default("Szilágyi László"),
    time: text("time").notNull().default("Most"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_crm_activities_created_at").on(t.createdAt)],
);

export const crmAdminEvents = sqliteTable(
  "crm_admin_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    action: text("action").notNull(),
    targetType: text("target_type").notNull(),
    targetId: text("target_id").notNull(),
    summary: text("summary").notNull(),
    details: text("details").notNull().default("{}"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    index("idx_crm_admin_events_created_at").on(t.createdAt),
    index("idx_crm_admin_events_target").on(t.targetType, t.targetId),
  ],
);

export const crmAppSettings = sqliteTable("crm_app_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedById: text("updated_by_id").notNull(),
  updatedByName: text("updated_by_name").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const crmAppointments = sqliteTable(
  "crm_appointments",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id").notNull().default(""),
    partnerId: integer("partner_id"),
    customerLeadId: integer("customer_lead_id"),
    calendarEventKey: text("calendar_event_key").notNull().default(""),
    calendarRemindersJson: text("calendar_reminders_json").notNull().default("[]"),
    revision: integer("revision").notNull().default(1),
    updatedAt: text("updated_at").notNull().default(""),
    eventType: text("event_type").notNull().default("meeting"),
    title: text("title").notNull(),
    contact: text("contact").notNull().default(""),
    property: text("property").notNull().default(""),
    startAt: text("start_at").notNull(),
    duration: integer("duration").notNull().default(30),
    status: text("status").notNull().default("pending"),
    assignee: text("assignee").notNull().default("Szilágyi László"),
    location: text("location").notNull().default("City Life iroda"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("crm_appointments_personal").on(t.ownerId, t.partnerId, t.startAt),
    index("idx_crm_appointments_start_at").on(t.startAt),
    index("idx_crm_appointments_status").on(t.status),
  ],
);

export const crmAssignmentHistory = sqliteTable(
  "crm_assignment_history",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    leadId: integer("lead_id").notNull(),
    fromOwnerId: text("from_owner_id").notNull().default(""),
    fromOwnerName: text("from_owner_name").notNull().default(""),
    toOwnerId: text("to_owner_id").notNull(),
    toOwnerName: text("to_owner_name").notNull(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    reason: text("reason").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_crm_assignment_history_created_at").on(t.createdAt),
    index("idx_crm_assignment_history_lead_id").on(t.leadId),
  ],
);

export const crmAuditEvents = sqliteTable(
  "crm_audit_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    eventKey: text("event_key").notNull(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    actionType: text("action_type").notNull(),
    recordType: text("record_type").notNull(),
    recordId: text("record_id").notNull(),
    revision: integer("revision"),
    happenedAtMs: integer("happened_at_ms").notNull(),
    happenedDay: text("happened_day").notNull(),
  },
  (t) => [
    index("crm_audit_events_day_actor").on(t.happenedDay, t.actorId, t.happenedAtMs),
    index("crm_audit_events_record").on(t.recordType, t.recordId),
  ],
);

export const crmAuditLogins = sqliteTable(
  "crm_audit_logins",
  {
    sessionId: text("session_id").primaryKey(),
    userId: text("user_id").notNull(),
    userName: text("user_name").notNull(),
    loginEmail: text("login_email"),
    deviceType: text("device_type").notNull(),
    startedAtMs: integer("started_at_ms").notNull(),
    startedDay: text("started_day").notNull(),
    explicitLogoutMs: integer("explicit_logout_ms"),
  },
  (t) => [index("crm_audit_logins_day_user").on(t.startedDay, t.userId, t.startedAtMs)],
);

export const crmBusinessAdvertiserSearchRuns = sqliteTable(
  "crm_business_advertiser_search_runs",
  {
    id: text("id").primaryKey(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    criteriaJson: text("criteria_json").notNull(),
    status: text("status").notNull().default("running"),
    sourceUrl: text("source_url").notNull().default(""),
    pagesProcessed: integer("pages_processed").notNull().default(0),
    cardsReviewed: integer("cards_reviewed").notNull().default(0),
    businessKept: integer("business_kept").notNull().default(0),
    privateExcluded: integer("private_excluded").notNull().default(0),
    ownListingsExcluded: integer("own_listings_excluded").notNull().default(0),
    uncertainDetailsChecked: integer("uncertain_details_checked").notNull().default(0),
    cached: integer("cached", { mode: "boolean" }).notNull().default(false),
    error: text("error").notNull().default(""),
    startedAt: text("started_at").notNull(),
    completedAt: text("completed_at").notNull().default(""),
  },
  (t) => [
    index("idx_business_search_actor_started").on(t.actorId, t.startedAt),
    index("idx_business_search_started").on(t.startedAt),
  ],
);

export const crmCalendarSettings = sqliteTable("crm_calendar_settings", {
  userId: text("user_id").primaryKey(),
  templates: text("templates").notNull().default("[]"),
  preferences: text("preferences").notNull().default("{}"),
  usage: text("usage").notNull().default("{}"),
  revision: integer("revision").notNull().default(1),
  updatedAt: text("updated_at").notNull(),
});

export const crmCityLifeSearches = sqliteTable("crm_city_life_searches", {
  leadId: integer("lead_id").primaryKey(),
  criteriaKey: text("criteria_key").notNull(),
  runId: text("run_id").notNull(),
  status: text("status").notNull(),
  jobId: text("job_id").notNull().default(""),
  firstPage: text("first_page").notNull().default(""),
  urls: text("urls").notNull().default("[]"),
  result: text("result").notNull().default(""),
  error: text("error").notNull().default(""),
  startedAt: text("started_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const crmCommitmentDocumentEvents = sqliteTable(
  "crm_commitment_document_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    documentId: integer("document_id").notNull(),
    kind: text("kind").notNull(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_crm_commitment_document_events_document").on(t.documentId, t.createdAt)],
);

export const crmCommitmentDocuments = sqliteTable(
  "crm_commitment_documents",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    documentId: text("document_id").notNull(),
    leadId: integer("lead_id"),
    status: text("status").notNull().default("draft"),
    draftStep: integer("draft_step").notNull().default(1),
    dataJson: text("data_json").notNull().default("{}"),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    objectKey: text("object_key").notNull().default(""),
    fileName: text("file_name").notNull().default(""),
    sizeBytes: integer("size_bytes").notNull().default(0),
    finalizedAt: text("finalized_at").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_crm_commitment_documents_creator_status").on(t.createdById, t.status, t.updatedAt),
    uniqueIndex("idx_crm_commitment_documents_document_id").on(t.documentId),
    index("idx_crm_commitment_documents_lead_id").on(t.leadId),
  ],
);

export const crmContacts = sqliteTable(
  "crm_contacts",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    name: text("name").notNull(),
    kind: text("kind").notNull().default("buyer"),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    source: text("source").notNull().default("direct"),
    stage: text("stage").notNull().default("new"),
    property: text("property").notNull().default(""),
    budget: text("budget").notNull().default(""),
    assignee: text("assignee").notNull().default("Szilágyi László"),
    lastContact: text("last_contact").notNull().default(""),
    nextAction: text("next_action").notNull().default("Kapcsolatfelvétel"),
    nextActionAt: text("next_action_at").notNull().default(""),
    notes: text("notes").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_crm_contacts_assignee").on(t.assignee),
    index("idx_crm_contacts_next_action_at").on(t.nextActionAt),
    index("idx_crm_contacts_stage").on(t.stage),
  ],
);

export const crmCustomerCreationKeys = sqliteTable("crm_customer_creation_keys", {
  requestKey: text("request_key").primaryKey(),
  leadId: integer("lead_id").notNull(),
});

export const crmCustomerIdentityClaims = sqliteTable("crm_customer_identity_claims", {
  identity: text("identity").primaryKey(),
  leadId: integer("lead_id").notNull(),
});

export const crmCustomerRoles = sqliteTable("crm_customer_roles", {
  leadId: integer("lead_id").primaryKey(),
  seller: integer("seller").notNull().default(0),
  buyer: integer("buyer").notNull().default(0),
  buyingReady: integer("buying_ready").notNull().default(0),
  updatedAt: text("updated_at").notNull(),
});

export const crmEmailOffers = sqliteTable(
  "crm_email_offers",
  {
    actorId: text("actor_id").notNull(),
    requestId: text("request_id").notNull(),
    leadId: integer("lead_id").notNull(),
    sender: text("sender").notNull(),
    recipient: text("recipient").notNull(),
    matchIds: text("match_ids").notNull(),
    fingerprint: text("fingerprint").notNull(),
    status: text("status").notNull(),
    gmailMessageId: text("gmail_message_id").notNull().default(""),
    createdAt: text("created_at").notNull(),
    sentAt: text("sent_at").notNull().default(""),
  },
  (t) => [
    primaryKey({ columns: [t.actorId, t.requestId] }),
    index("idx_crm_email_offers_actor_created").on(t.actorId, t.createdAt),
    index("idx_crm_email_offers_lead").on(t.leadId, t.createdAt),
  ],
);

export const crmFreshNotificationEvents = sqliteTable("crm_fresh_notification_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  propertyId: integer("property_id").notNull(),
  recipientId: text("recipient_id").notNull(),
  dedupeKey: text("dedupe_key").notNull(),
  kind: text("kind").notNull(),
  payloadJson: text("payload_json").notNull(),
  state: text("state").notNull().default("preview"),
  createdAt: text("created_at").notNull(),
});

export const crmFreshPairings = sqliteTable("crm_fresh_pairings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  propertyId: integer("property_id").notNull(),
  leadId: integer("lead_id").notNull(),
  actorId: text("actor_id").notNull(),
  matchId: integer("match_id"),
  createdAt: text("created_at").notNull(),
});

export const crmFreshPhotos = sqliteTable("crm_fresh_photos", {
  id: text("id").primaryKey(),
  propertyId: integer("property_id").notNull(),
  objectKey: text("object_key").notNull(),
  contentType: text("content_type").notNull(),
  bytes: integer("bytes").notNull(),
  createdById: text("created_by_id").notNull(),
  createdAt: text("created_at").notNull(),
});

export const crmFreshProperties = sqliteTable(
  "crm_fresh_properties",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    title: text("title").notNull(),
    ownerId: text("owner_id").notNull(),
    createdById: text("created_by_id").notNull(),
    dataJson: text("data_json").notNull(),
    revision: integer("revision").notNull().default(1),
    requestKey: text("request_key").notNull(),
    status: text("status").notNull().default("draft"),
    createdAt: text("created_at").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("crm_fresh_owner").on(t.ownerId, t.status)],
);

export const crmFreshSellers = sqliteTable(
  "crm_fresh_sellers",
  {
    propertyId: integer("property_id").primaryKey(),
    leadId: integer("lead_id").notNull(),
    linkedById: text("linked_by_id").notNull(),
    linkedAt: text("linked_at").notNull(),
  },
  (t) => [index("crm_fresh_seller_lead").on(t.leadId, t.propertyId)],
);

export const crmFreshWriteGuards = sqliteTable("crm_fresh_write_guards", {
  token: text("token").primaryKey(),
  valid: integer("valid").notNull(),
});

export const crmLeadNotes = sqliteTable(
  "crm_lead_notes",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    leadId: integer("lead_id").notNull(),
    matchId: integer("match_id"),
    kind: text("kind").notNull().default("note"),
    body: text("body").notNull(),
    origin: text("origin").notNull().default("system"),
    editedAt: text("edited_at").notNull().default(""),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_crm_lead_notes_created_at").on(t.createdAt),
    index("idx_crm_lead_notes_lead_id").on(t.leadId),
  ],
);

export const crmLeads = sqliteTable(
  "crm_leads",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    sharedCustomerId: integer("shared_customer_id"),
    name: text("name").notNull(),
    phone: text("phone").notNull().default(""),
    email: text("email").notNull().default(""),
    addressMode: text("address_mode", { enum: ["formal", "informal"] })
      .notNull()
      .default("formal"),
    knownDetails: text("known_details").notNull().default(""),
    inquiryReason: text("inquiry_reason").notNull().default(""),
    propertyType: text("property_type").notNull().default(""),
    location: text("location").notNull().default(""),
    budget: text("budget").notNull().default(""),
    source: text("source").notNull().default("Telefonos érdeklődés"),
    status: text("status").notNull().default("open"),
    ownerId: text("owner_id").notNull(),
    ownerName: text("owner_name").notNull(),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    nextFollowUpAt: text("next_follow_up_at").notNull().default(""),
    nextFollowUpNote: text("next_follow_up_note").notNull().default(""),
    closedReason: text("closed_reason").notNull().default(""),
    closedAt: text("closed_at").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    city: text("city").notNull().default(""),
    district: text("district").notNull().default(""),
    minBudget: text("min_budget").notNull().default(""),
    maxBudget: text("max_budget").notNull().default(""),
    minArea: text("min_area").notNull().default(""),
    roomCount: text("room_count").notNull().default(""),
    requiredConditions: text("required_conditions").notNull().default(""),
    preferredConditions: text("preferred_conditions").notNull().default(""),
    livingRoomRequired: integer("living_room_required", { mode: "boolean" })
      .notNull()
      .default(false),
    bedroomCount: text("bedroom_count").notNull().default(""),
    floorPreference: text("floor_preference").notNull().default(""),
    elevatorRequired: integer("elevator_required", { mode: "boolean" }).notNull().default(false),
    balconyRequired: integer("balcony_required", { mode: "boolean" }).notNull().default(false),
    condition: text("condition").notNull().default(""),
    searchCityLife: integer("search_city_life", { mode: "boolean" }).notNull().default(true),
    searchPrivate: integer("search_private", { mode: "boolean" }).notNull().default(false),
    searchCompetitor: integer("search_competitor", { mode: "boolean" }).notNull().default(false),
    propertySubtype: text("property_subtype").notNull().default(""),
    address: text("address").notNull().default(""),
    /** Eladó ügyfélnél az eladó ingatlan adatai JSON-ként (SellerDetails); vevőnél üres. */
    sellerDetails: text("seller_details").notNull().default(""),
    /** Vevőnél: "buy" (venni) vagy "rent" (bérelni szeretne). */
    buyerDeal: text("buyer_deal").notNull().default("buy"),
  },
  (t) => [
    index("idx_crm_leads_follow_up_at").on(t.nextFollowUpAt),
    index("idx_crm_leads_owner_id").on(t.ownerId),
    index("idx_crm_leads_status").on(t.status),
    index("idx_crm_leads_updated_at").on(t.updatedAt),
  ],
);

export const crmMeta = sqliteTable("crm_meta", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const crmNamedayGreetings = sqliteTable(
  "crm_nameday_greetings",
  {
    leadId: integer("lead_id").notNull(),
    localDay: text("local_day").notNull(),
    markedBy: text("marked_by").notNull(),
    markedAt: text("marked_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.leadId, t.localDay] })],
);

export const crmNamedayPreferences = sqliteTable("crm_nameday_preferences", {
  leadId: integer("lead_id").primaryKey(),
  enabled: integer("enabled").notNull().default(1),
  firstName: text("first_name").notNull().default(""),
  monthDay: text("month_day").notNull().default(""),
  updatedBy: text("updated_by").notNull(),
  updatedAt: text("updated_at").notNull(),
});

export const crmNotificationPreferences = sqliteTable("crm_notification_preferences", {
  userId: text("user_id").primaryKey(),
  snoozedUntil: text("snoozed_until").notNull().default(""),
  pushEnabled: integer("push_enabled", { mode: "boolean" }).notNull().default(false),
  morningDigest: integer("morning_digest", { mode: "boolean" }).notNull().default(true),
  eventNotifications: integer("event_notifications", { mode: "boolean" }).notNull().default(true),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const crmNotifications = sqliteTable(
  "crm_notifications",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").notNull(),
    kind: text("kind").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    url: text("url").notNull().default("/"),
    leadId: integer("lead_id"),
    actorId: text("actor_id").notNull().default(""),
    actorName: text("actor_name").notNull().default(""),
    readAt: text("read_at").notNull().default(""),
    resolvedAt: text("resolved_at").notNull().default(""),
    sourceType: text("source_type").notNull().default(""),
    sourceId: text("source_id").notNull().default(""),
    sourceVersion: text("source_version").notNull().default(""),
    requiresResponse: integer("requires_response", { mode: "boolean" }).notNull().default(false),
    eventAt: text("event_at").notNull().default(""),
    pushedAt: text("pushed_at").notNull().default(""),
    dedupeKey: text("dedupe_key").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("idx_crm_daily_notification_once").on(t.dedupeKey),
    uniqueIndex("idx_fortune_cookie_once").on(t.dedupeKey).where(sql`${t.kind} = 'fortune_cookie'`),
    index("idx_crm_notifications_dedupe").on(t.dedupeKey),
    index("idx_crm_notifications_user_created").on(t.userId, t.createdAt),
    index("idx_crm_notifications_user_read").on(t.userId, t.readAt),
    index("idx_notifications_attention").on(t.userId, t.resolvedAt, t.id),
    uniqueIndex("idx_notification_source_once")
      .on(t.userId, t.sourceType, t.sourceId, t.sourceVersion)
      .where(sql`${t.sourceType}<>''`),
    uniqueIndex("idx_viewing_sms_notification_once").on(t.dedupeKey),
  ],
);

export const crmOrientUnitEvents = sqliteTable(
  "crm_orient_unit_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    unitId: text("unit_id").notNull(),
    unitCode: text("unit_code").notNull(),
    previousStatus: text("previous_status").notNull(),
    newStatus: text("new_status").notNull(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    actorInitials: text("actor_initials").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_crm_orient_unit_events_unit").on(t.unitId, t.createdAt)],
);

export const crmOrientUnits = sqliteTable(
  "crm_orient_units",
  {
    id: text("id").primaryKey(),
    building: text("building").notNull(),
    code: text("code").notNull(),
    floor: text("floor").notNull(),
    status: text("status").notNull().default("available"),
    areaSqm: text("area_sqm").notNull(),
    terraceSqm: text("terrace_sqm").notNull(),
    totalSqm: text("total_sqm").notNull(),
    price: text("price").notNull(),
    reservedById: text("reserved_by_id").notNull().default(""),
    reservedByName: text("reserved_by_name").notNull().default(""),
    reservedByInitials: text("reserved_by_initials").notNull().default(""),
    reservedAt: text("reserved_at").notNull().default(""),
    soldById: text("sold_by_id").notNull().default(""),
    soldByName: text("sold_by_name").notNull().default(""),
    soldAt: text("sold_at").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    projectId: text("project_id").notNull().default("orient"),
    floorPlanKey: text("floor_plan_key").notNull().default(""),
  },
  (t) => [
    uniqueIndex("idx_crm_orient_units_project_code").on(t.projectId, t.code),
    index("idx_crm_orient_units_status").on(t.status),
  ],
);

/** Lakásprojektek; a lakásaik a crm_orient_units táblában vannak (project_id). */
export const crmProjects = sqliteTable("crm_projects", {
  columnsJson: text("columns_json"),
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  active: integer("active").notNull().default(1),
  sortOrder: integer("sort_order").notNull().default(0),
  createdById: text("created_by_id").notNull().default(""),
  createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
});

export const crmPhantomProperties = sqliteTable(
  "crm_phantom_properties",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    internalCode: text("internal_code").notNull(),
    city: text("city").notNull().default(""),
    district: text("district").notNull().default(""),
    addressPartial: text("address_partial").notNull().default(""),
    propertyType: text("property_type").notNull().default(""),
    transactionType: text("transaction_type").notNull().default("sale"),
    price: text("price").notNull().default(""),
    area: text("area").notNull().default(""),
    roomCount: text("room_count").notNull().default(""),
    shortDescription: text("short_description").notNull().default(""),
    lotArea: text("lot_area").notNull().default(""),
    floor: text("floor").notNull().default(""),
    lift: text("lift").notNull().default(""),
    balconyTerrace: text("balcony_terrace").notNull().default(""),
    garageParking: text("garage_parking").notNull().default(""),
    condition: text("condition").notNull().default(""),
    heating: text("heating").notNull().default(""),
    otherParameters: text("other_parameters").notNull().default(""),
    ownerName: text("owner_name").notNull().default(""),
    ownerPhone: text("owner_phone").notNull().default(""),
    ownerEmail: text("owner_email").notNull().default(""),
    internalNote: text("internal_note").notNull().default(""),
    status: text("status").notNull().default("active"),
    imageObjectKey: text("image_object_key").notNull().default(""),
    imageFileName: text("image_file_name").notNull().default(""),
    imageContentType: text("image_content_type").notNull().default(""),
    uploadedById: text("uploaded_by_id").notNull(),
    uploadedByName: text("uploaded_by_name").notNull(),
    uploadedByInitials: text("uploaded_by_initials").notNull().default(""),
    managedById: text("managed_by_id").notNull(),
    managedByName: text("managed_by_name").notNull(),
    managedByInitials: text("managed_by_initials").notNull().default(""),
    updatedById: text("updated_by_id").notNull(),
    updatedByName: text("updated_by_name").notNull(),
    lastCheckedAt: text("last_checked_at").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("idx_crm_phantom_properties_checked").on(t.lastCheckedAt),
    uniqueIndex("idx_crm_phantom_properties_code").on(t.internalCode),
    index("idx_crm_phantom_properties_location").on(t.city, t.district),
    index("idx_crm_phantom_properties_manager").on(t.managedById, t.status),
    index("idx_crm_phantom_properties_status").on(t.status),
  ],
);

export const crmPhantomPropertyEvents = sqliteTable(
  "crm_phantom_property_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    phantomPropertyId: integer("phantom_property_id").notNull(),
    internalCode: text("internal_code").notNull(),
    kind: text("kind").notNull(),
    previousStatus: text("previous_status").notNull().default(""),
    newStatus: text("new_status").notNull().default(""),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    details: text("details").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_crm_phantom_events_property").on(t.phantomPropertyId, t.createdAt)],
);

export const crmProperties = sqliteTable(
  "crm_properties",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    code: text("code").notNull(),
    project: text("project").notNull(),
    address: text("address").notNull().default(""),
    type: text("type").notNull().default("Lakás"),
    status: text("status").notNull().default("available"),
    price: text("price").notNull().default(""),
    area: text("area").notNull().default(""),
    rooms: text("rooms").notNull().default(""),
    assignee: text("assignee").notNull().default("Szilágyi László"),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    uniqueIndex("idx_crm_properties_code").on(t.code),
    index("idx_crm_properties_status").on(t.status),
  ],
);

export const crmPropertyMatches = sqliteTable(
  "crm_property_matches",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    leadId: integer("lead_id").notNull(),
    sourceCategory: text("source_category").notNull(),
    title: text("title").notNull(),
    url: text("url").notNull().default(""),
    price: text("price").notNull().default(""),
    basics: text("basics").notNull().default(""),
    notes: text("notes").notNull().default(""),
    status: text("status").notNull().default("found"),
    outcome: text("outcome").notNull().default(""),
    nextFollowUpAt: text("next_follow_up_at").notNull().default(""),
    createdById: text("created_by_id").notNull(),
    createdByName: text("created_by_name").notNull(),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    listingOwnerName: text("listing_owner_name").notNull().default(""),
    reference: text("reference").notNull().default(""),
    area: text("area").notNull().default(""),
    location: text("location").notNull().default(""),
    propertyType: text("property_type").notNull().default(""),
    roomCount: text("room_count").notNull().default(""),
    floor: text("floor").notNull().default(""),
    condition: text("condition").notNull().default(""),
  },
  (t) => [
    index("idx_crm_property_matches_follow_up_at").on(t.nextFollowUpAt),
    index("idx_crm_property_matches_lead_id").on(t.leadId),
    index("idx_crm_property_matches_status").on(t.status),
  ],
);

export const crmPushDispatches = sqliteTable("crm_push_dispatches", {
  notificationId: integer("notification_id").primaryKey(),
  status: text("status").notNull(),
  attemptedAt: text("attempted_at").notNull(),
  finishedAt: text("finished_at").notNull().default(""),
  sentCount: integer("sent_count").notNull().default(0),
  reason: text("reason").notNull().default(""),
});

export const crmPushSubscriptions = sqliteTable(
  "crm_push_subscriptions",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    userId: text("user_id").notNull(),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent").notNull().default(""),
    active: integer("active", { mode: "boolean" }).notNull().default(true),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    lastSuccessAt: text("last_success_at").notNull().default(""),
  },
  (t) => [
    uniqueIndex("idx_crm_push_subscriptions_endpoint").on(t.endpoint),
    index("idx_crm_push_subscriptions_user").on(t.userId),
  ],
);

export const crmSearchBudget = sqliteTable(
  "crm_search_budget",
  {
    id: text("id").primaryKey(),
    category: text("category").notNull(),
    pages: integer("pages").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (t) => [index("crm_search_budget_time_idx").on(t.createdAt)],
);

export const crmSearchCache = sqliteTable("crm_search_cache", {
  key: text("key").primaryKey(),
  runId: text("run_id").notNull(),
  status: text("status").notNull(),
  context: text("context").notNull().default(""),
  result: text("result").notNull().default(""),
  error: text("error").notNull().default(""),
  attemptedAt: integer("attempted_at").notNull(),
  updatedAt: integer("updated_at").notNull(),
  completedAt: integer("completed_at").notNull().default(0),
});

export const crmSitesMigrationAssignmentMap = sqliteTable("crm_sites_migration_assignment_map", {
  sourceId: integer("source_id").primaryKey(),
  targetId: integer("target_id").notNull(),
});

export const crmSitesMigrationLeadMap = sqliteTable("crm_sites_migration_lead_map", {
  sourceId: integer("source_id").primaryKey(),
  targetId: integer("target_id").notNull(),
});

export const crmSitesMigrationMatchMap = sqliteTable("crm_sites_migration_match_map", {
  sourceId: integer("source_id").primaryKey(),
  targetId: integer("target_id").notNull(),
});

export const crmSitesMigrationNoteMap = sqliteTable("crm_sites_migration_note_map", {
  sourceId: integer("source_id").primaryKey(),
  targetId: integer("target_id").notNull(),
});

export const crmTasks = sqliteTable(
  "crm_tasks",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    ownerId: text("owner_id").notNull().default(""),
    partnerId: integer("partner_id"),
    revision: integer("revision").notNull().default(1),
    updatedAt: text("updated_at").notNull().default(""),
    title: text("title").notNull(),
    dueTime: text("due_time").notNull().default(""),
    dueAt: text("due_at").notNull().default(""),
    dueDate: text("due_date").notNull(),
    status: text("status").notNull().default("open"),
    priority: text("priority").notNull().default("medium"),
    assignee: text("assignee").notNull().default("Szilágyi László"),
    contact: text("contact").notNull().default(""),
    property: text("property").notNull().default(""),
    kind: text("kind").notNull().default("admin"),
    notes: text("notes").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [
    index("crm_tasks_personal").on(t.ownerId, t.partnerId, t.dueDate),
    index("idx_crm_tasks_due_date").on(t.dueDate),
    index("idx_crm_tasks_status").on(t.status),
  ],
);

export const crmUsageBuckets = sqliteTable(
  "crm_usage_buckets",
  {
    userId: text("user_id").notNull(),
    bucketMs: integer("bucket_ms").notNull(),
    dayKey: text("day_key").notNull(),
    activeMask: integer("active_mask").notNull().default(0),
    openMask: integer("open_mask").notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.userId, t.bucketMs] }),
    index("crm_usage_buckets_day_user").on(t.dayKey, t.userId),
  ],
);

export const crmUsageSessionDays = sqliteTable(
  "crm_usage_session_days",
  {
    sessionId: text("session_id").notNull(),
    dayKey: text("day_key").notNull(),
    firstSeenMs: integer("first_seen_ms").notNull(),
    lastSeenMs: integer("last_seen_ms").notNull(),
    firstActivityMs: integer("first_activity_ms"),
    lastActivityMs: integer("last_activity_ms"),
  },
  (t) => [
    primaryKey({ columns: [t.sessionId, t.dayKey] }),
    index("crm_usage_days_date").on(t.dayKey, t.sessionId),
  ],
);

export const crmUsageSessions = sqliteTable(
  "crm_usage_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull(),
    userName: text("user_name").notNull(),
    deviceId: text("device_id").notNull(),
    deviceType: text("device_type").notNull(),
    openedAtMs: integer("opened_at_ms").notNull(),
    lastSeenMs: integer("last_seen_ms").notNull(),
    lastActivityMs: integer("last_activity_ms"),
    endedAtMs: integer("ended_at_ms"),
  },
  (t) => [index("crm_usage_sessions_user_time").on(t.userId, t.openedAtMs)],
);

export const crmUsageTabs = sqliteTable(
  "crm_usage_tabs",
  {
    sessionId: text("session_id").notNull(),
    tabId: text("tab_id").notNull(),
    sequence: integer("sequence").notNull().default(0),
    lastHeartbeatMs: integer("last_heartbeat_ms").notNull(),
    lastInteractionMs: integer("last_interaction_ms"),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.tabId] })],
);

export const crmUsers = sqliteTable(
  "crm_users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email"),
    role: text("role").notNull().default("sales"),
    active: integer("active", { mode: "boolean" }).notNull().default(false),
    canViewAll: integer("can_view_all", { mode: "boolean" }).notNull().default(false),
    canReassign: integer("can_reassign", { mode: "boolean" }).notNull().default(false),
    chatgptUserId: text("chatgpt_user_id").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: text("updated_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    officialPhone: text("official_phone").notNull().default(""),
    senderEmail: text("sender_email").notNull().default(""),
    serviceProviderJson: text("service_provider_json").notNull().default(""),
    avatarKey: text("avatar_key").notNull().default(""),
  },
  (t) => [uniqueIndex("idx_crm_users_email").on(t.email)],
);

export const crmViewingSmsAppointments = sqliteTable(
  "crm_viewing_sms_appointments",
  {
    appointmentId: integer("appointment_id").primaryKey(),
    leadId: integer("lead_id").notNull(),
    matchId: integer("match_id"),
    responsibleId: text("responsible_id").notNull(),
    recipientPhone: text("recipient_phone").notNull(),
    revision: integer("revision").notNull().default(1),
    remindAt: text("remind_at").notNull(),
    creationId: text("creation_id").notNull(),
    creationFingerprint: text("creation_fingerprint").notNull(),
    createdById: text("created_by_id").notNull(),
    updatedAt: text("updated_at").notNull(),
  },
  (t) => [index("idx_viewing_sms_due").on(t.responsibleId, t.remindAt)],
);

export const crmViewingSmsEvents = sqliteTable("crm_viewing_sms_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  appointmentId: integer("appointment_id").notNull(),
  revision: integer("revision").notNull(),
  smsKind: text("sms_kind").notNull(),
  event: text("event").notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: text("created_at").notNull(),
});

export const crmViewingStatementEvents = sqliteTable(
  "crm_viewing_statement_events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    statementId: integer("statement_id").notNull(),
    kind: text("kind").notNull(),
    actorId: text("actor_id").notNull(),
    actorName: text("actor_name").notNull(),
    recipientEmail: text("recipient_email").notNull().default(""),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (t) => [index("idx_crm_viewing_statement_events_statement").on(t.statementId, t.createdAt)],
);

export const crmViewingStatements = sqliteTable(
  "crm_viewing_statements",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    documentId: text("document_id").notNull(),
    leadId: integer("lead_id"),
    standalone: integer("standalone", { mode: "boolean" }).notNull().default(false),
    customerName: text("customer_name").notNull(),
    customerAddress: text("customer_address").notNull().default(""),
    customerPhone: text("customer_phone").notNull().default(""),
    customerEmail: text("customer_email").notNull().default(""),
    salespersonId: text("salesperson_id").notNull(),
    salespersonName: text("salesperson_name").notNull(),
    projectsJson: text("projects_json").notNull().default("[]"),
    statementText: text("statement_text").notNull(),
    providerSnapshotJson: text("provider_snapshot_json").notNull().default(""),
    objectKey: text("object_key").notNull(),
    fileName: text("file_name").notNull(),
    sizeBytes: integer("size_bytes").notNull().default(0),
    createdAt: text("created_at").notNull().default(sql`CURRENT_TIMESTAMP`),
    status: text("status").notNull().default("final"),
    draftStep: integer("draft_step").notNull().default(1),
    updatedAt: text("updated_at"),
  },
  (t) => [
    uniqueIndex("idx_crm_viewing_statements_document_id").on(t.documentId),
    index("idx_crm_viewing_statements_lead_created").on(t.leadId, t.createdAt),
  ],
);

export const crmSharedCustomers = sqliteTable("crm_shared_customers", {
  id: integer("id").primaryKey(),
  originalCreatorId: text("original_creator_id").notNull(),
  name: text("name").notNull(),
  phone: text("phone").notNull().default(""),
  email: text("email").notNull().default(""),
  address: text("address").notNull().default(""),
  addressLocked: integer("address_locked", { mode: "boolean" }).notNull().default(false),
  emailLocked: integer("email_locked", { mode: "boolean" }).notNull().default(false),
  revision: integer("revision").notNull().default(1),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
});
