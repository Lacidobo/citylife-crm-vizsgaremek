-- Bemutató adatok helyi fejlesztéshez és a vizsgabemutatóhoz.
-- Minden név, telefonszám és e-mail-cím kitalált. Csak helyi (--local) adatbázisba töltsd!
-- Futtatás: pnpm db:seed

INSERT OR REPLACE INTO crm_users (id, name, email, role, active, can_view_all, can_reassign, official_phone, sender_email)
VALUES
  ('szilagyi-laszlo', 'Szilágyi László', 'szilagyi.laszlo@example.com', 'admin', 1, 1, 1, '+36 30 000 0001', ''),
  ('kiss-anna', 'Kiss Anna', 'kiss.anna@example.com', 'sales', 1, 0, 0, '+36 30 000 0002', ''),
  ('toth-nora', 'Tóth Nóra', 'toth.nora@example.com', 'sales', 1, 0, 0, '', '');

INSERT OR REPLACE INTO crm_leads
  (id, name, phone, email, inquiry_reason, property_type, location, city, budget, min_budget, max_budget,
   room_count, source, status, owner_id, owner_name, created_by_id, created_by_name,
   next_follow_up_at, next_follow_up_note, buyer_deal)
VALUES
  (1, 'Teszt Elek', '+36301112201', 'teszt.elek@example.com', 'Két szobás lakást keres a belvárosban.',
   'Lakás', 'Belváros', 'Debrecen', '45 M Ft', '40', '45', '2', 'Telefonos érdeklődés',
   'open', 'kiss-anna', 'Kiss Anna', 'kiss-anna', 'Kiss Anna', date('now'), 'Visszahívni ajánlatokkal', 'buy'),
  (2, 'Minta Mária', '+36301112202', 'minta.maria@example.com', 'Családi ház, kerttel.',
   'Ház', 'Józsa', 'Debrecen', '80 M Ft', '70', '80', '4', 'Weboldal',
   'viewing', 'kiss-anna', 'Kiss Anna', 'kiss-anna', 'Kiss Anna', date('now', '+2 day'), 'Megtekintés szombaton', 'buy'),
  (3, 'Próba Péter', '+36301112203', '', 'Albérletet keres egyetem közelében.',
   'Lakás', 'Egyetemváros', 'Debrecen', '200 e Ft/hó', '', '200', '1', 'Ingatlan.com',
   'follow_up', 'toth-nora', 'Tóth Nóra', 'toth-nora', 'Tóth Nóra', date('now', '-1 day'), 'Lejárt utánkövetés', 'rent'),
  (4, 'Példa Pál', '+36301112204', 'pelda.pal@example.com', 'Felújítandó panellakást keres befektetésnek.',
   'Lakás', 'Tócóskert', 'Debrecen', '', '', '', '2', 'Ajánlás',
   'open', 'szilagyi-laszlo', 'Szilágyi László', 'szilagyi-laszlo', 'Szilágyi László', date('now', '+5 day'), 'Ajánlatok küldése', 'buy'),
  (5, 'Kitalált Klára', '+36301112205', '', 'Már vett lakást máshol.',
   'Lakás', 'Nagyerdő', 'Debrecen', '60 M Ft', '', '60', '3', 'Telefonos érdeklődés',
   'closed', 'toth-nora', 'Tóth Nóra', 'toth-nora', 'Tóth Nóra', '', '', 'buy');

INSERT OR REPLACE INTO crm_lead_notes (id, lead_id, kind, body, actor_id, actor_name, origin)
VALUES
  (1, 1, 'note', 'Első telefonos egyeztetés, hétköznap délután érhető el.', 'kiss-anna', 'Kiss Anna', 'manual'),
  (2, 2, 'note', 'Két gyermek, fontos a közeli iskola.', 'kiss-anna', 'Kiss Anna', 'manual');

UPDATE crm_leads SET closed_reason = 'bought_elsewhere', closed_at = datetime('now') WHERE id = 5;

-- További ügyfelek a listanézethez.
INSERT OR REPLACE INTO crm_leads
  (id, name, phone, email, inquiry_reason, property_type, location, city, budget, min_budget, max_budget,
   room_count, source, status, owner_id, owner_name, created_by_id, created_by_name,
   next_follow_up_at, next_follow_up_note, buyer_deal)
