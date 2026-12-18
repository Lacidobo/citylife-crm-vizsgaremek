-- A korábbi foglalások és a meglévő topic mező változatlanok maradnak.
ALTER TABLE crm_office_bookings ADD COLUMN subject TEXT NOT NULL DEFAULT '';
