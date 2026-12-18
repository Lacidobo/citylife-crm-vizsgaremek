import {identityChanged} from './audit-logins.mjs';
import {AuditError,UUID,cookieId,helloPayload,heartbeatPayload,checkedWindow,masksFor,dayKey,popcount,dateRange,periodKey,auditConfig,deviceType} from './audit-domain.mjs';
const all=async(db,sql,...params)=>(await db.prepare(sql).bind(...params).all()).results||[];
export async function sessionFor(env,request,actor){const id=cookieId(request);if(!id)return null;return env.DB.prepare('SELECT * FROM crm_usage_sessions WHERE id=? AND user_id=? AND ended_at_ms IS NULL').bind(id,actor.id).first();}
export async function hello(env,request,actor,p,now=Date.now()){
 const input=helloPayload(p);let session=await sessionFor(env,request,actor),created=false;
 if(auditConfig(env).logins){try{if(await identityChanged(env,actor,session)){await env.DB.prepare('UPDATE crm_usage_sessions SET ended_at_ms=? WHERE id=? AND user_id=?').bind(now,session.id,actor.id).run();session=null;}}catch{console.warn('crm_audit_login_lookup_failed');}}
 if(!session){const id=crypto.randomUUID();await env.DB.prepare('INSERT INTO crm_usage_sessions(id,user_id,user_name,device_id,device_type,opened_at_ms,last_seen_ms) VALUES(?,?,?,?,?,?,?)').bind(id,actor.id,actor.name,input.deviceId,deviceType(request.headers.get('User-Agent')),now,now).run();session={id,user_id:actor.id,user_name:actor.name,device_id:input.deviceId,device_type:deviceType(request.headers.get('User-Agent')),opened_at_ms:now,last_seen_ms:now};created=true;}
 // A persistent browser ID cannot be changed underneath an existing server session.

 await env.DB.batch([
  env.DB.prepare('INSERT OR IGNORE INTO crm_usage_tabs(session_id,tab_id,last_heartbeat_ms) VALUES(?,?,?)').bind(session.id,input.tabId,now),
  env.DB.prepare('INSERT INTO crm_usage_session_days(session_id,day_key,first_seen_ms,last_seen_ms) VALUES(?,?,?,?) ON CONFLICT(session_id,day_key) DO UPDATE SET last_seen_ms=MAX(last_seen_ms,excluded.last_seen_ms)').bind(session.id,dayKey(now),now,now)
 ]);
 const tab=await env.DB.prepare('SELECT sequence FROM crm_usage_tabs WHERE session_id=? AND tab_id=?').bind(session.id,input.tabId).first();
 return {session,created,sequence:tab.sequence,config:auditConfig(env)};
}
export async function heartbeat(env,request,actor,p,now=Date.now()){
 heartbeatPayload(p);const session=await sessionFor(env,request,actor);if(!session)throw new AuditError(409,'Állítsd helyre a CRM-munkamenetet.');
 const tab=await env.DB.prepare('SELECT * FROM crm_usage_tabs WHERE session_id=? AND tab_id=?').bind(session.id,p.tabId).first();if(!tab)throw new AuditError(409,'A böngészőlapot előbb regisztrálni kell.');
 if(p.sequence<=tab.sequence)return {accepted:false,sequence:tab.sequence};
 if(now-tab.last_heartbeat_ms<1000)throw new AuditError(429,'Túl sűrű aktivitási jelzés.');
 const cfg=auditConfig(env),window=checkedWindow(tab,p,now,cfg),buckets=masksFor(actor.id,cfg.usage?window.segments:[],cfg.usage?window.open:[]);
 // Optimistic claim makes replay/concurrent submissions harmless. Bucket OR is
 // commutative: overlapping tabs/devices never double the credited seconds.
 const result=await env.DB.prepare('UPDATE crm_usage_tabs SET sequence=?,last_heartbeat_ms=?,last_interaction_ms=? WHERE session_id=? AND tab_id=? AND sequence=?').bind(p.sequence,now,window.interaction??null,session.id,p.tabId,tab.sequence).run();
 if(!result.meta.changes)return {accepted:false,sequence:p.sequence};
 const statements=buckets.map(b=>env.DB.prepare('INSERT INTO crm_usage_buckets(user_id,bucket_ms,day_key,active_mask,open_mask) VALUES(?,?,?,?,?) ON CONFLICT(user_id,bucket_ms) DO UPDATE SET active_mask=active_mask|excluded.active_mask,open_mask=open_mask|excluded.open_mask').bind(actor.id,b.bucket,b.day,b.active,b.open));
 const lastActive=p.interacted?window.interaction:null;
 statements.push(env.DB.prepare('UPDATE crm_usage_sessions SET last_seen_ms=MAX(last_seen_ms,?),last_activity_ms=CASE WHEN ? IS NULL THEN last_activity_ms ELSE MAX(COALESCE(last_activity_ms,0),?) END WHERE id=? AND user_id=?').bind(now,lastActive,lastActive,session.id,actor.id));
 for(const day of [...new Set([...buckets.map(b=>b.day),dayKey(now)])]){
  const active=buckets.filter(b=>b.day===day&&b.active);const first=active.length?Math.min(...active.map(b=>b.bucket)):null;
  const last=active.length?Math.max(...active.map(b=>b.bucket+30000)):null;
  statements.push(env.DB.prepare('INSERT INTO crm_usage_session_days(session_id,day_key,first_seen_ms,last_seen_ms,first_activity_ms,last_activity_ms) VALUES(?,?,?,?,?,?) ON CONFLICT(session_id,day_key) DO UPDATE SET last_seen_ms=MAX(last_seen_ms,excluded.last_seen_ms),first_activity_ms=CASE WHEN excluded.first_activity_ms IS NULL THEN first_activity_ms ELSE MIN(COALESCE(first_activity_ms,excluded.first_activity_ms),excluded.first_activity_ms) END,last_activity_ms=CASE WHEN excluded.last_activity_ms IS NULL THEN last_activity_ms ELSE MAX(COALESCE(last_activity_ms,excluded.last_activity_ms),excluded.last_activity_ms) END').bind(session.id,day,now,now,first,last));
 }
 await env.DB.batch(statements);return {accepted:true,sequence:p.sequence,activeSeconds:buckets.reduce((n,b)=>n+popcount(b.active),0)};
}
export async function endSession(env,request,actor,now=Date.now()){const session=await sessionFor(env,request,actor);if(session)await env.DB.prepare('UPDATE crm_usage_sessions SET ended_at_ms=? WHERE id=? AND user_id=? AND ended_at_ms IS NULL').bind(now,session.id,actor.id).run();return session;}
export async function activityReport(env,filters){
 const range=dateRange(filters.from,filters.to),userId=filters.userId||'',mode=['week','month'].includes(filters.mode)?filters.mode:'day';
 const [users,buckets,presence]=await Promise.all([
  all(env.DB,'SELECT id,name FROM crm_users WHERE (?=\'\' OR id=?) ORDER BY name',userId,userId),
  all(env.DB,'SELECT * FROM crm_usage_buckets WHERE day_key BETWEEN ? AND ? AND (?=\'\' OR user_id=?)',range.from,range.to,userId,userId),
  all(env.DB,'SELECT d.*,s.user_id,s.device_id FROM crm_usage_session_days d JOIN crm_usage_sessions s ON s.id=d.session_id WHERE d.day_key BETWEEN ? AND ? AND (?=\'\' OR s.user_id=?)',range.from,range.to,userId,userId)
 ]);
 const map=new Map();for(const day of range.days)for(const user of users){const period=periodKey(day,mode),key=user.id+':'+period;if(!map.has(key))map.set(key,{userId:user.id,name:user.name,period,firstActivity:null,lastActivity:null,activeSeconds:0,openSeconds:0,sessionIds:new Set(),deviceIds:new Set()});}
 for(const b of buckets){const row=map.get(b.user_id+':'+periodKey(b.day_key,mode));if(row){row.activeSeconds+=popcount(b.active_mask);row.openSeconds+=popcount(b.open_mask);if(b.active_mask){let first=0,last=29;while(!(b.active_mask&(1<<first)))first++;while(!(b.active_mask&(1<<last)))last--;row.firstActivity=Math.min(row.firstActivity??Infinity,b.bucket_ms+first*1000);row.lastActivity=Math.max(row.lastActivity??0,b.bucket_ms+(last+1)*1000);}}}
 for(const p of presence){const row=map.get(p.user_id+':'+periodKey(p.day_key,mode));if(row){row.sessionIds.add(p.session_id);row.deviceIds.add(p.device_id);}}
 return {rows:[...map.values()].map(({sessionIds,deviceIds,...r})=>({...r,sessions:sessionIds.size,devices:deviceIds.size})),users,from:range.from,to:range.to,mode,timezone:'Europe/Budapest'};
}
