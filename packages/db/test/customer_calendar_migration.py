"""Existing calendar rows survive; new saved events have per-owner deduplication."""
import sqlite3
from pathlib import Path

migrations = Path(__file__).resolve().parents[1] / 'migrations'
db = sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
for migration in sorted(migrations.glob('*.sql')):
    if migration.name >= '0018_customer_calendar_events.sql':
        break
    db.executescript(migration.read_text())
db.execute("INSERT INTO crm_appointments(id,title,property,start_at,assignee) VALUES(1,'Existing','Private notes','2030-11-12T13:00:00Z','Original')")
legacy = db.execute('SELECT * FROM crm_appointments WHERE id=1').fetchone()
db.executescript((migrations / '0018_customer_calendar_events.sql').read_text())
assert db.execute('SELECT * FROM crm_appointments WHERE id=1').fetchone() == (*legacy, None, '', '[]')
db.execute("INSERT INTO crm_leads(id,name,owner_id,owner_name,created_by_id,created_by_name) VALUES(1,'Customer','one','One','one','One')")
db.execute("INSERT INTO crm_appointments(title,start_at,owner_id,customer_lead_id,calendar_event_key) VALUES('Saved','2030-11-12T13:00:00Z','one',1,'uuid')")
try:
    db.execute("INSERT INTO crm_appointments(title,start_at,owner_id,customer_lead_id,calendar_event_key) VALUES('Duplicate','2030-11-12T13:00:00Z','one',1,'uuid')")
except sqlite3.IntegrityError:
    pass
else:
    raise AssertionError('Duplicate event accepted')
db.execute("INSERT INTO crm_appointments(title,start_at,owner_id,calendar_event_key) VALUES('Other owner','2030-11-12T13:00:00Z','two','uuid')")
db.execute('DELETE FROM crm_leads WHERE id=1')
assert db.execute('SELECT title FROM crm_appointments ORDER BY id').fetchall() == [('Existing',), ('Other owner',)]
assert db.execute('PRAGMA foreign_key_check').fetchall() == []
print('Customer calendar migration passed: existing data preserved, unique events, customer cascade verified.')
