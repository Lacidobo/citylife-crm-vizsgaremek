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
   'Lakás', 'Belváros', 'Debrecen', '45 M Ft', '40000000', '45000000', '2', 'Telefonos érdeklődés',
   'open', 'kiss-anna', 'Kiss Anna', 'kiss-anna', 'Kiss Anna', date('now'), 'Visszahívni ajánlatokkal', 'buy'),
  (2, 'Minta Mária', '+36301112202', 'minta.maria@example.com', 'Családi ház, kerttel.',
   'Ház', 'Józsa', 'Debrecen', '80 M Ft', '70000000', '80000000', '4', 'Weboldal',
   'viewing', 'kiss-anna', 'Kiss Anna', 'kiss-anna', 'Kiss Anna', date('now', '+2 day'), 'Megtekintés szombaton', 'buy'),
  (3, 'Próba Péter', '+36301112203', '', 'Albérletet keres egyetem közelében.',
   'Lakás', 'Egyetemváros', 'Debrecen', '200 e Ft/hó', '', '200000', '1', 'Ingatlan.com',
   'follow_up', 'toth-nora', 'Tóth Nóra', 'toth-nora', 'Tóth Nóra', date('now', '-1 day'), 'Lejárt utánkövetés', 'rent'),
  (4, 'Példa Pál', '+36301112204', 'pelda.pal@example.com', 'Felújítandó panellakást keres befektetésnek.',
   'Lakás', 'Tócóskert', 'Debrecen', '', '', '', '2', 'Ajánlás',
   'open', 'szilagyi-laszlo', 'Szilágyi László', 'szilagyi-laszlo', 'Szilágyi László', date('now', '+5 day'), 'Ajánlatok küldése', 'buy'),
  (5, 'Kitalált Klára', '+36301112205', '', 'Már vett lakást máshol.',
   'Lakás', 'Nagyerdő', 'Debrecen', '60 M Ft', '', '60000000', '3', 'Telefonos érdeklődés',
   'closed', 'toth-nora', 'Tóth Nóra', 'toth-nora', 'Tóth Nóra', '', '', 'buy');

INSERT OR REPLACE INTO crm_lead_notes (id, lead_id, kind, body, actor_id, actor_name, origin)
VALUES
  (1, 1, 'note', 'Első telefonos egyeztetés, hétköznap délután érhető el.', 'kiss-anna', 'Kiss Anna', 'manual'),
  (2, 2, 'note', 'Két gyermek, fontos a közeli iskola.', 'kiss-anna', 'Kiss Anna', 'manual');

UPDATE crm_leads SET closed_reason = 'bought_elsewhere', closed_at = datetime('now') WHERE id = 5;
