-- Baseline: az élő city-life-crm-v105-test-db séma 2026-10-27-i állapota, szó szerint.
-- Generálva a D1-exportból; ne szerkeszd, új változás külön migrációban legyen.
CREATE TABLE `crm_activities` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text DEFAULT 'note' NOT NULL,
	`summary` text NOT NULL,
	`actor` text DEFAULT 'Szilágyi László' NOT NULL,
	`time` text DEFAULT 'Most' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_appointments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`contact` text DEFAULT '' NOT NULL,
	`property` text DEFAULT '' NOT NULL,
	`start_at` text NOT NULL,
	`duration` integer DEFAULT 30 NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`assignee` text DEFAULT 'Szilágyi László' NOT NULL,
	`location` text DEFAULT 'City Life iroda' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_assignment_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`from_owner_id` text DEFAULT '' NOT NULL,
	`from_owner_name` text DEFAULT '' NOT NULL,
	`to_owner_id` text NOT NULL,
	`to_owner_name` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`reason` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE crm_audit_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT, event_key TEXT NOT NULL UNIQUE,
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL,
 action_type TEXT NOT NULL, record_type TEXT NOT NULL, record_id TEXT NOT NULL,
 revision INTEGER, happened_at_ms INTEGER NOT NULL, happened_day TEXT NOT NULL
);

CREATE TABLE crm_audit_logins (
 session_id TEXT PRIMARY KEY REFERENCES crm_usage_sessions(id) ON DELETE CASCADE,
 user_id TEXT NOT NULL, user_name TEXT NOT NULL, login_email TEXT,
 device_type TEXT NOT NULL, started_at_ms INTEGER NOT NULL, started_day TEXT NOT NULL,
 explicit_logout_ms INTEGER
);

CREATE TABLE `crm_business_advertiser_search_runs` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`criteria_json` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`source_url` text DEFAULT '' NOT NULL,
	`pages_processed` integer DEFAULT 0 NOT NULL,
	`cards_reviewed` integer DEFAULT 0 NOT NULL,
	`business_kept` integer DEFAULT 0 NOT NULL,
	`private_excluded` integer DEFAULT 0 NOT NULL,
	`own_listings_excluded` integer DEFAULT 0 NOT NULL,
	`uncertain_details_checked` integer DEFAULT 0 NOT NULL,
	`cached` integer DEFAULT false NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`started_at` text NOT NULL,
	`completed_at` text DEFAULT '' NOT NULL
);

CREATE TABLE crm_calendar_settings (user_id TEXT PRIMARY KEY NOT NULL, templates TEXT NOT NULL DEFAULT '[]', preferences TEXT NOT NULL DEFAULT '{}', usage TEXT NOT NULL DEFAULT '{}', revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL);

CREATE TABLE `crm_city_life_searches` (
	`lead_id` integer PRIMARY KEY NOT NULL,
	`criteria_key` text NOT NULL,
	`run_id` text NOT NULL,
	`status` text NOT NULL,
	`job_id` text DEFAULT '' NOT NULL,
	`first_page` text DEFAULT '' NOT NULL,
	`urls` text DEFAULT '[]' NOT NULL,
	`result` text DEFAULT '' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`started_at` text NOT NULL,
	`updated_at` text NOT NULL
);

CREATE TABLE `crm_commitment_document_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`document_id` integer NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_commitment_documents` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`document_id` text NOT NULL,
	`lead_id` integer,
	`status` text DEFAULT 'draft' NOT NULL,
	`draft_step` integer DEFAULT 1 NOT NULL,
	`data_json` text DEFAULT '{}' NOT NULL,
	`created_by_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`object_key` text DEFAULT '' NOT NULL,
	`file_name` text DEFAULT '' NOT NULL,
	`size_bytes` integer DEFAULT 0 NOT NULL,
	`finalized_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_contacts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`kind` text DEFAULT 'buyer' NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`source` text DEFAULT 'direct' NOT NULL,
	`stage` text DEFAULT 'new' NOT NULL,
	`property` text DEFAULT '' NOT NULL,
	`budget` text DEFAULT '' NOT NULL,
	`assignee` text DEFAULT 'Szilágyi László' NOT NULL,
	`last_contact` text DEFAULT '' NOT NULL,
	`next_action` text DEFAULT 'Kapcsolatfelvétel' NOT NULL,
	`next_action_at` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE crm_customer_creation_keys (
 request_key TEXT PRIMARY KEY, lead_id INTEGER NOT NULL UNIQUE REFERENCES crm_leads(id)
);

