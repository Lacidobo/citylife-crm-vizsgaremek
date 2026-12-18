"""Verify the partner migration against a database containing legacy work records."""
import sqlite3
from pathlib import Path

db = sqlite3.connect(":memory:")
migrations = Path(__file__).resolve().parents[1] / "migrations"
for migration in sorted(migrations.glob("*.sql")):
    if migration.name >= "0014_partners.sql":
        break
    db.executescript(migration.read_text())
db.execute("INSERT INTO crm_tasks(title,notes,due_date,status,assignee,created_at) VALUES('Legacy task','kept','2026-11-14','open','Unknown name','2026-11-01')")
db.execute("INSERT INTO crm_appointments(title,property,start_at,duration,status,created_at) VALUES('Legacy event','kept','2026-11-14T17:00:00Z',60,'pending','2026-11-01')")
db.executescript((migrations / "0014_partners.sql").read_text())
assert db.execute("SELECT title,notes,owner_id,partner_id FROM crm_tasks").fetchone() == ("Legacy task", "kept", "", None)
assert db.execute("SELECT title,property,owner_id,partner_id FROM crm_appointments").fetchone() == ("Legacy event", "kept", "", None)
assert db.execute("SELECT count(*) FROM crm_partner_categories").fetchone()[0] == 9
db.executescript((migrations / "0015_task_deadline_time.sql").read_text())
assert db.execute("SELECT title,due_date,due_time,due_at FROM crm_tasks").fetchone() == ("Legacy task", "2026-11-14", "", "")
assert db.execute("PRAGMA foreign_key_check").fetchall() == []
print("Partner migration: existing tasks/events preserved, categories seeded, foreign keys valid.")
