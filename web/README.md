# Web (Cloudflare Worker `recepty-web`)

Webová verzia správcu receptov: React aplikácia (Vite) a jeden Cloudflare Worker
`recepty-web` (Hono), ktorý servíruje statické súbory a API na `/api/*`.
Pre Java vývojára: Worker je niečo ako serverless REST služba, D1 je SQLite
ako služba (účty, sessions, recepty, kategórie), KV je distribuovaná mapa
(fotky receptov) a service binding `EXTRACT` je priame volanie služby
`recepty-extract` (pozri `server/README.md`) bez verejného internetu.

Všetko beží na bezplatnom pláne Cloudflare bez platobnej karty (žiadne R2,
žiadny Workers Paid). Všetky príkazy sa spúšťajú z koreňa repozitára s
prepínačom `-w web`, alebo z priečinka `web/` bez neho.

Node.js nie je v PATH, preto v PowerShelli najprv:

```powershell
$env:Path = "C:\Program Files\nodejs;" + $env:Path
```

Príkazy `npm` a `npx` píšeme ako `npm.cmd` a `npx.cmd` (PowerShell by inak
spustil `npm.ps1`/`npx.ps1`, ktoré predvolené nastavenie Windows blokuje).

## Predpoklady

- Node.js (pozri `INSTALLED.md` v koreni repozitára) a `npm.cmd install` v koreni.
- Bezplatný účet na Cloudflare.
- Nasadený (alebo lokálne bežiaci) `recepty-extract` z `server/`, ak chceš AI import.
- Google účet pre OAuth klienta (krok K2) a pre prihlásenie správcu.

## Lokálny vývoj

1. Vytvor `web/.dev.vars` z príkladu (súbor je v `.gitignore`):

   ```powershell
   Copy-Item web\.dev.vars.example web\.dev.vars
   ```

   Doplň `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` a `EXTRACT_APP_TOKEN`
   (rovnaký ako `APP_TOKEN` v `server/.dev.vars`). Pre lokálnu skúšku môžeš
   do `.dev.vars` pridať aj `ADMIN_EMAIL=tvoj@gmail.com`, ktorý prebije hodnotu
   z `wrangler.toml`. Bez skutočných Google kľúčov funguje registrácia a
   prihlásenie heslom, nefunguje prihlásenie cez Google.

2. Vytvor lokálnu databázu (použije sa lokálna D1 v `web/.wrangler/`):

   ```powershell
   npm.cmd run db:migrate:local -w web
   ```

3. Spusti vývojový server:

   ```powershell
   npm.cmd run dev -w web
   ```

   Aplikácia beží na `http://localhost:5173` (Vite spolu s Workerom, lokálnou D1
   a KV).

4. AI import: lokálny `recepty-web` volá `recepty-extract` cez service binding,
   a ten funguje lokálne len vtedy, keď **súbežne** beží aj lokálny vývojový
   server služby `recepty-extract`. V druhom okne PowerShellu:

   ```powershell
   npm.cmd run dev -w server
   ```

   (alebo `npx.cmd wrangler dev` v `server/`). Bez neho import v lokálnej
   verzii skončí chybou; zvyšok aplikácie funguje.

Testy: `npm.cmd test -w web`, kontrola typov: `npm.cmd run typecheck -w web`,
zostavenie: `npm.cmd run build -w web`.

## Kroky, ktoré robíš sám (K1 až K5)

### K1: D1 a KV

```powershell
cd web
npx.cmd wrangler login
npx.cmd wrangler d1 create recepty-web
npx.cmd wrangler kv namespace create IMAGES
```

Vypísané `database_id` a `id` zapíš do `web/wrangler.toml` namiesto nulových
zástupných hodnôt. Súbor `wrangler.toml` s týmito id sa môže commitnúť (nie sú
tajné). Prihlasovacie priečinky Wrangleru sú už zapísané v `INSTALLED.md`.

### K2: Google Cloud (prihlásenie cez Google)

1. V Google Cloud Console vytvor projekt.
2. OAuth consent screen: typ *External*, rozsahy `openid`, `email`, `profile`,
   stav publikovania *In production* (nie *Testing*, inak sa tokeny po 7 dňoch
   zneplatnia a prihlásiť sa môžu len testovací používatelia).
3. Vytvor OAuth klienta typu *Web application* s týmito autorizovanými návratovými
   adresami (redirect URI):
   - `https://recepty-web.<účet>.workers.dev/api/auth/google/callback`
   - `http://localhost:5173/api/auth/google/callback`
4. Client ID a Client secret použiješ v K3.

### K3: Tajné hodnoty

Pre nasadenú verziu (každý príkaz si vypýta hodnotu, vlož ju a potvrď Enterom):

```powershell
cd web
npx.cmd wrangler secret put GOOGLE_CLIENT_ID
npx.cmd wrangler secret put GOOGLE_CLIENT_SECRET
npx.cmd wrangler secret put EXTRACT_APP_TOKEN
```

