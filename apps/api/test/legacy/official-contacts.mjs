// TESZT-HELYETTESÍTŐ: a telepített modul kódba égetett, valódi munkatársi telefonszámokat tartalmaz,
// ezeket nem tesszük a repóba. Szerkezete azonos, a számok kitaláltak.
const phones = new Map([['szilagyi-laszlo', '+36 1 000 0001'], ['feher-aniko', '+36 1 000 0002']]);
export function officialContact(user) {
 const phone = phones.get(user?.id);
 if (!phone) throw Object.assign(new Error('A felelőshöz nincs hivatalos kapcsolattartói telefonszám beállítva. Kérd az adminisztrátor segítségét.'), {status:409, code:'CONTACT_PHONE_UNCONFIGURED'});
 return {name:String(user.name ?? '').trim(), email:String(user.email ?? '').trim(), phone};
}
