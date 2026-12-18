# Közreműködési útmutató

Köszönöm, hogy segítenél! A projekt vizsgaremek, **minden jog fenntartva** (lásd [LICENSE](LICENSE)). Hibajelentést és javaslatot issue-ban szívesen fogadok; kódot csak a szerző engedélyével lehet beküldeni, és a beküldött kód jogai a szerzőre szállnak.

## Fejlesztői környezet

```sh
pnpm install
pnpm --filter @crm/api exec wrangler types
pnpm db:migrate && pnpm db:seed
pnpm dev
```

## Munkafolyamat

1. Nyiss egy issue-t a hibáról vagy az ötletről.
2. Készíts külön branchet: `feat/<rovid-leiras>` vagy `fix/<rovid-leiras>`.
3. Új modulnál előbb a specifikáció (`docs/spec/`), aztán az implementáció és a teszt.
4. Push előtt futtasd le: `pnpm lint && pnpm typecheck && pnpm test`.
5. Nyiss pull requestet a sablon kitöltésével; a CI-nak zöldnek kell lennie.

## Kódolási szabályok

- TypeScript `strict` módban; formázás és lint: Biome (`pnpm format`).
- Az üzleti szabály a `packages/domain`-be kerül (tiszta függvény, I/O nélkül), a route csak
  validál és szolgáltatást hív.
- Adatbázis-változás mindig **új** migráció; meglévő migrációt nem szerkesztünk.
- Felhasználónak szóló szöveg és hibaüzenet magyarul.
- Valódi személyes adat (export, mentés, éles azonosító) **soha** nem kerül a repóba.

## Commitüzenetek

Rövid, felszólító módú első sor, pl. `Feladat határideje a következő munkanapra kerüljön`.
