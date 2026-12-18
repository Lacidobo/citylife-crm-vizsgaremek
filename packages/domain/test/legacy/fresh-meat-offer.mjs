import {officialContact} from './official-contacts.mjs';
import {FreshError,positive,roomSummary,types,numberValue} from './fresh-meat-domain.mjs';

const text=value=>typeof value==='string'&&!/^(null|undefined|nan)$/i.test(value.trim())?value.trim():'';
const number=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0?value:null;
const offerNumberFormat=new Intl.NumberFormat('hu-HU',{maximumFractionDigits:20});
const formatted=value=>number(value)===null?'':offerNumberFormat.format(value).replace(/[\u00a0\u202f]/g,' ');

// Explicit customer projection: never spread stored property JSON into the offer.
export function freshCustomerOffer(p,id,manager,photo){
 const amount=number(p.price),price=amount===null?'':formatted(amount*(p.priceUnit==='million'?1000000:1))+' Ft';
 return {
  offerCode:'FM-'+String(positive(id)).padStart(4,'0'),city:text(p.city),district:text(p.district),
  // Fresh Meat address is a full/internal address, not Fantom's curated addressPartial.
  addressPartial:'',propertyType:text(p.propertyType),transactionType:p.transaction==='rent'?'rent':'sale',
  price,area:formatted(p.area),roomCount:formatted(roomSummary(p).total),lotArea:formatted(p.plotArea),
  floor:text(p.floor),lift:p.features?.elevator==='yes'?'Van':p.features?.elevator==='no'?'Nincs':'',
  // Boolean balcony has no area; do not invent square metres.
  balconyTerrace:p.features?.balcony==='yes'?'Van':p.features?.balcony==='no'?'Nincs':'',garageParking:p.features?.parking==='yes'?'Van':p.features?.parking==='no'?'Nincs':'',
  condition:text(p.condition),heating:'',description:text(p.description).slice(0,700),
  imageUrl:photo?'/api/fresh-meat/photo/'+photo.id:'',
  contact:officialContact(manager),
 };
}

export async function freshOffer(env,viewer,id){
 positive(id);
 const row=await env.DB.prepare('SELECT id,owner_id,status,data_json FROM crm_fresh_properties WHERE id=?').bind(id).first();
 if(!row)throw new FreshError(404,'Az ingatlan nem található.');
 // Pairing read grants and canViewAll must never grant PDF access.
 if(row.owner_id!==viewer.id)throw new FreshError(403,'Csak saját Fresh Meat ingatlanhoz készíthető PDF.');
 if(!['draft','active'].includes(row.status))throw new FreshError(409,'PDF csak mentett piszkozathoz vagy aktív ingatlanhoz készíthető.');
 const property=validateOfferMinimum(JSON.parse(row.data_json));
 const manager=await env.DB.prepare('SELECT id,name,email FROM crm_users WHERE id=? AND active=1').bind(row.owner_id).first();
 if(!manager)throw new FreshError(409,'Az ingatlanfelelős nem aktív.');
 try{officialContact(manager);}catch(error){throw Object.assign(new FreshError(error.status,error.message),{code:error.code});}
 const photo=env.FRESH_MEAT_PHOTOS?await env.DB.prepare('SELECT id FROM crm_fresh_photos WHERE property_id=? ORDER BY created_at,rowid LIMIT 1').bind(id).first():null;
 return {offer:freshCustomerOffer(property,row.id,manager,photo)};
}

// Only these four property fields are mandatory. Never validate optional draft fields here.
export function validateOfferMinimum(p){
 if(!p||typeof p!=='object'||Array.isArray(p))p={};
 const missing=[];
 if(typeof p.propertyType!=='string'||!types.includes(p.propertyType.trim()))missing.push('Ingatlantípus');
 if(typeof p.city!=='string'||!p.city.trim()||p.city.trim().length>120||/^(null|undefined|nan)$/i.test(p.city.trim()))missing.push('Település');
 const price=numberValue(p.price),area=numberValue(p.area);
 const priceUnit=p.priceUnit||(p.transaction==='rent'?'huf':'million');
 if(price===null||price<=0||price>1e12||!['million','huf'].includes(priceUnit))missing.push('Irányár');
 if(area===null||area<=0||area>1e12)missing.push('Alapterület');
 if(missing.length)throw Object.assign(new FreshError(422,'Hiányzó vagy érvénytelen kötelező adat: '+missing.join(', ')+'.'),{fields:missing});
 return {...p,propertyType:p.propertyType.trim(),city:p.city.trim(),price,priceUnit,area};
}
