-- Extend the existing inbox; never delete historical notifications.
ALTER TABLE crm_notifications ADD COLUMN resolved_at TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_notifications ADD COLUMN source_type TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_notifications ADD COLUMN source_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_notifications ADD COLUMN source_version TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_notifications ADD COLUMN requires_response INTEGER NOT NULL DEFAULT 0;
ALTER TABLE crm_notifications ADD COLUMN event_at TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_notification_preferences ADD COLUMN snoozed_until TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_office_bookings ADD COLUMN last_actor_id TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_office_bookings ADD COLUMN last_action TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX idx_notification_source_once ON crm_notifications(user_id,source_type,source_id,source_version)
  WHERE source_type<>'';
CREATE INDEX idx_notifications_attention ON crm_notifications(user_id,resolved_at,id);
-- Legacy office messages remain in history; current pending invitations are backfilled below.
UPDATE crm_notifications SET resolved_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE kind='office_booking';
CREATE TRIGGER notification_office_create AFTER INSERT ON crm_office_bookings BEGIN
INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,actor_id,actor_name,dedupe_key,source_type,source_id,source_version,requires_response,event_at,created_at)
 SELECT u.id,'office_booking','Új irodai időpontkérés',
 NEW.topic || ' · ' || NEW.local_start || ' · ' || CASE NEW.room WHEN 'sofa' THEN 'Kanapé' ELSE 'Tárgyaló' END || ' · ' || (SELECT group_concat(json_extract(value,'$.name'), ', ') FROM json_each(NEW.participants_json)),
 '/irodafoglalas?booking=' || NEW.id,NEW.last_actor_id,COALESCE((SELECT name FROM crm_users WHERE id=NEW.last_actor_id),''),
 'office:' || NEW.id || ':' || NEW.revision || ':' || u.id,
 'office_invite',NEW.id,CAST(NEW.revision AS TEXT),CASE WHEN NEW.kind='shared' AND NEW.state='pending' AND u.id<>NEW.organizer_id THEN 1 ELSE 0 END,NEW.start_at,NEW.updated_at
 FROM crm_users u WHERE u.active=1 AND EXISTS(SELECT 1 FROM json_each(NEW.participants_json) p WHERE json_extract(p.value,'$.id')=u.id) AND u.id<>NEW.last_actor_id;
END;
CREATE TRIGGER notification_office_change AFTER UPDATE ON crm_office_bookings WHEN NEW.last_action<>'update' BEGIN
 UPDATE crm_notifications SET resolved_at=NEW.updated_at WHERE source_id=NEW.id AND source_type IN ('office_update','office_today') AND resolved_at='';
 UPDATE crm_notifications SET resolved_at=NEW.updated_at WHERE source_id=NEW.id AND source_type IN ('office_invite','office_today') AND resolved_at=''
 AND (NEW.state IN ('cancelled','declined') OR NEW.start_at<>OLD.start_at OR NEW.end_at<>OLD.end_at
 OR NEW.room<>OLD.room OR NEW.topic<>OLD.topic OR NEW.participants_json<>OLD.participants_json
 OR NOT EXISTS(SELECT 1 FROM json_each(NEW.participants_json) p WHERE json_extract(p.value,'$.id')=user_id)
 OR (requires_response=1 AND COALESCE(json_extract(NEW.responses_json,'$.' || user_id),'pending')<>'pending'));
INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,actor_id,actor_name,dedupe_key,source_type,source_id,source_version,requires_response,event_at,created_at)
 SELECT u.id,'office_booking',CASE WHEN NEW.state='cancelled' THEN 'Irodafoglalás lemondva' WHEN NEW.state='declined' THEN 'Irodai időpont elutasítva' WHEN NEW.proposals_json<>OLD.proposals_json THEN 'Másik irodai időpontot javasoltak' ELSE 'Irodai időpont elfogadása' END,
 NEW.topic || ' · ' || NEW.local_start || ' · ' || CASE NEW.room WHEN 'sofa' THEN 'Kanapé' ELSE 'Tárgyaló' END || ' · ' || (SELECT group_concat(json_extract(value,'$.name'), ', ') FROM json_each(NEW.participants_json)),
 '/irodafoglalas?booking=' || NEW.id,NEW.last_actor_id,COALESCE((SELECT name FROM crm_users WHERE id=NEW.last_actor_id),''),
 'office:' || NEW.id || ':' || NEW.revision || ':' || u.id,
 'office_update',NEW.id,CAST(NEW.revision AS TEXT),0,NEW.start_at,NEW.updated_at
 FROM crm_users u WHERE u.active=1 AND NOT (NEW.start_at<>OLD.start_at OR NEW.end_at<>OLD.end_at OR NEW.room<>OLD.room OR NEW.topic<>OLD.topic OR NEW.participants_json<>OLD.participants_json OR NEW.customer_name<>OLD.customer_name OR (NEW.responses_json<>OLD.responses_json AND NEW.last_actor_id=NEW.organizer_id)) AND EXISTS(SELECT 1 FROM json_each(NEW.participants_json) p WHERE json_extract(p.value,'$.id')=u.id) AND u.id<>NEW.last_actor_id AND (NEW.state IN ('cancelled','declined') OR u.id=NEW.organizer_id OR json_extract(NEW.responses_json,'$.' || u.id)='accepted') AND (NEW.proposals_json=OLD.proposals_json OR u.id=NEW.organizer_id);
END;
CREATE TRIGGER notification_office_edit AFTER UPDATE OF room,kind,local_start,local_end,topic,participants_json ON crm_office_bookings BEGIN
 UPDATE crm_notifications SET resolved_at=NEW.updated_at WHERE source_id=NEW.id AND source_type IN ('office_invite','office_today') AND resolved_at='' AND source_version<>CAST(NEW.revision AS TEXT);
 UPDATE crm_notifications SET resolved_at=NEW.updated_at WHERE source_id=NEW.id AND source_type='office_update' AND resolved_at='';
INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,actor_id,actor_name,dedupe_key,source_type,source_id,source_version,requires_response,event_at,created_at)
 SELECT u.id,'office_booking','Irodai időpont módosult – új elfogadás szükséges',
 NEW.topic || ' · ' || NEW.local_start || ' · ' || CASE NEW.room WHEN 'sofa' THEN 'Kanapé' ELSE 'Tárgyaló' END || ' · ' || (SELECT group_concat(json_extract(value,'$.name'), ', ') FROM json_each(NEW.participants_json)),
 '/irodafoglalas?booking=' || NEW.id,NEW.last_actor_id,COALESCE((SELECT name FROM crm_users WHERE id=NEW.last_actor_id),''),
 'office:' || NEW.id || ':' || NEW.revision || ':' || u.id,
 'office_invite',NEW.id,CAST(NEW.revision AS TEXT),CASE WHEN NEW.kind='shared' AND NEW.state='pending' AND u.id<>NEW.organizer_id THEN 1 ELSE 0 END,NEW.start_at,NEW.updated_at
 FROM crm_users u WHERE u.active=1 AND EXISTS(SELECT 1 FROM json_each(NEW.participants_json) p WHERE json_extract(p.value,'$.id')=u.id) AND u.id<>NEW.last_actor_id;
END;
INSERT OR IGNORE INTO crm_notifications(user_id,kind,title,body,url,actor_id,actor_name,dedupe_key,source_type,source_id,source_version,requires_response,event_at,created_at)
 SELECT u.id,'office_booking','Új irodai időpontkérés',
 b.topic || ' · ' || b.local_start || ' · ' || CASE b.room WHEN 'sofa' THEN 'Kanapé' ELSE 'Tárgyaló' END || ' · ' || (SELECT group_concat(json_extract(value,'$.name'), ', ') FROM json_each(b.participants_json)),
 '/irodafoglalas?booking=' || b.id,b.last_actor_id,COALESCE((SELECT name FROM crm_users WHERE id=b.last_actor_id),''),
 'office:' || b.id || ':' || b.revision || ':' || u.id,
 'office_invite',b.id,CAST(b.revision AS TEXT),CASE WHEN b.kind='shared' AND b.state='pending' AND u.id<>b.organizer_id THEN 1 ELSE 0 END,b.start_at,b.updated_at
 FROM crm_office_bookings b CROSS JOIN crm_users u WHERE u.active=1 AND EXISTS(SELECT 1 FROM json_each(b.participants_json) p WHERE json_extract(p.value,'$.id')=u.id) AND u.id<>b.organizer_id AND b.kind='shared' AND b.state='pending' AND json_extract(b.responses_json,'$.' || u.id)='pending' AND b.start_at>strftime('%Y-%m-%dT%H:%M:%fZ','now');
