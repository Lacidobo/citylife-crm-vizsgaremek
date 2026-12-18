-- Megszólítás ügyfelenként; minden korábbi ügyfél magázással indul.
ALTER TABLE crm_leads ADD COLUMN address_mode TEXT NOT NULL DEFAULT 'formal'
  CHECK (address_mode IN ('formal', 'informal'));