CREATE TABLE crm_customer_identity_claims (
 identity TEXT PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES crm_leads(id)
);

CREATE TABLE crm_customer_roles (
 lead_id INTEGER PRIMARY KEY REFERENCES crm_leads(id) ON DELETE CASCADE,
 seller INTEGER NOT NULL DEFAULT 0 CHECK(seller IN (0,1)),
 buyer INTEGER NOT NULL DEFAULT 0 CHECK(buyer IN (0,1)),
 buying_ready INTEGER NOT NULL DEFAULT 0 CHECK(buying_ready IN (0,1)),
 updated_at TEXT NOT NULL
);

CREATE TABLE crm_email_offers (
  actor_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  lead_id INTEGER NOT NULL,
  sender TEXT NOT NULL,
  recipient TEXT NOT NULL,
  match_ids TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'dispatching', 'sent', 'failed', 'unknown')),
  gmail_message_id TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  sent_at TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (actor_id, request_id)
);

CREATE TABLE crm_fresh_notification_events (
 id INTEGER PRIMARY KEY AUTOINCREMENT, property_id INTEGER NOT NULL REFERENCES crm_fresh_properties(id),
 recipient_id TEXT NOT NULL REFERENCES crm_users(id), dedupe_key TEXT NOT NULL UNIQUE,
 kind TEXT NOT NULL, payload_json TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'preview',
 created_at TEXT NOT NULL
);

CREATE TABLE crm_fresh_pairings (
 id INTEGER PRIMARY KEY AUTOINCREMENT, property_id INTEGER NOT NULL REFERENCES crm_fresh_properties(id),
 lead_id INTEGER NOT NULL REFERENCES crm_leads(id) ON DELETE CASCADE, actor_id TEXT NOT NULL REFERENCES crm_users(id),
 match_id INTEGER REFERENCES crm_property_matches(id) ON DELETE SET NULL, created_at TEXT NOT NULL,
 UNIQUE(property_id,lead_id)
);

CREATE TABLE crm_fresh_photos (
 id TEXT PRIMARY KEY, property_id INTEGER NOT NULL REFERENCES crm_fresh_properties(id),
 object_key TEXT NOT NULL UNIQUE, content_type TEXT NOT NULL, bytes INTEGER NOT NULL,
 created_by_id TEXT NOT NULL REFERENCES crm_users(id), created_at TEXT NOT NULL
);

CREATE TABLE crm_fresh_properties (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES crm_users(id),
 created_by_id TEXT NOT NULL REFERENCES crm_users(id), data_json TEXT NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1, request_key TEXT NOT NULL UNIQUE,
 status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);

CREATE TABLE crm_fresh_sellers (
 property_id INTEGER PRIMARY KEY REFERENCES crm_fresh_properties(id),
 lead_id INTEGER NOT NULL REFERENCES crm_leads(id), linked_by_id TEXT NOT NULL REFERENCES crm_users(id), linked_at TEXT NOT NULL
);

CREATE TABLE crm_fresh_write_guards (
 token TEXT PRIMARY KEY, valid INTEGER NOT NULL CHECK(valid=1)
);

