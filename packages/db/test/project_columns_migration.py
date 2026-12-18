"""A projektoszlopok hozzáadása megőrzi a meglévő lakásokat és foglalásokat."""
import json
import sqlite3
from pathlib import Path

migrations = Path(__file__).resolve().parents[1] / "migrations"
db = sqlite3.connect(":memory:")
db.executescript((migrations / "0000_baseline.sql").read_text())
db.executescript((migrations / "0004_projects.sql").read_text())
db.execute("""INSERT INTO crm_orient_units(id,building,code,floor,area_sqm,terrace_sqm,total_sqm,status,reserved_by_id,price)
              VALUES ('existing','A','T1-01','1','50','10','55','reserved','owner','50 000 000 Ft')""")
before = db.execute("SELECT * FROM crm_orient_units").fetchall()
db.executescript((migrations / "0031_project_columns.sql").read_text())
assert db.execute("SELECT columns_json FROM crm_projects WHERE id='orient'").fetchone() == (None,)
assert db.execute("SELECT * FROM crm_orient_units").fetchall() == before
columns = json.dumps([{"key": "code", "label": "Parkoló száma", "visible": True}])
db.execute("INSERT INTO crm_projects(id,name,columns_json) VALUES ('parking','Parkolók',?)", (columns,))
assert db.execute("SELECT columns_json FROM crm_projects WHERE id='parking'").fetchone()[0] == columns
assert db.execute("SELECT columns_json FROM crm_projects WHERE id='orient'").fetchone() == (None,)
assert db.execute("PRAGMA foreign_key_check").fetchall() == []
print("Projektoszlop migráció: meglévő adatok, foglalás és projektenkénti tárolás rendben.")
