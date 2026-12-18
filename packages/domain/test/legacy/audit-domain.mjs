export const BOSS_ID = 'szilagyi-laszlo';
export const COOKIE = 'crm_usage_session';
export const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export class AuditError extends Error { constructor(status,message){super(message);this.status=status;} }
export function auditConfig(env){
  try { const raw=JSON.parse(env.CRM_AUDIT_CONFIG||'{}');
    const idle=Number(raw.idleSeconds);
    return {enabled:raw.enabled===true,usage:raw.usage!==false,logins:raw.logins===true,actions:raw.actions===true,
      idleMs:Number.isInteger(idle)&&idle>=60&&idle<=600?idle*1000:180000,heartbeatMs:15000};
  } catch {return {enabled:false,usage:false,logins:false,actions:false,idleMs:180000,heartbeatMs:15000};}
}
export function requireEnabled(env){const cfg=auditConfig(env);if(!cfg.enabled)throw new AuditError(404,'A naplózás nincs bekapcsolva.');return cfg;}
export function requireBoss(actor){if(actor?.id!==BOSS_ID)throw new AuditError(403,'A kimutatás kizárólag BOSS részére elérhető.');}
export function dayKey(ms){return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Budapest',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ms));}
export function dateKey(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(Date.parse(value+'T00:00:00Z'))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value)throw new AuditError(400,'Hibás dátum.');return value;}
export function dateRange(from,to){dateKey(from);dateKey(to);const length=(Date.parse(to)-Date.parse(from))/86400000+1;if(length<1||length>93)throw new AuditError(400,'Legfeljebb 93 napos dátumtartomány választható.');return {from,to,days:Array.from({length},(_,i)=>new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10))};}
export function periodKey(day,mode){if(mode==='month')return day.slice(0,7);if(mode==='week'){const d=new Date(day+'T00:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));return d.toISOString().slice(0,10);}return day;}
export function popcount(mask){let n=mask>>>0,count=0;while(n){n&=n-1;count++;}return count;}
export function deviceType(agent){const ua=String(agent||'');if(/iPhone/.test(ua))return 'iPhone';if(/iPad/.test(ua))return 'iPad';if(/Android/.test(ua))return 'Android';if(/Macintosh|Mac OS/.test(ua))return 'Mac';if(/Windows/.test(ua))return 'Windows';return 'Egyéb';}
export function sessionCookie(id,secure=true,clear=false){return `${COOKIE}=${clear?'':id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${clear?0:7776000}${secure?'; Secure':''}`;}
export function cookieId(request){const matches=(request.headers.get('Cookie')||'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(COOKIE+'='));if(matches.length!==1)return null;const id=matches[0].slice(COOKIE.length+1);return UUID.test(id)?id:null;}
export function helloPayload(p){if(!p||!UUID.test(p.deviceId)||!UUID.test(p.tabId))throw new AuditError(400,'Hibás munkamenet-azonosító.');return {deviceId:p.deviceId,tabId:p.tabId};}
export function heartbeatPayload(p){
 if(!p||!UUID.test(p.tabId)||!Number.isSafeInteger(p.sequence)||p.sequence<1||p.sequence>2147483647||typeof p.visible!=='boolean'||typeof p.focused!=='boolean'||typeof p.interacted!=='boolean')throw new AuditError(400,'Hibás aktivitási jelzés.');
 if(!Array.isArray(p.segments)||p.segments.length>8)throw new AuditError(400,'Túl sok aktivitási intervallum.');
 for(const segment of p.segments){if(!segment||!Number.isInteger(segment.startAgeMs)||!Number.isInteger(segment.endAgeMs)||segment.startAgeMs<0||segment.startAgeMs>30000||segment.endAgeMs<0||segment.endAgeMs>=segment.startAgeMs)throw new AuditError(400,'Hibás időintervallum.');}
 if(p.interacted&&(!Number.isInteger(p.interactionAgeMs)||p.interactionAgeMs<0||p.interactionAgeMs>600000))throw new AuditError(400,'Hibás interakciós idő.');
 return p;
}
export function checkedWindow(tab,p,now,cfg){
 const gap=now-tab.last_heartbeat_ms;
 const fresh=gap>0&&gap<=45000;
 let interaction=tab.last_interaction_ms;
 if(p.interacted)interaction=Math.max(interaction||0,now-Math.min(p.interactionAgeMs,cfg.idleMs));
 const start=Math.max(tab.last_heartbeat_ms-(tab.sequence>0?2000:0),now-30000);
 // A late callback after sleep/network suspension gets no retroactive credit.
 const permissions=[];
 if(tab.last_interaction_ms!==null&&tab.last_interaction_ms!==undefined)permissions.push({start:tab.last_interaction_ms,end:tab.last_interaction_ms+cfg.idleMs});
 if(p.interacted)permissions.push({start:now-Math.min(p.interactionAgeMs,cfg.idleMs),end:now-Math.min(p.interactionAgeMs,cfg.idleMs)+cfg.idleMs});
 const eligible=fresh&&p.visible&&p.focused;
 const segments=eligible?p.segments.flatMap(s=>permissions.map(permission=>({start:Math.max(start,now-s.startAgeMs,permission.start),end:Math.min(now-s.endAgeMs,permission.end)}))).filter(s=>s.end>s.start):[];
 return {segments,open:fresh?[{start:Math.max(tab.last_heartbeat_ms,now-30000),end:now}]:[],interaction,gap};
}
export function masksFor(userId,active,open){
 const map=new Map();
 function fill(segments,key){for(const segment of segments){for(let second=Math.round(segment.start/1000);second<Math.round(segment.end/1000);second++){const bucket=Math.floor(second/30)*30000;if(!map.has(bucket))map.set(bucket,{userId,bucket,day:dayKey(bucket),active:0,open:0});const row=map.get(bucket);row[key]|=1<<(second%30);}}}
 fill(active,'active');fill(open,'open');return [...map.values()];
}
export function csvCell(value){let text=String(value??'');if(/^[\s]*[=+@-]/.test(text))text="'"+text;return '"'+text.replaceAll('"','""')+'"';}
export function hhmm(seconds){return String(Math.floor(seconds/3600)).padStart(2,'0')+':'+String(Math.floor(seconds/60)%60).padStart(2,'0');}