CREATE TABLE `crm_lead_notes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`match_id` integer,
	`kind` text DEFAULT 'note' NOT NULL,
	`body` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_leads` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`phone` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`known_details` text DEFAULT '' NOT NULL,
	`inquiry_reason` text DEFAULT '' NOT NULL,
	`property_type` text DEFAULT '' NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`budget` text DEFAULT '' NOT NULL,
	`source` text DEFAULT 'Telefonos érdeklődés' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`owner_id` text NOT NULL,
	`owner_name` text NOT NULL,
	`created_by_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`next_follow_up_at` text DEFAULT '' NOT NULL,
	`next_follow_up_note` text DEFAULT '' NOT NULL,
	`closed_reason` text DEFAULT '' NOT NULL,
	`closed_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
, `city` text DEFAULT '' NOT NULL, `district` text DEFAULT '' NOT NULL, `min_budget` text DEFAULT '' NOT NULL, `max_budget` text DEFAULT '' NOT NULL, `min_area` text DEFAULT '' NOT NULL, `room_count` text DEFAULT '' NOT NULL, `required_conditions` text DEFAULT '' NOT NULL, `preferred_conditions` text DEFAULT '' NOT NULL, `living_room_required` integer DEFAULT false NOT NULL, `bedroom_count` text DEFAULT '' NOT NULL, `floor_preference` text DEFAULT '' NOT NULL, `elevator_required` integer DEFAULT false NOT NULL, `balcony_required` integer DEFAULT false NOT NULL, `condition` text DEFAULT '' NOT NULL, `search_city_life` integer DEFAULT true NOT NULL, `search_private` integer DEFAULT false NOT NULL, `search_competitor` integer DEFAULT false NOT NULL, `property_subtype` text DEFAULT '' NOT NULL, `address` text DEFAULT '' NOT NULL);

CREATE TABLE `crm_meta` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE crm_nameday_greetings (lead_id INTEGER NOT NULL, local_day TEXT NOT NULL, marked_by TEXT NOT NULL, marked_at TEXT NOT NULL, PRIMARY KEY (lead_id,local_day));

CREATE TABLE crm_nameday_preferences (lead_id INTEGER PRIMARY KEY NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, first_name TEXT NOT NULL DEFAULT '', month_day TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);

