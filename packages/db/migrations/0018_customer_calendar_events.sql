-- A kartonról készített esemény a meglévő személyes naptárban is megmarad.
ALTER TABLE crm_appointments ADD COLUMN customer_lead_id INTEGER REFERENCES crm_leads(id) ON DELETE CASCADE;
ALTER TABLE crm_appointments ADD COLUMN calendar_event_key TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_appointments ADD COLUMN calendar_reminders_json TEXT NOT NULL DEFAULT '[]';
CREATE UNIQUE INDEX crm_appointments_calendar_key ON crm_appointments(owner_id,calendar_event_key)
  WHERE calendar_event_key<>'';
CREATE INDEX crm_appointments_lead ON crm_appointments(customer_lead_id) WHERE customer_lead_id IS NOT NULL;
