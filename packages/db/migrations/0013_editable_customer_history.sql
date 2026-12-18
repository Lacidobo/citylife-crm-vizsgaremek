-- Preserve all history dates and text; new automatic entries are protected by default.
ALTER TABLE crm_lead_notes ADD COLUMN origin TEXT NOT NULL DEFAULT 'system';
ALTER TABLE crm_lead_notes ADD COLUMN edited_at TEXT NOT NULL DEFAULT '';

-- Existing free-text notes (including notes supplied on closing a lead) are user-written.
-- Offer delivery logs used the same kind; conservatively keep that known generated text protected.
UPDATE crm_lead_notes SET origin='manual'
WHERE kind='note' AND body NOT LIKE 'E-mail-ajánlat elküldve.%';