CREATE TABLE `crm_notification_preferences` (
	`user_id` text PRIMARY KEY NOT NULL,
	`push_enabled` integer DEFAULT false NOT NULL,
	`morning_digest` integer DEFAULT true NOT NULL,
	`event_notifications` integer DEFAULT true NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`body` text DEFAULT '' NOT NULL,
	`url` text DEFAULT '/' NOT NULL,
	`lead_id` integer,
	`actor_id` text DEFAULT '' NOT NULL,
	`actor_name` text DEFAULT '' NOT NULL,
	`read_at` text DEFAULT '' NOT NULL,
	`pushed_at` text DEFAULT '' NOT NULL,
	`dedupe_key` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_orient_unit_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`unit_id` text NOT NULL,
	`unit_code` text NOT NULL,
	`previous_status` text NOT NULL,
	`new_status` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`actor_initials` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_orient_units` (
	`id` text PRIMARY KEY NOT NULL,
	`building` text NOT NULL,
	`code` text NOT NULL,
	`floor` text NOT NULL,
	`status` text DEFAULT 'available' NOT NULL,
	`area_sqm` text NOT NULL,
	`terrace_sqm` text NOT NULL,
	`total_sqm` text NOT NULL,
	`price` text NOT NULL,
	`reserved_by_id` text DEFAULT '' NOT NULL,
	`reserved_by_name` text DEFAULT '' NOT NULL,
	`reserved_by_initials` text DEFAULT '' NOT NULL,
	`reserved_at` text DEFAULT '' NOT NULL,
	`sold_by_id` text DEFAULT '' NOT NULL,
	`sold_by_name` text DEFAULT '' NOT NULL,
	`sold_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_phantom_properties` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`internal_code` text NOT NULL,
	`city` text DEFAULT '' NOT NULL,
	`district` text DEFAULT '' NOT NULL,
	`address_partial` text DEFAULT '' NOT NULL,
	`property_type` text DEFAULT '' NOT NULL,
	`transaction_type` text DEFAULT 'sale' NOT NULL,
	`price` text DEFAULT '' NOT NULL,
	`area` text DEFAULT '' NOT NULL,
	`room_count` text DEFAULT '' NOT NULL,
	`short_description` text DEFAULT '' NOT NULL,
	`lot_area` text DEFAULT '' NOT NULL,
	`floor` text DEFAULT '' NOT NULL,
	`lift` text DEFAULT '' NOT NULL,
	`balcony_terrace` text DEFAULT '' NOT NULL,
	`garage_parking` text DEFAULT '' NOT NULL,
	`condition` text DEFAULT '' NOT NULL,
	`heating` text DEFAULT '' NOT NULL,
	`other_parameters` text DEFAULT '' NOT NULL,
	`owner_name` text DEFAULT '' NOT NULL,
	`owner_phone` text DEFAULT '' NOT NULL,
	`owner_email` text DEFAULT '' NOT NULL,
	`internal_note` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'active' NOT NULL,
	`image_object_key` text DEFAULT '' NOT NULL,
	`image_file_name` text DEFAULT '' NOT NULL,
	`image_content_type` text DEFAULT '' NOT NULL,
	`uploaded_by_id` text NOT NULL,
	`uploaded_by_name` text NOT NULL,
	`uploaded_by_initials` text DEFAULT '' NOT NULL,
	`managed_by_id` text NOT NULL,
	`managed_by_name` text NOT NULL,
	`managed_by_initials` text DEFAULT '' NOT NULL,
	`updated_by_id` text NOT NULL,
	`updated_by_name` text NOT NULL,
	`last_checked_at` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_phantom_property_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`phantom_property_id` integer NOT NULL,
	`internal_code` text NOT NULL,
	`kind` text NOT NULL,
	`previous_status` text DEFAULT '' NOT NULL,
	`new_status` text DEFAULT '' NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`details` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_properties` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`project` text NOT NULL,
	`address` text DEFAULT '' NOT NULL,
	`type` text DEFAULT 'Lakás' NOT NULL,
	`status` text DEFAULT 'available' NOT NULL,
	`price` text DEFAULT '' NOT NULL,
	`area` text DEFAULT '' NOT NULL,
	`rooms` text DEFAULT '' NOT NULL,
	`assignee` text DEFAULT 'Szilágyi László' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE `crm_property_matches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`lead_id` integer NOT NULL,
	`source_category` text NOT NULL,
	`title` text NOT NULL,
	`url` text DEFAULT '' NOT NULL,
	`price` text DEFAULT '' NOT NULL,
	`basics` text DEFAULT '' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'found' NOT NULL,
	`outcome` text DEFAULT '' NOT NULL,
	`next_follow_up_at` text DEFAULT '' NOT NULL,
	`created_by_id` text NOT NULL,
	`created_by_name` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
, `listing_owner_name` text DEFAULT '' NOT NULL, `reference` text DEFAULT '' NOT NULL, `area` text DEFAULT '' NOT NULL, `location` text DEFAULT '' NOT NULL, `property_type` text DEFAULT '' NOT NULL, `room_count` text DEFAULT '' NOT NULL, `floor` text DEFAULT '' NOT NULL, `condition` text DEFAULT '' NOT NULL);

CREATE TABLE crm_push_dispatches (
  notification_id INTEGER PRIMARY KEY REFERENCES crm_notifications(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK(status IN ('claimed','sent','failed','skipped')),
  attempted_at TEXT NOT NULL,
  finished_at TEXT NOT NULL DEFAULT '',
  sent_count INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT ''
);

CREATE TABLE `crm_push_subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`p256dh` text NOT NULL,
	`auth` text NOT NULL,
	`user_agent` text DEFAULT '' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`last_success_at` text DEFAULT '' NOT NULL
);

CREATE TABLE `crm_search_budget` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`pages` integer NOT NULL,
	`created_at` integer NOT NULL
);

CREATE TABLE `crm_search_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`status` text NOT NULL,
	`context` text DEFAULT '' NOT NULL,
	`result` text DEFAULT '' NOT NULL,
	`error` text DEFAULT '' NOT NULL,
	`attempted_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`completed_at` integer DEFAULT 0 NOT NULL
);

