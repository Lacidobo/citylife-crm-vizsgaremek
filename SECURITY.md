# Biztonsági szabályzat

## Hiba bejelentése

Biztonsági hibát **ne** nyilvános issue-ban jelezz. Használd a GitHub
[privát sebezhetőség-bejelentését](https://github.com/Lacidobo/citylife-crm-vizsgaremek/security/advisories/new).

Kérlek, írd le:
- az érintett végpontot vagy fájlt,
- a reprodukálás lépéseit,
- a lehetséges hatást.

## Támogatott verziók

| Verzió | Támogatott |
| ------ | ---------- |
| 1.x    | ✅         |

## A rendszer védelmei röviden

- Hitelesítés Cloudflare Access JWT-vel (aláírás, kiállító, célközönség, lejárat), fail-closed.
- Szerepkör- és láthatóság-alapú jogosultság minden lekérdezésnél.
- CSRF-védelem a módosító kéréseken.
- Titkok csak `wrangler secret`-ként; a repóban csak a nevük szerepel.
