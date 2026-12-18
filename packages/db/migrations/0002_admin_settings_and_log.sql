-- Az admin felületről szerkeszthető rendszerbeállítások. Kulcs = a megfelelő környezeti változó neve
-- (pl. CRM_FEATURE_FLAGS); ha nincs sor, a wrangler `vars` értéke érvényes.
CREATE TABLE crm_app_settings (
  key TEXT PRIMARY KEY NOT NULL,
  value TEXT NOT NULL,
  updated_by_id TEXT NOT NULL,
  updated_by_name TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Admin műveletek naplója: ki, mikor, mit módosított (a régi és az új értékkel).
CREATE TABLE crm_admin_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_id TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  summary TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX idx_crm_admin_events_created_at ON crm_admin_events (created_at);
CREATE INDEX idx_crm_admin_events_target ON crm_admin_events (target_type, target_id);