CREATE TABLE crm_sites_migration_assignment_map (source_id INTEGER PRIMARY KEY, target_id INTEGER NOT NULL UNIQUE);

CREATE TABLE crm_sites_migration_lead_map (source_id INTEGER PRIMARY KEY, target_id INTEGER NOT NULL UNIQUE);

CREATE TABLE crm_sites_migration_match_map (source_id INTEGER PRIMARY KEY, target_id INTEGER NOT NULL UNIQUE);

CREATE TABLE crm_sites_migration_note_map (source_id INTEGER PRIMARY KEY, target_id INTEGER NOT NULL UNIQUE);

CREATE TABLE `crm_tasks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`title` text NOT NULL,
	`due_date` text NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`priority` text DEFAULT 'medium' NOT NULL,
	`assignee` text DEFAULT 'Szilágyi László' NOT NULL,
	`contact` text DEFAULT '' NOT NULL,
	`property` text DEFAULT '' NOT NULL,
	`kind` text DEFAULT 'admin' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE crm_usage_buckets (
 user_id TEXT NOT NULL, bucket_ms INTEGER NOT NULL, day_key TEXT NOT NULL,
 active_mask INTEGER NOT NULL DEFAULT 0 CHECK(active_mask BETWEEN 0 AND 1073741823),
 open_mask INTEGER NOT NULL DEFAULT 0 CHECK(open_mask BETWEEN 0 AND 1073741823),
 PRIMARY KEY(user_id,bucket_ms)
);

CREATE TABLE crm_usage_session_days (
 session_id TEXT NOT NULL REFERENCES crm_usage_sessions(id) ON DELETE CASCADE,
 day_key TEXT NOT NULL, first_seen_ms INTEGER NOT NULL, last_seen_ms INTEGER NOT NULL,
 first_activity_ms INTEGER, last_activity_ms INTEGER,
 PRIMARY KEY(session_id,day_key)
);

CREATE TABLE crm_usage_sessions (
 id TEXT PRIMARY KEY, user_id TEXT NOT NULL, user_name TEXT NOT NULL,
 device_id TEXT NOT NULL, device_type TEXT NOT NULL,
 opened_at_ms INTEGER NOT NULL, last_seen_ms INTEGER NOT NULL,
 last_activity_ms INTEGER, ended_at_ms INTEGER
);

CREATE TABLE crm_usage_tabs (
 session_id TEXT NOT NULL REFERENCES crm_usage_sessions(id) ON DELETE CASCADE,
 tab_id TEXT NOT NULL, sequence INTEGER NOT NULL DEFAULT 0,
 last_heartbeat_ms INTEGER NOT NULL, last_interaction_ms INTEGER,
 PRIMARY KEY(session_id,tab_id)
);

CREATE TABLE `crm_users` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`email` text,
	`role` text DEFAULT 'sales' NOT NULL,
	`active` integer DEFAULT false NOT NULL,
	`can_view_all` integer DEFAULT false NOT NULL,
	`can_reassign` integer DEFAULT false NOT NULL,
	`chatgpt_user_id` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE crm_viewing_sms_appointments (
  appointment_id INTEGER PRIMARY KEY REFERENCES crm_appointments(id),
  lead_id INTEGER NOT NULL REFERENCES crm_leads(id),
  match_id INTEGER REFERENCES crm_property_matches(id),
  responsible_id TEXT NOT NULL REFERENCES crm_users(id),
  recipient_phone TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision >= 1),
  remind_at TEXT NOT NULL,
  creation_id TEXT NOT NULL,
  creation_fingerprint TEXT NOT NULL,
  created_by_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(created_by_id, creation_id)
);

CREATE TABLE crm_viewing_sms_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_id INTEGER NOT NULL REFERENCES crm_appointments(id),
  revision INTEGER NOT NULL,
  sms_kind TEXT NOT NULL CHECK (sms_kind IN ('confirmation','reminder')),
  event TEXT NOT NULL CHECK (event IN ('prepared','messages_open_requested','text_copied','marked_sent','skipped')),
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(appointment_id,revision,sms_kind,event)
);

CREATE TABLE `crm_viewing_statement_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`statement_id` integer NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text NOT NULL,
	`actor_name` text NOT NULL,
	`recipient_email` text DEFAULT '' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);

