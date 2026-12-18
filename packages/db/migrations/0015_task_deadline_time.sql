-- Existing date-only deadlines remain all-day tasks. Timed deadlines keep Budapest wall time and UTC.
ALTER TABLE crm_tasks ADD COLUMN due_time TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_tasks ADD COLUMN due_at TEXT NOT NULL DEFAULT '';
