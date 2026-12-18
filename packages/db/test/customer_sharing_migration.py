"""Existing customer work survives migration; shared contacts cannot diverge."""
import sqlite3
from pathlib import Path

migrations = Path(__file__).resolve().parents[1] / 'migrations'
db = sqlite3.connect(':memory:')
db.execute('PRAGMA foreign_keys=ON')
for migration in sorted(migrations.glob('*.sql')):
    if migration.name >= '0017_shared_customer_workspaces.sql':
        break
    db.executescript(migration.read_text())
db.execute("INSERT INTO crm_leads(id,name,phone,email,address,owner_id,owner_name,known_details,created_by_id,created_by_name) VALUES(1,'Existing','+36301112222','a@example.test','Original address','one','One','Private history','one','One')")
db.execute("INSERT INTO crm_lead_notes(lead_id,body,actor_id,actor_name) VALUES(1,'Private note','one','One')")
legacy = db.execute('SELECT * FROM crm_leads').fetchone()
db.executescript((migrations / '0017_shared_customer_workspaces.sql').read_text())
assert db.execute('SELECT * FROM crm_leads').fetchone() == (*legacy, None)
assert db.execute('SELECT body FROM crm_lead_notes').fetchone() == ('Private note',)
db.execute("INSERT INTO crm_shared_customers(id,original_creator_id,name,phone,email,address,address_locked,email_locked,created_at,updated_at) SELECT id,'one',name,phone,email,address,1,1,'now','now' FROM crm_leads WHERE id=1")
db.execute('UPDATE crm_leads SET shared_customer_id=1 WHERE id=1')
db.execute("INSERT INTO crm_leads(shared_customer_id,name,phone,email,address,owner_id,owner_name,created_by_id,created_by_name) SELECT id,name,phone,email,address,'two','Two','boss','Boss' FROM crm_shared_customers WHERE id=1")
assert db.execute('SELECT known_details FROM crm_leads WHERE owner_id=\'two\'').fetchone() == ('',)
assert db.execute('SELECT count(*) FROM crm_lead_notes WHERE lead_id<>1').fetchone() == (0,)
for sql in ["UPDATE crm_leads SET phone='changed' WHERE id=1", "UPDATE crm_leads SET owner_id='two' WHERE id=1", 'UPDATE crm_leads SET shared_customer_id=NULL WHERE id=1']:
    try:
        db.execute(sql)
    except sqlite3.IntegrityError:
        pass
    else:
        raise AssertionError('Unsafe update accepted: ' + sql)
db.execute("UPDATE crm_shared_customers SET name='Changed',phone='+36309998888',address='Boss address',revision=revision+1 WHERE id=1")
assert db.execute('SELECT DISTINCT name,phone,address FROM crm_leads').fetchall() == [('Changed', '+36309998888', 'Boss address')]
assert db.execute('PRAGMA foreign_key_check').fetchall() == []
print('Customer sharing migration: legacy data preserved, blank workspace, contact sync and guards verified.')
