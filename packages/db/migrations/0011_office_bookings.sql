CREATE TABLE crm_office_bookings (
  id TEXT PRIMARY KEY NOT NULL,
  organizer_id TEXT NOT NULL,
  room TEXT NOT NULL CHECK(room IN ('sofa','meeting')),
  kind TEXT NOT NULL CHECK(kind IN ('own','shared')),
  local_start TEXT NOT NULL,
  local_end TEXT NOT NULL,
  start_at TEXT NOT NULL,
  end_at TEXT NOT NULL CHECK(end_at > start_at),
  topic TEXT NOT NULL CHECK(length(trim(topic)) > 0),
  customer_name TEXT NOT NULL DEFAULT '',
  customer_phone TEXT NOT NULL DEFAULT '',
  customer_email TEXT NOT NULL DEFAULT '',
  participants_json TEXT NOT NULL CHECK(json_valid(participants_json)),
  responses_json TEXT NOT NULL CHECK(json_valid(responses_json)),
  proposals_json TEXT NOT NULL DEFAULT '[]' CHECK(json_valid(proposals_json)),
  state TEXT NOT NULL CHECK(state IN ('pending','confirmed','declined','cancelled')),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK(substr(local_start,1,10) = substr(local_end,1,10)),
  CHECK(kind = 'own' OR length(trim(customer_name)) > 0)
);
CREATE INDEX idx_office_room_time ON crm_office_bookings(room,start_at,end_at);
CREATE INDEX idx_office_organizer_time ON crm_office_bookings(organizer_id,start_at);

-- The write and conflict check are one SQLite statement, including parallel Worker requests.
CREATE TRIGGER office_conflict_insert BEFORE INSERT ON crm_office_bookings
WHEN NEW.state IN ('pending','confirmed')
BEGIN
  SELECT RAISE(ABORT,'office_weekly_meeting') WHERE NEW.room='sofa'
    AND strftime('%w',substr(NEW.local_start,1,10))='2'
    AND substr(NEW.local_start,12,5)<'12:00' AND substr(NEW.local_end,12,5)>'09:00';
  SELECT RAISE(ABORT,'office_room_conflict') WHERE EXISTS(
    SELECT 1 FROM crm_office_bookings b WHERE b.state IN ('pending','confirmed')
    AND b.room=NEW.room AND b.start_at<NEW.end_at AND b.end_at>NEW.start_at);
  SELECT RAISE(ABORT,'office_person_conflict') WHERE EXISTS(
    SELECT 1 FROM crm_office_bookings b, json_each(b.participants_json) p, json_each(NEW.participants_json) n
    WHERE b.state IN ('pending','confirmed') AND b.start_at<NEW.end_at AND b.end_at>NEW.start_at
    AND json_extract(p.value,'$.id')=json_extract(n.value,'$.id'));
END;
CREATE TRIGGER office_conflict_update BEFORE UPDATE ON crm_office_bookings
WHEN NEW.state IN ('pending','confirmed')
BEGIN
  SELECT RAISE(ABORT,'office_weekly_meeting') WHERE NEW.room='sofa'
    AND strftime('%w',substr(NEW.local_start,1,10))='2'
    AND substr(NEW.local_start,12,5)<'12:00' AND substr(NEW.local_end,12,5)>'09:00';
  SELECT RAISE(ABORT,'office_room_conflict') WHERE EXISTS(
    SELECT 1 FROM crm_office_bookings b WHERE b.id<>NEW.id AND b.state IN ('pending','confirmed')
    AND b.room=NEW.room AND b.start_at<NEW.end_at AND b.end_at>NEW.start_at);
  SELECT RAISE(ABORT,'office_person_conflict') WHERE EXISTS(
    SELECT 1 FROM crm_office_bookings b, json_each(b.participants_json) p, json_each(NEW.participants_json) n
    WHERE b.id<>NEW.id AND b.state IN ('pending','confirmed') AND b.start_at<NEW.end_at AND b.end_at>NEW.start_at
    AND json_extract(p.value,'$.id')=json_extract(n.value,'$.id'));
END;
