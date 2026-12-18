import calendar from './nameday-data.mjs';
import {ViewingError,localMinute,normalizePhone} from './viewing-sms-domain.mjs';
import {nicknameCandidates,normalizeName} from './nameday-nicknames.mjs';

const nameIndex=new Map();
for(const [month,days]of Object.entries(calendar))for(const [day,entry]of Object.entries(days))for(const kind of ['main','other'])for(const name of entry[kind]||[]){
 if(typeof name!=='string'||!name.trim())continue;
 const key=normalizeName(name),date=month.padStart(2,'0')+'-'+day.padStart(2,'0');
 if(!nameIndex.has(key))nameIndex.set(key,{name,main:new Set(),other:new Set()});nameIndex.get(key)[kind].add(date);
}

export function validNameday(value){if(typeof value!=='string'||/^[0-9]{2}-[0-9]{2}$/.test(value)===false)return false;const date=new Date('2000-'+value+'T12:00:00Z');return Number.isFinite(date.getTime())&&date.toISOString().slice(5,10)===value;}
function groups(value){return String(value||'').replace(/\b(?:dr|ifj|id|özv)\.?\s+/gi,'').split(/[\s,;]+/).map(token=>token.trim()).filter(Boolean);}
function parts(group){return group.split(/[\-–—]/u).map(part=>part.trim()).filter(Boolean);}
function resolveToken(token){
 const nicknames=nicknameCandidates(token);
 if(nicknames.length)return {kind:'nickname',names:nicknames};
 const official=nameIndex.get(normalizeName(token));
 return official?{kind:'official',names:[official.name]}:null;
}
function scanGroups(inputGroups){
 const matches=[],ambiguous=[];
 for(const group of inputGroups)for(const token of parts(group)){
  const match=resolveToken(token);if(!match)continue;
  const item={...match,token,group};
  if(match.names.length>1)ambiguous.push(item);else matches.push(item);
 }
 return {matches,ambiguous};
}
function automaticResolution(leadName){
 const inputGroups=groups(leadName),preferred=inputGroups.length>1?inputGroups.slice(1):inputGroups;
 let scanned=scanGroups(preferred);
 if(!scanned.matches.length&&!scanned.ambiguous.length&&inputGroups.length>1)scanned=scanGroups(inputGroups.slice(0,1));
 return {groups:inputGroups,...scanned};
}
function preferredResolution(firstName){return {groups:groups(firstName),...scanGroups([firstName])};}
function entryFor(name){return name?nameIndex.get(normalizeName(name)):null;}
function datesFor(entry){return entry?[...new Set([...entry.main].sort().concat([...entry.other].sort()))]:[];}
function greetingName(inputGroups,match,prefName){
 if(prefName)return prefName;
 if(match)return match.token||'';
 return inputGroups.length>1?parts(inputGroups[1])[0]||inputGroups[0]||'':parts(inputGroups[0]||'')[0]||'';
}
function uniqueNames(items){return [...new Map(items.flatMap(item=>item.names).map(name=>[normalizeName(name),name])).values()];}

export function namedayInfo(lead,pref={}){
 const prefName=typeof pref.first_name==='string'?pref.first_name.trim():'';
 const manualMonthDay=typeof pref.month_day==='string'?pref.month_day.trim():'';
 const resolution=prefName?preferredResolution(prefName):automaticResolution(lead.name);
 const candidates=uniqueNames([...resolution.matches,...resolution.ambiguous]);
 const resolvedName=resolution.matches.length===1&&!resolution.ambiguous.length?resolution.matches[0].names[0]:'';
 const officialName=resolvedName||'';
 const entry=entryFor(officialName);
 const dates=datesFor(entry);
 const reviewRequired=!manualMonthDay&&(resolution.ambiguous.length>0||candidates.length>1);
 const reviewCandidates=reviewRequired?candidates:[];
 const match=resolution.matches[0]||resolution.ambiguous[0];
 const firstName=greetingName(resolution.groups||groups(lead.name),match,prefName);
 const monthDay=manualMonthDay||(!reviewRequired?dates[0]||'':'');
 let reviewReason='';
 if(reviewRequired){
  const source=resolution.ambiguous[0]?.token||firstName||lead.name||'A név';
  reviewReason='A(z) '+source+' több hivatalos névre utal: '+reviewCandidates.join(' vagy ')+'.';
 }
 return {firstName,greetingName:firstName,officialName,monthDay,dates,automatic:!prefName&&!manualMonthDay,manualOverride:Boolean(manualMonthDay),reviewRequired,reviewCandidates,reviewReason,enabled:pref.enabled!==0};
}

