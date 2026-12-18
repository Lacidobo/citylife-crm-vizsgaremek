# Céges feladói e-mail

- Adminisztráció → Munkatársak → Új munkatárs / Szerkesztés: „Céges feladói e-mail”.
- Csak admin írhatja, saját adminfiókjánál is; a belépési cím változatlan.
- Tárolás: `crm_users.sender_email`, üres alapértékkel (0007 migráció).
- Bemenet: üres vagy legfeljebb 254 karakteres `@city-life.hu` cím; trim és kisbetűsítés.
  Hibás cím 400, nem admin 403; kihagyott mező módosításkor változatlan marad.
- Az új cím elsőbbséget élvez a régi szerveroldali térképpel szemben.
  Üres mezőnél a korábbi térkép / céges CRM-belépési cím marad az alapértelmezés.
- A változás az adminnaplóba kerül; a következő kérésben már érvényes.
- Az ajánlat előkészítése és küldése szerveroldalról veszi a címet.
  A levél From és Reply-To fejléce ugyanaz; a kliens nem írhatja felül.
- A Gmail szolgáltatásfiók és a Workspace delegálás továbbra is szükséges a küldéshez.

Üzembe helyezéskor a 0007 migrációt az API frissítése előtt kell alkalmazni.
Az éles postafiókcímek nem kerülnek a repóba.