`EXTRACT_APP_TOKEN` musí byť rovnaká hodnota ako `APP_TOKEN` v `recepty-extract`.
Rovnaké tri hodnoty patria lokálne do `web/.dev.vars`. Nikdy ich nevkladaj
priamo do príkazu ani do gitu.

### K4: Spoločný limit importov

Každý používateľ má limit `USER_DAILY_EXTRACT_LIMIT` (20 importov za deň, UTC).
Okrem toho platí spoločný denný limit `DAILY_LIMIT` v `recepty-extract`. Ak má
web viac používateľov, zváž jeho zvýšenie v `server/wrangler.toml` (napr. na
200) a nové nasadenie `recepty-extract` (`npm.cmd run deploy -w server`).

Keď sa spoločný `DAILY_LIMIT` vyčerpá, webovým používateľom sa tiež zobrazí
správa „Dnes si už načítal veľa receptov“ (a ich vlastný počet sa aj tak
započíta).

### K5: Čas CPU pri hesle (zmeraj hneď po prvom nasadení)

Hashovanie hesla (PBKDF2, `PASSWORD_ITERATIONS` = 100 000 v `src/worker/crypto.ts`)
je náročné na CPU a bezplatný plán má limit okolo 10 ms na požiadavku. Cena sa na
nasadenom Workeri nikdy nemerala, preto ju zmeraj hneď po prvom nasadení a PRED
tým, než niekoho pozveš: správca si na stránke Účet nastaví heslo, odhlási sa a
niekoľkokrát sa s ním prihlási; v dashboarde (Workers & Pages, `recepty-web`,
Metrics/Logs) skontroluj čas CPU. Ak prihlásenia zlyhávajú pre limit CPU, zníž
`PASSWORD_ITERATIONS` a nasaď znova.

Zníženie konštanty nezlacní overenie už uložených hashov (počet iterácií je
uložený v hashi). Existujúci používatelia sa preto prehashujú automaticky pri
najbližšom úspešnom prihlásení. Ak sa prihlásenie pre limit CPU nedokončí vôbec,
správca takému používateľovi pošle „Odkaz na nové heslo“.

## Prvé nasadenie

Po krokoch K1 až K3 (a nastavenom `ADMIN_EMAIL` v `wrangler.toml`, pozri nižšie):

```powershell
npm.cmd run db:migrate:remote -w web
npm.cmd run deploy -w web
```

Prvý príkaz založí tabuľky vo vzdialenej D1, druhý zostaví klienta a nasadí
Worker. Na konci sa vypíše URL `https://recepty-web.<účet>.workers.dev`; tá
musí zodpovedať návratovej adrese z K2. Pri ďalších zmenách schémy pribudnú nové
súbory v `web/migrations/` a znova sa spustí `db:migrate:remote`.

## Prvé prihlásenie správcu

Práva správcu má iba účet, ktorého e-mail je `ADMIN_EMAIL` a ktorý je pripojený
cez Google. Registrácia heslom na tento e-mail je bežná čakajúca žiadosť bez
práv správcu.

1. Otvor nasadenú adresu a vyber prihlásenie cez Google s účtom, ktorého e-mail
   je `ADMIN_EMAIL`.
2. V menu pribudne správa používateľov: tu schvaľuješ, zamietaš a blokuješ
   žiadosti a vieš vytvoriť odkaz na nové heslo (platí 24 hodín a len raz).

## Zmena správcu

Zmeň `ADMIN_EMAIL` v `web/wrangler.toml` a znova nasaď (`npm.cmd run deploy -w web`).
Nový správca sa musí prihlásiť cez Google s týmto e-mailom. Starý účet o práva
správcu príde hneď po nasadení.

## Sledovanie limitov

Bezplatný plán má tieto limity; pozri ich občas v dashboarde Cloudflare
(Workers & Pages, `recepty-web`, Metrics a Storage & Databases):

- KV (fotky): 1 GB a 1 000 zápisov a 1 000 zmazaní denne. Každá nová fotka je
  jeden zápis, takže pri hromadnom importe receptov sa limit dá vyčerpať.
- KV: aj počítadlo `LIMITS` v `recepty-extract` zapisuje do KV raz za každý
  import (z mobilu aj z webu), takže sa o 1 000 zápisov denne delí s fotkami.
- D1: 5 GB a 100 000 zápisov denne (pre malú skupinu používateľov s rezervou).
- Worker: približne 10 ms CPU na požiadavku (pozri K5).
- Žiadosti o import: 20 na používateľa za deň a spoločný limit v `recepty-extract`.

Živé logy nasadeného Workera: `npx.cmd wrangler tail` v `web/`.

## Odinštalovanie a upratovanie

```powershell
cd web
npx.cmd wrangler delete
npx.cmd wrangler d1 delete recepty-web
npx.cmd wrangler kv namespace delete --namespace-id <id>
```

Lokálne dáta sú v `web/.wrangler/` (môžeš ho zmazať).