export function greetingText(firstName,viewerName){return 'Kedves '+firstName+'!\n\nBoldog névnapot kívánok! 🥂🎉\n\nÜdvözlettel:\n'+(viewerName||'City Life Ingatlan')+'\nAz Ön City Life ingatlanosa';}
async function ownLeads(env,viewer){return (await env.DB.prepare("SELECT id,name,phone,status FROM crm_leads WHERE owner_id=? ORDER BY name").bind(viewer.id).all()).results;}
async function preferences(env,viewer){return (await env.DB.prepare("SELECT p.* FROM crm_nameday_preferences p JOIN crm_leads l ON l.id=p.lead_id WHERE l.owner_id=?").bind(viewer.id).all()).results;}
export async function listNamedays(env,viewer,now=Date.now(),settings=false){
 const day=localMinute(now).slice(0,10),[leads,prefs,sent]=await Promise.all([ownLeads(env,viewer),preferences(env,viewer),env.DB.prepare("SELECT g.lead_id,g.marked_at FROM crm_nameday_greetings g JOIN crm_leads l ON l.id=g.lead_id WHERE l.owner_id=? AND g.local_day=?").bind(viewer.id,day).all()]);
 const byId=new Map(prefs.map(p=>[p.lead_id,p])),marked=new Map(sent.results.map(s=>[s.lead_id,s.marked_at]));
 const entries=leads.map(lead=>{const info=namedayInfo(lead,byId.get(lead.id));let phone='';try{phone=normalizePhone(lead.phone);}catch{}return {id:lead.id,name:lead.name,phone:lead.phone||'',recipient:phone,...info,sentAt:marked.get(lead.id)||'',text:greetingText(info.greetingName,viewer.name)};});
 const today=entries.filter(e=>e.enabled&&!e.reviewRequired&&e.monthDay===day.slice(5));
 const reviewEntries=entries.filter(e=>e.enabled&&e.reviewRequired);
 return {day,todayNames:calendar[String(Number(day.slice(5,7)))]?.[String(Number(day.slice(8)))]?.main||[],pending:today.filter(e=>!e.sentAt).length,entries:today,reviewEntries,...(settings?{customers:entries}:{})};
}
export async function namedayAction(env,viewer,input,now=Date.now()){
 const id=Number(input.leadId);if(!Number.isSafeInteger(id)||id<=0)throw new ViewingError(400,'Érvénytelen ügyfél.');
 const lead=await env.DB.prepare("SELECT id,name,phone,status FROM crm_leads WHERE id=? AND owner_id=?").bind(id,viewer.id).first();
 if(!lead)throw new ViewingError(404,'Az ügyfél nem a saját ügyfeled.');
 const stamp=new Date(now).toISOString(),day=localMinute(now).slice(0,10);
 if(input.action==='preferences'){
  if(typeof input.enabled!=='boolean'||typeof input.firstName!=='string'||input.firstName.length>80||typeof input.monthDay!=='string'||input.monthDay!==''&&!validNameday(input.monthDay))throw new ViewingError(400,'Adj meg érvényes nevet és hónap–nap dátumot.');
  await env.DB.prepare("INSERT INTO crm_nameday_preferences(lead_id,enabled,first_name,month_day,updated_by,updated_at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND owner_id=?) ON CONFLICT(lead_id) DO UPDATE SET enabled=excluded.enabled,first_name=excluded.first_name,month_day=excluded.month_day,updated_by=excluded.updated_by,updated_at=excluded.updated_at").bind(id,input.enabled?1:0,input.firstName.trim(),input.monthDay,viewer.id,stamp,id,viewer.id).run();
 }else if(input.action==='sent'||input.action==='undo'){
  if(input.day!==day)throw new ViewingError(409,'Közben megváltozott a nap. Frissítsd a névnapi listát.');
  const pref=await env.DB.prepare('SELECT * FROM crm_nameday_preferences WHERE lead_id=?').bind(id).first();const info=namedayInfo(lead,pref||{});
  if(!info.enabled||info.reviewRequired||info.monthDay!==day.slice(5))throw new ViewingError(409,'Az ügyfél ma nincs a köszöntendők között.');
  if(input.action==='sent')await env.DB.prepare("INSERT OR IGNORE INTO crm_nameday_greetings(lead_id,local_day,marked_by,marked_at) SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND owner_id=?)").bind(id,day,viewer.id,stamp,id,viewer.id).run();
  else await env.DB.prepare("DELETE FROM crm_nameday_greetings WHERE lead_id=? AND local_day=? AND EXISTS(SELECT 1 FROM crm_leads WHERE id=? AND owner_id=?)").bind(id,day,id,viewer.id).run();
 }else throw new ViewingError(400,'Ismeretlen névnapi művelet.');
 return listNamedays(env,viewer,now);
}
