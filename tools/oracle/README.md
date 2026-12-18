# Oracle-összehasonlítás: régi Worker vs. új API

A régi (telepített) Worker helyben futtatva a viselkedés mérvadó forrása. Ugyanazt a kérés-sorozatot
küldjük mindkettőnek, és a válaszok (státusz + maszkolt, kulcs-rendezett törzs) egyezését várjuk.

1. Régi Worker: `wrangler init --from-dash citylifecrm` (csak olvas), majd `wrangler.jsonc`-ban
   `CRM_DEPLOYMENT_KIND=local-synthetic`, helyi D1/R2. **Éles adatot soha nem töltünk be**: a séma
   `packages/db/migrations/*.sql`, a felhasználók szintetikusak (lásd `compare.mjs` fejléke).
2. Új API: `wrangler dev --var CRM_AUTH_MODE:synthetic` ugyanazzal a sémával és felhasználókkal.
3. `node tools/oracle/compare.mjs <régi-url> <új-url>` (`VERBOSE=1`: részletes eltérések).

## Ismert, szándékos eltérések (2026-10-27)

- `GET/POST /api/admin/users` `updatedAt`: a régi a ChatGPT-fiókhoz köti a felhasználót az első belépéskor
  (és frissíti az időbélyeget). Az új Access-alapú, nincs ilyen kötés. (58/60 lépés azonos.)
