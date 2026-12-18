import {ViewingError} from './viewing-sms-domain.mjs';
export const defaultTemplates=[
  ['callback','Visszahívás'],['phone','Telefonos egyeztetés'],['meeting','Találkozó'],['errand','Ügyintézés'],['documents','Dokumentumok egyeztetése'],['deadline','Határidő'],['personal','Magánprogram'],['requirements','Igény pontosítása'],['offer','Ajánlat utáni egyeztetés'],['properties','Új ingatlanok átbeszélése'],['contract','Szerződés egyeztetése']
].map(([id,name])=>({id:'builtin-'+id,name,suffix:name,durationMinutes:30,reminders:[60,30],builtin:true}));
export function calendarOptions(input){
 const durationMinutes=Number(input.durationMinutes??30);
 if(!Number.isInteger(durationMinutes)||durationMinutes<15||durationMinutes>1440||durationMinutes%15!==0)throw new ViewingError(400,'Az időtartam 15 és 1440 perc között, 15 perces lépésekben adható meg.');
 const reminders=input.reminders??[60,30];
 if(!Array.isArray(reminders)||reminders.length>2||reminders.some(v=>typeof v!=='number'||!Number.isInteger(v)||v<0||v>10080||v%15!==0))throw new ViewingError(400,'Legfeljebb két, 15 perces lépésekben megadott emlékeztető használható (0–10080 perc).');
 return {durationMinutes,reminders:[...new Set(reminders)].sort((a,b)=>b-a)};
}
async function read(env,userId){
 const row=await env.DB.prepare('SELECT templates,preferences,usage,revision FROM crm_calendar_settings WHERE user_id=?').bind(userId).first();
 return row?{templates:JSON.parse(row.templates),preferences:JSON.parse(row.preferences),usage:JSON.parse(row.usage),revision:row.revision}:{templates:[],preferences:{durationMinutes:30,reminders:[60,30]},usage:{},revision:0};
}
async function mutate(env,userId,change){
 for(let attempt=0;attempt<3;attempt++){
  const state=await read(env,userId);change(state);
  const result=await env.DB.prepare(`INSERT INTO crm_calendar_settings(user_id,templates,preferences,usage,revision,updated_at) VALUES(?,?,?,?,1,?) ON CONFLICT(user_id) DO UPDATE SET templates=excluded.templates,preferences=excluded.preferences,usage=excluded.usage,revision=crm_calendar_settings.revision+1,updated_at=excluded.updated_at WHERE crm_calendar_settings.revision=?`).bind(userId,JSON.stringify(state.templates),JSON.stringify(state.preferences),JSON.stringify(state.usage),new Date().toISOString(),state.revision).run();
  if(result.meta?.changes)return;
 }
 throw new ViewingError(409,'A sablonok közben megváltoztak. Próbáld újra.');
}
export async function calendarSettings(env,userId){
 const state=await read(env,userId);
 const templates=[...defaultTemplates,...state.templates].map(t=>({...t,uses:state.usage[t.id]?.count||0,lastUsed:state.usage[t.id]?.at||''}));
 templates.sort((a,b)=>b.uses-a.uses||b.lastUsed.localeCompare(a.lastUsed));
 return {templates,preferences:{durationMinutes:30,reminders:[60,30],...state.preferences}};
}
export async function calendarTemplateAction(env,userId,input){
 if(input.action==='save'){
  const name=typeof input.name==='string'?input.name.trim():'',suffix=typeof input.suffix==='string'?input.suffix.trim():'';
  if(!name||name.length>80||!suffix||suffix.length>400)throw new ViewingError(400,'A sablon neve 1–80, szövege 1–400 karakter lehet.');
  const id=input.id||crypto.randomUUID();if(typeof id!=='string'||!/^[a-f0-9-]{36}$/i.test(id))throw new ViewingError(400,'Érvénytelen sablonazonosító.');
  const options=calendarOptions(input);
  await mutate(env,userId,state=>{const existing=state.templates.findIndex(t=>t.id===id);if(existing<0&&state.templates.length>=50)throw new ViewingError(400,'Legfeljebb 50 saját sablon menthető.');const template={id,name,suffix,...options,builtin:false};if(existing<0)state.templates.push(template);else state.templates[existing]=template;});
 }else if(input.action==='delete'){
  await mutate(env,userId,state=>{if(!state.templates.some(t=>t.id===input.id))throw new ViewingError(404,'A saját sablon nem található.');state.templates=state.templates.filter(t=>t.id!==input.id);delete state.usage[input.id];});
 }else throw new ViewingError(400,'Ismeretlen sablonművelet.');
 return calendarSettings(env,userId);
}
export async function rememberCalendar(env,userId,input){
 const options=calendarOptions(input);
 let ids;try{ids=input.templateIds?JSON.parse(input.templateIds):input.templateId?[input.templateId]:[];}catch{throw new ViewingError(400,'Hibás sablonlista.');}
 if(!Array.isArray(ids)||ids.length>100||ids.some(id=>typeof id!=='string'||id.length>80))throw new ViewingError(400,'Hibás sablonlista.');
 await mutate(env,userId,state=>{
  state.preferences=options;
  for(const id of new Set(ids))if([...defaultTemplates,...state.templates].some(t=>t.id===id)){
   const previous=state.usage[id]||{count:0};state.usage[id]={count:previous.count+1,at:new Date().toISOString()};
  }
 });
}
