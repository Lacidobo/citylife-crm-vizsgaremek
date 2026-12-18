# Változásnapló

A formátum a [Keep a Changelog](https://keepachangelog.com/hu/1.1.0/) ajánlását, a verziózás a
[Semantic Versioning](https://semver.org/lang/hu/) szabályait követi.

## [1.0.0] – 2026-12-18

Az első, vizsgára beadott verzió.

### Hozzáadva

- Ügyfélkezelés: vevő és eladó ügyfelek, állapotgép, szerkeszthető előzmények, duplikátumszűrés,
  ügyfélmegosztás, vCard-mentés.
- Ingatlanpárosítás, ajánlat PDF-ben és e-mailben.
- Megtekintési nyilatkozat többoldalas PDF-fel és érintőképernyős aláírással.
- Feladatok, havi és heti naptár, Google- és Apple-naptár export, irodafoglalás ütközésvizsgálattal.
- Értesítési központ, Web Push, ütemezett emlékeztetők.
- Szerepkörök (`admin`, `sales`), vezetői nézet, funkciókapcsolók, audit és aktivitásmérés.
- Partnerek és lakásprojektek.
- Bemutató seed (`pnpm db:seed`) és egykattintásos helyi belépés (`/auth/dev-login`).
- Felhasználói és fejlesztői dokumentáció, képernyőképek, architektúra- és adatmodell-diagramok.
- 1068 automata teszt, GitHub Actions CI.

### Biztonság

- Cloudflare Access JWT-ellenőrzés (fail-closed), CSRF-védelem, titkok csak `wrangler secret`-ként.
- Minden személyes adat kitalált adatra cserélve.

[1.0.0]: https://github.com/Lacidobo/citylife-crm-vizsgaremek/releases/tag/v1.0.0
