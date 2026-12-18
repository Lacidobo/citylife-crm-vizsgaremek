-- A crm_leads sor továbbra is egy önálló, személyes munkatér.
-- Csak a BOSS által megosztott ügyfelek kapnak közös kapcsolati rekordot.
CREATE TABLE crm_shared_customers (
  id INTEGER PRIMARY KEY NOT NULL,
  original_creator_id TEXT NOT NULL,
  name TEXT NOT NULL CHECK(length(trim(name)) > 0),
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  address_locked INTEGER NOT NULL DEFAULT 0 CHECK(address_locked IN (0,1)),
  email_locked INTEGER NOT NULL DEFAULT 0 CHECK(email_locked IN (0,1)),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
ALTER TABLE crm_leads ADD COLUMN shared_customer_id INTEGER REFERENCES crm_shared_customers(id);
CREATE UNIQUE INDEX crm_shared_customer_workspace ON crm_leads(shared_customer_id,owner_id)
  WHERE shared_customer_id IS NOT NULL;
CREATE TABLE crm_customer_share_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  shared_customer_id INTEGER NOT NULL REFERENCES crm_shared_customers(id),
  workspace_id INTEGER NOT NULL UNIQUE,
  member_id TEXT NOT NULL,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);
-- A kapcsolati adatok minden munkatérben a közös rekord tükrei.
-- Így egy másik API-útvonal sem írhatja felül közvetlenül a védett mezőket.
CREATE TRIGGER crm_shared_contact_insert BEFORE INSERT ON crm_leads
WHEN NEW.shared_customer_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM crm_shared_customers c WHERE c.id=NEW.shared_customer_id
  AND c.name=NEW.name AND c.phone=NEW.phone AND c.email=NEW.email AND c.address=NEW.address
) BEGIN SELECT RAISE(ABORT,'shared_customer_contact_mismatch'); END;
CREATE TRIGGER crm_shared_contact_update BEFORE UPDATE OF name,phone,email,address,shared_customer_id ON crm_leads
WHEN NEW.shared_customer_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM crm_shared_customers c WHERE c.id=NEW.shared_customer_id
  AND c.name=NEW.name AND c.phone=NEW.phone AND c.email=NEW.email AND c.address=NEW.address
) BEGIN SELECT RAISE(ABORT,'shared_customer_contact_mismatch'); END;
CREATE TRIGGER crm_shared_workspace_owner BEFORE UPDATE OF owner_id,shared_customer_id ON crm_leads
WHEN OLD.shared_customer_id IS NOT NULL
AND (NEW.owner_id<>OLD.owner_id OR NEW.shared_customer_id IS NOT OLD.shared_customer_id)
BEGIN SELECT RAISE(ABORT,'shared_customer_workspace_immutable'); END;
CREATE TRIGGER crm_shared_contacts_sync AFTER UPDATE OF name,phone,email,address ON crm_shared_customers
BEGIN
  UPDATE crm_leads SET name=NEW.name,phone=NEW.phone,email=NEW.email,address=NEW.address,
    updated_at=NEW.updated_at WHERE shared_customer_id=NEW.id;
END;