CREATE TABLE "crm_viewing_statements" (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`document_id` text NOT NULL,
	`lead_id` integer,
	`standalone` integer DEFAULT false NOT NULL,
	`customer_name` text NOT NULL,
	`customer_address` text DEFAULT '' NOT NULL,
	`customer_phone` text DEFAULT '' NOT NULL,
	`customer_email` text DEFAULT '' NOT NULL,
	`salesperson_id` text NOT NULL,
	`salesperson_name` text NOT NULL,
	`projects_json` text DEFAULT '[]' NOT NULL,
	`statement_text` text NOT NULL,
	`object_key` text NOT NULL,
	`file_name` text NOT NULL,
	`size_bytes` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
, `status` text DEFAULT 'final' NOT NULL, `draft_step` integer DEFAULT 1 NOT NULL, `updated_at` text);

CREATE INDEX crm_audit_events_day_actor ON crm_audit_events(happened_day,actor_id,happened_at_ms);

CREATE INDEX crm_audit_events_record ON crm_audit_events(record_type,record_id);

CREATE INDEX crm_audit_logins_day_user ON crm_audit_logins(started_day,user_id,started_at_ms);

CREATE INDEX crm_fresh_owner ON crm_fresh_properties(owner_id,status);

CREATE INDEX crm_fresh_seller_lead ON crm_fresh_sellers(lead_id,property_id);

CREATE INDEX `crm_search_budget_time_idx` ON `crm_search_budget` (`created_at`);

CREATE INDEX crm_usage_buckets_day_user ON crm_usage_buckets(day_key,user_id);

CREATE INDEX crm_usage_days_date ON crm_usage_session_days(day_key,session_id);

CREATE INDEX crm_usage_sessions_user_time ON crm_usage_sessions(user_id,opened_at_ms);

CREATE INDEX `idx_business_search_actor_started` ON `crm_business_advertiser_search_runs` (`actor_id`,`started_at`);

CREATE INDEX `idx_business_search_started` ON `crm_business_advertiser_search_runs` (`started_at`);

CREATE INDEX `idx_crm_activities_created_at` ON `crm_activities` (`created_at`);

CREATE INDEX `idx_crm_appointments_start_at` ON `crm_appointments` (`start_at`);

CREATE INDEX `idx_crm_appointments_status` ON `crm_appointments` (`status`);

CREATE INDEX `idx_crm_assignment_history_created_at` ON `crm_assignment_history` (`created_at`);

CREATE INDEX `idx_crm_assignment_history_lead_id` ON `crm_assignment_history` (`lead_id`);

CREATE INDEX `idx_crm_commitment_document_events_document` ON `crm_commitment_document_events` (`document_id`,`created_at`);

CREATE INDEX `idx_crm_commitment_documents_creator_status` ON `crm_commitment_documents` (`created_by_id`,`status`,`updated_at`);

CREATE UNIQUE INDEX `idx_crm_commitment_documents_document_id` ON `crm_commitment_documents` (`document_id`);

CREATE INDEX `idx_crm_commitment_documents_lead_id` ON `crm_commitment_documents` (`lead_id`);

CREATE INDEX `idx_crm_contacts_assignee` ON `crm_contacts` (`assignee`);

CREATE INDEX `idx_crm_contacts_next_action_at` ON `crm_contacts` (`next_action_at`);

CREATE INDEX `idx_crm_contacts_stage` ON `crm_contacts` (`stage`);

CREATE UNIQUE INDEX idx_crm_daily_notification_once
  ON crm_notifications(dedupe_key) WHERE kind='daily';

CREATE INDEX idx_crm_email_offers_actor_created ON crm_email_offers(actor_id, created_at);

