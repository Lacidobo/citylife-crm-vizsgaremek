-- A külön reggeli biztatás párhuzamos cron-futáskor is csak egyszer jöhet létre.
CREATE UNIQUE INDEX idx_fortune_cookie_once
  ON crm_notifications(dedupe_key) WHERE kind='fortune_cookie';
