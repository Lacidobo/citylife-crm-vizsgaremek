-- A felhasználó által feltöltött profilkép R2-kulcsa (DOCUMENTS bucket, `avatars/…`). Üres: monogram.
ALTER TABLE crm_users ADD COLUMN avatar_key TEXT NOT NULL DEFAULT '';
