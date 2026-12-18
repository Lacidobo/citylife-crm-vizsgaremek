-- Konyhás ügy jelölés és import/export-adatok, meglévő foglalások érintése nélkül.
ALTER TABLE crm_office_bookings ADD COLUMN kitchen INTEGER NOT NULL DEFAULT 0 CHECK (kitchen IN (0, 1));
ALTER TABLE crm_office_bookings ADD COLUMN kitchen_project TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_office_bookings ADD COLUMN kitchen_apartment TEXT NOT NULL DEFAULT '';