VALUES
  (6, 'Kovács Bence', '+36301112206', 'kovacs.bence@example.com', 'Első lakását keresi, CSOK-kal.',
   'Lakás', 'Vénkert', 'Debrecen', '38 M Ft', '30', '38', '2', 'Weboldal',
   'open', 'kiss-anna', 'Kiss Anna', 'kiss-anna', 'Kiss Anna', date('now', '+1 day'), 'Hitelkalkuláció küldése', 'buy'),
  (7, 'Fodor Zsófia', '+36301112207', 'fodor.zsofia@example.com', 'Nagyobb lakásba költözne a családdal.',
   'Lakás', 'Belváros', 'Debrecen', '65 M Ft', '55', '65', '3', 'Ingatlan.com',
   'viewing', 'toth-nora', 'Tóth Nóra', 'toth-nora', 'Tóth Nóra', date('now'), 'Második megtekintés', 'buy'),
  (8, 'Varró Gergely', '+36301112208', '', 'Irodahelyiséget bérelne.',
   'Iroda', 'Belváros', 'Debrecen', '350 e Ft/hó', '', '350', '', 'Telefonos érdeklődés',
   'follow_up', 'szilagyi-laszlo', 'Szilágyi László', 'szilagyi-laszlo', 'Szilágyi László', date('now', '+3 day'), 'Szerződéstervezet', 'rent'),
  (9, 'Bárány Eszter', '+36301112209', 'barany.eszter@example.com', 'Ikerház vagy sorház érdekli.',
   'Ház', 'Csapókert', 'Debrecen', '75 M Ft', '60', '75', '4', 'Ajánlás',
   'open', 'toth-nora', 'Tóth Nóra', 'toth-nora', 'Tóth Nóra', date('now', '+7 day'), 'Új ajánlatok', 'buy'),
  (10, 'Lengyel Márton', '+36301112210', 'lengyel.marton@example.com', 'Új építésű lakás a projektben.',
   'Lakás', 'Tégláskert', 'Debrecen', '52 M Ft', '45', '52', '2', 'Projekt',
   'viewing', 'kiss-anna', 'Kiss Anna', 'kiss-anna', 'Kiss Anna', date('now', '+1 day'), 'Mintalakás bemutató', 'buy');

INSERT OR REPLACE INTO crm_property_matches
  (id, lead_id, source_category, title, price, basics, status, created_by_id, created_by_name, area, location, property_type, room_count)
VALUES
  (1, 1, 'city_life', 'Belvárosi 2 szobás, felújított tégla lakás', '43,9 M Ft', '58 m², 2. emelet, lift', 'found', 'kiss-anna', 'Kiss Anna', '58', 'Belváros', 'Lakás', '2'),
  (2, 1, 'private', 'Erkélyes lakás a Piac utcán', '44,5 M Ft', '61 m², 3. emelet', 'sent', 'kiss-anna', 'Kiss Anna', '61', 'Belváros', 'Lakás', '2'),
  (3, 2, 'city_life', 'Józsai családi ház 800 m² telekkel', '78 M Ft', '120 m², 4 szoba, garázs', 'viewing', 'kiss-anna', 'Kiss Anna', '120', 'Józsa', 'Ház', '4');

INSERT OR REPLACE INTO crm_tasks (id, title, due_date, status, priority, assignee, contact, kind, notes, owner_id)
VALUES
  (1, 'Értékbecslő egyeztetése', date('now'), 'open', 'high', 'Kiss Anna', 'Minta Mária', 'admin', '', 'kiss-anna'),
  (2, 'Energetikai tanúsítvány megrendelése', date('now', '+2 day'), 'open', 'medium', 'Tóth Nóra', 'Fodor Zsófia', 'admin', '', 'toth-nora'),
  (3, 'Heti csapatmegbeszélés anyaga', date('now', '+1 day'), 'open', 'low', 'Szilágyi László', '', 'admin', '', 'szilagyi-laszlo');

INSERT OR REPLACE INTO crm_partners (id, name, company, phone, email, city, categories_json, created_by_id, created_by_name, shared, created_at, updated_at)
VALUES
  (1, 'Dr. Példa Ügyvéd', 'Példa Ügyvédi Iroda', '+36 52 000 001', 'ugyved@example.com', 'Debrecen', '["Ügyvéd"]', 'szilagyi-laszlo', 'Szilágyi László', 1, datetime('now'), datetime('now')),
  (2, 'Minta Energetikus', 'Minta Energia Kft.', '+36 30 000 0101', 'energia@example.com', 'Debrecen', '["Energetikus"]', 'szilagyi-laszlo', 'Szilágyi László', 1, datetime('now'), datetime('now'));
