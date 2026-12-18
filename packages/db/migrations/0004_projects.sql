-- Projektek (új építésű lakásprojektek): eddig csak az Orient Park létezett, beégetve. A lakások
-- továbbra is a crm_orient_units táblában vannak, mostantól project_id szerint szétválasztva.
CREATE TABLE crm_projects (
	id TEXT PRIMARY KEY NOT NULL,
	name TEXT NOT NULL,
	description TEXT DEFAULT '' NOT NULL,
	active INTEGER DEFAULT 1 NOT NULL,
	sort_order INTEGER DEFAULT 0 NOT NULL,
	created_by_id TEXT DEFAULT '' NOT NULL,
	created_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL,
	updated_at TEXT DEFAULT CURRENT_TIMESTAMP NOT NULL
);

INSERT INTO crm_projects (id, name, description, sort_order)
VALUES (
	'orient',
	'Orient Park',
	'Egységár: 1 050 000 Ft/m² · Össz m² = lakás alapterület + terasz/erkély 50%-a',
	0
);

ALTER TABLE crm_orient_units ADD COLUMN project_id TEXT DEFAULT 'orient' NOT NULL;
-- A lakás alaprajzának R2-kulcsa (DOCUMENTS bucket, `floorplans/…`). Üres: nincs alaprajz.
ALTER TABLE crm_orient_units ADD COLUMN floor_plan_key TEXT DEFAULT '' NOT NULL;

-- A lakáskód projekten belül egyedi (két projektben lehet azonos kód).
DROP INDEX idx_crm_orient_units_code;
CREATE UNIQUE INDEX idx_crm_orient_units_project_code ON crm_orient_units (project_id, code);
