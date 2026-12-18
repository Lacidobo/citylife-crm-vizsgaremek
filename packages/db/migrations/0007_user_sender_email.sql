-- Az admin által beállított céges feladói cím, a belépési címtől függetlenül.
ALTER TABLE crm_users ADD COLUMN sender_email TEXT NOT NULL DEFAULT '';
