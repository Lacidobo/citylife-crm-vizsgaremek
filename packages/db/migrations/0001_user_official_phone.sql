-- A hivatalos kapcsolattartói telefonszám (ajánlati PDF-ekhez) eddig a kódban volt;
-- mostantól felhasználónként az adatbázisban él. Az értékeket az üzemeltető tölti fel.
ALTER TABLE crm_users ADD COLUMN official_phone TEXT NOT NULL DEFAULT '';