CREATE INDEX idx_crm_email_offers_lead ON crm_email_offers(lead_id, created_at);

CREATE INDEX `idx_crm_lead_notes_created_at` ON `crm_lead_notes` (`created_at`);

CREATE INDEX `idx_crm_lead_notes_lead_id` ON `crm_lead_notes` (`lead_id`);

CREATE INDEX `idx_crm_leads_follow_up_at` ON `crm_leads` (`next_follow_up_at`);

CREATE INDEX `idx_crm_leads_owner_id` ON `crm_leads` (`owner_id`);

CREATE INDEX `idx_crm_leads_status` ON `crm_leads` (`status`);

CREATE INDEX `idx_crm_leads_updated_at` ON `crm_leads` (`updated_at`);

CREATE INDEX `idx_crm_notifications_dedupe` ON `crm_notifications` (`dedupe_key`);

CREATE INDEX `idx_crm_notifications_user_created` ON `crm_notifications` (`user_id`,`created_at`);

CREATE INDEX `idx_crm_notifications_user_read` ON `crm_notifications` (`user_id`,`read_at`);

CREATE INDEX `idx_crm_orient_unit_events_unit` ON `crm_orient_unit_events` (`unit_id`,`created_at`);

CREATE UNIQUE INDEX `idx_crm_orient_units_code` ON `crm_orient_units` (`code`);

CREATE INDEX `idx_crm_orient_units_status` ON `crm_orient_units` (`status`);

CREATE INDEX `idx_crm_phantom_events_property` ON `crm_phantom_property_events` (`phantom_property_id`,`created_at`);

CREATE INDEX `idx_crm_phantom_properties_checked` ON `crm_phantom_properties` (`last_checked_at`);

CREATE UNIQUE INDEX `idx_crm_phantom_properties_code` ON `crm_phantom_properties` (`internal_code`);

CREATE INDEX `idx_crm_phantom_properties_location` ON `crm_phantom_properties` (`city`,`district`);

CREATE INDEX `idx_crm_phantom_properties_manager` ON `crm_phantom_properties` (`managed_by_id`,`status`);

CREATE INDEX `idx_crm_phantom_properties_status` ON `crm_phantom_properties` (`status`);

CREATE UNIQUE INDEX `idx_crm_properties_code` ON `crm_properties` (`code`);

CREATE INDEX `idx_crm_properties_status` ON `crm_properties` (`status`);

CREATE INDEX `idx_crm_property_matches_follow_up_at` ON `crm_property_matches` (`next_follow_up_at`);

CREATE INDEX `idx_crm_property_matches_lead_id` ON `crm_property_matches` (`lead_id`);

CREATE INDEX `idx_crm_property_matches_status` ON `crm_property_matches` (`status`);

CREATE UNIQUE INDEX `idx_crm_push_subscriptions_endpoint` ON `crm_push_subscriptions` (`endpoint`);

CREATE INDEX `idx_crm_push_subscriptions_user` ON `crm_push_subscriptions` (`user_id`);

CREATE INDEX `idx_crm_tasks_due_date` ON `crm_tasks` (`due_date`);

CREATE INDEX `idx_crm_tasks_status` ON `crm_tasks` (`status`);

CREATE UNIQUE INDEX `idx_crm_users_email` ON `crm_users` (`email`);

CREATE INDEX `idx_crm_viewing_statement_events_statement` ON `crm_viewing_statement_events` (`statement_id`,`created_at`);

CREATE UNIQUE INDEX `idx_crm_viewing_statements_document_id` ON `crm_viewing_statements` (`document_id`);

CREATE INDEX `idx_crm_viewing_statements_lead_created` ON `crm_viewing_statements` (`lead_id`,`created_at`);

CREATE INDEX idx_viewing_sms_due ON crm_viewing_sms_appointments(responsible_id,remind_at);

CREATE UNIQUE INDEX idx_viewing_sms_notification_once
  ON crm_notifications(dedupe_key) WHERE kind='viewing_sms_reminder';

