# Hivatalos telefonszámok (crm_users.official_phone)

Az ajánlat-PDF-ek (fantom, Fresh Meat) és a Gmail-aláírás a munkatárs hivatalos telefonszámát használják. A szám nincs az SQL-mentésekben, ezért ezzel az eszközzel kell betölteni. A számok **nem kerülhetnek a repóba**: a bemenet és a kimenet a `backups/` mappába (gitignore) menjen.

```sh
# 1) CSV-ből: soronként `azonosító_vagy_email;telefon`
node tools/official-phones/make-sql.mjs backups/telefonok.csv > backups/official-phones.sql

# 2) vagy a régi rendszer forrásából (a két kódba írt szám)
node tools/official-phones/make-sql.mjs --from-legacy ~/Downloads/City-Life-CRM-cloudflare-fresh-meat-3-source > backups/official-phones.sql

# alapból csak az üres mezőt tölti ki; `--overwrite` mindent felülír
wrangler d1 execute <adatbázis> --remote --file=backups/official-phones.sql
```

Az eszköz a számokat nem írja ki, csak a darabszámot. Teszt: `node --test tools/official-phones/lib.test.mjs`.
