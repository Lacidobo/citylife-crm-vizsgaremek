-- Vevő ügyfél: venni ("buy") vagy bérelni ("rent") szeretne. Az eladó oldala a seller_details JSON dealType mezője.
ALTER TABLE crm_leads ADD COLUMN buyer_deal TEXT NOT NULL DEFAULT 'buy';
