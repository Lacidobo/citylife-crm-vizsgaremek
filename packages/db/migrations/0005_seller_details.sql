-- Eladóként rögzített ügyfél eladó ingatlanának adatai (JSON, lásd @crm/domain SellerDetails). Vevőnél üres.
ALTER TABLE crm_leads ADD COLUMN seller_details TEXT NOT NULL DEFAULT '';
