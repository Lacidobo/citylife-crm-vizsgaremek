CREATE TABLE crm_partners (
 id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, company TEXT NOT NULL DEFAULT '',
 phone TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', city TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '',
 categories_json TEXT NOT NULL DEFAULT '[]', tags_json TEXT NOT NULL DEFAULT '[]', search_text TEXT NOT NULL DEFAULT '',
 created_by_id TEXT NOT NULL REFERENCES crm_users(id), created_by_name TEXT NOT NULL,
 shared INTEGER NOT NULL DEFAULT 0 CHECK(shared IN (0,1)), revision INTEGER NOT NULL DEFAULT 1,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX crm_partners_owner ON crm_partners(created_by_id,id);
CREATE INDEX crm_partners_shared ON crm_partners(shared,id);
CREATE TABLE crm_partner_categories(name TEXT PRIMARY KEY);
INSERT INTO crm_partner_categories(name) VALUES ('Energetikus'),('Földmérő'),('Értékbecslő'),('Ingatlanszakértő'),('Ingatlanközvetítő'),('Ügyvéd'),('Hitelügyintéző'),('Kivitelező'),('Egyéb');
CREATE TABLE crm_partner_private (
 partner_id INTEGER NOT NULL REFERENCES crm_partners(id), user_id TEXT NOT NULL REFERENCES crm_users(id),
 notes TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL,
 PRIMARY KEY(partner_id,user_id)
);
CREATE TABLE crm_partner_notes (
 id INTEGER PRIMARY KEY AUTOINCREMENT, partner_id INTEGER NOT NULL REFERENCES crm_partners(id),
 user_id TEXT NOT NULL REFERENCES crm_users(id), actor_name TEXT NOT NULL, body TEXT NOT NULL,
 created_at TEXT NOT NULL, edited_at TEXT NOT NULL DEFAULT '', revision INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX crm_partner_notes_personal ON crm_partner_notes(user_id,partner_id,id);
-- Reuse existing task/calendar storage. Unknown legacy ownership is deliberately not guessed from names.
ALTER TABLE crm_tasks ADD COLUMN owner_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_tasks ADD COLUMN partner_id INTEGER REFERENCES crm_partners(id);
ALTER TABLE crm_tasks ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE crm_tasks ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_appointments ADD COLUMN owner_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_appointments ADD COLUMN partner_id INTEGER REFERENCES crm_partners(id);
ALTER TABLE crm_appointments ADD COLUMN event_type TEXT NOT NULL DEFAULT 'meeting';
ALTER TABLE crm_appointments ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
ALTER TABLE crm_appointments ADD COLUMN updated_at TEXT NOT NULL DEFAULT '';
CREATE INDEX crm_tasks_personal ON crm_tasks(owner_id,partner_id,due_date);
CREATE INDEX crm_appointments_personal ON crm_appointments(owner_id,partner_id,start_at);
