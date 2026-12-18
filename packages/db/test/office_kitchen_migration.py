"""Az új konyhás foglalási mezők csak hozzáadódnak; az eredeti adatok megmaradnak."""
import sqlite3
from pathlib import Path

migrations = Path(__file__).resolve().parents[1] / "migrations"
db = sqlite3.connect(":memory:")
db.execute("PRAGMA foreign_keys=ON")
db.executescript((migrations / "0011_office_bookings.sql").read_text())
db.executescript((migrations / "0016_office_booking_subject.sql").read_text())

db.execute("""
INSERT INTO crm_office_bookings(
  id,organizer_id,room,kind,local_start,local_end,start_at,end_at,
  topic,subject,customer_name,customer_phone,customer_email,
  participants_json,responses_json,state,created_at,updated_at
) VALUES(
  'legacy','owner','meeting','own','2030-01-07T09:00','2030-01-07T10:00',
  '2030-01-07T08:00:00Z','2030-01-07T09:00:00Z',
  'Meglévő időpont','Régi tárgy','Kovács Anna','','',
  '[{"id":"owner","name":"Tulajdonos"}]','{"owner":"accepted"}',
  'confirmed','2030-01-01T00:00:00Z','2030-01-01T00:00:00Z'
)
""")
before = db.execute("SELECT id,subject,topic,customer_name,revision,state FROM crm_office_bookings").fetchall()
db.executescript((migrations / "0030_office_booking_kitchen.sql").read_text())
after = db.execute("SELECT id,subject,topic,customer_name,revision,state FROM crm_office_bookings").fetchall()
assert before == after, "Az eredeti foglalás adatai megváltoztak"
assert db.execute(
    "SELECT kitchen,kitchen_project,kitchen_apartment FROM crm_office_bookings WHERE id='legacy'"
).fetchone() == (0, "", ""), "A régi foglalás nem maradt normál foglalás"

# A régi rekord szerkeszthető; az ütközésvédő trigger is a helyén van.
db.execute("UPDATE crm_office_bookings SET subject='Módosított tárgy' WHERE id='legacy'")
assert db.execute("SELECT subject FROM crm_office_bookings WHERE id='legacy'").fetchone()[0] == "Módosított tárgy"
assert db.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='trigger' AND name LIKE 'office_conflict_%'").fetchone()[0] == 2
assert db.execute("PRAGMA foreign_key_check").fetchall() == []
print("Konyhás foglalási migráció: régi rekord, alapértékek és triggerek rendben.")
