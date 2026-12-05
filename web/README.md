# Web (Cloudflare Worker `recepty-web`)

Webová verzia správcu receptov: React aplikácia (Vite) a jeden Cloudflare Worker
`recepty-web` (Hono), ktorý servíruje statické súbory a API na `/api/*`.
Pre Java vývojára: Worker je niečo ako serverless REST služba, D1 je SQLite
ako služba (účty, sessions, recepty, kategórie, denné počítadlá importov) a KV
je distribuovaná mapa (fotky receptov). AI rozpoznávanie receptov robí Worker
sám cez Gemini API od Google; web nezávisí od `server/` ani od služby
`recepty-extract`.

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
- Google účet pre OAuth klienta (krok K2) a pre prihlásenie správcu.
- API kľúč pre Gemini z Google AI Studio (https://aistudio.google.com/apikey).
  Stačí bezplatný plán; má vlastný denný limit požiadaviek.

  Ochrana údajov: pre používateľov v EHP (teda aj na Slovensku), vo
  Švajčiarsku a v Spojenom kráľovstve platia podmienky Google pre platené
  služby, aj keď používaš Google AI Studio a bezplatný limit. Google podľa nich
  nepoužíva odoslané výzvy ani odpovede (texty, odkazy a screenshoty receptov)
  na zlepšovanie svojich produktov. Mimo týchto oblastí môže Google obsah
  z bezplatného plánu použiť na zlepšovanie produktov a môžu ho čítať aj
  ľudskí posudzovatelia. Podmienky: https://ai.google.dev/gemini-api/terms.

## Lokálny vývoj

1. Vytvor `web/.dev.vars` z príkladu (súbor je v `.gitignore`):

   ```powershell
   Copy-Item web\.dev.vars.example web\.dev.vars
   ```

   Doplň `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` a `GEMINI_API_KEY`.
   Pre lokálnu skúšku môžeš do `.dev.vars` pridať aj
   `ADMIN_EMAIL=tvoj@gmail.com`, ktorý prebije hodnotu z `wrangler.toml`.
   Bez skutočných Google kľúčov funguje registrácia a prihlásenie heslom,
   nefunguje prihlásenie cez Google.

2. Vytvor lokálnu databázu (použije sa lokálna D1 v `web/.wrangler/`):

   ```powershell
   npm.cmd run db:migrate:local -w web
   ```

3. Spusti vývojový server:

   ```powershell
   npm.cmd run dev -w web
   ```

   Aplikácia beží na `http://localhost:5173` (Vite spolu s Workerom, lokálnou D1
   a KV). AI import funguje aj lokálne, stačí platný `GEMINI_API_KEY` v
   `.dev.vars`; žiadny druhý server netreba.

Testy: `npm.cmd test -w web`, kontrola typov: `npm.cmd run typecheck -w web`,
zostavenie: `npm.cmd run build -w web`.

## Kroky, ktoré robíš sám (K1 až K5)

Poradie pri prvom nasadení (tajné hodnoty sa dajú vložiť až keď Worker
existuje, preto je `deploy` pred K3):

1. K1: prihlásenie, D1, KV, ich id a `ADMIN_EMAIL` v `wrangler.toml`.
2. `db:migrate:remote` a `deploy` (vypíše adresu Workera).
3. K2: Google OAuth klient; návratová adresa vychádza z vypísanej adresy.
4. K3: tajné hodnoty `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`,
   `GEMINI_API_KEY`. Platia hneď, nové nasadenie netreba.
5. Prvé prihlásenie správcu cez Google.
6. K5: meranie CPU pred pozvaním ľudí.
7. K4 (voliteľné): úprava denných limitov importov.

### K1: D1 a KV

```powershell
cd web
npx.cmd wrangler login
npx.cmd wrangler d1 create recepty-web
npx.cmd wrangler kv namespace create IMAGES
```

Vypísané `database_id` a `id` zapíš do `web/wrangler.toml` namiesto nulových
zástupných hodnôt. Tamže nastav `ADMIN_EMAIL` na svoj Google e-mail. Súbor
`wrangler.toml` s týmito id sa môže commitnúť (nie sú tajné). Prihlasovacie
priečinky Wrangleru sú už zapísané v `INSTALLED.md`.

Potom pokračuj sekciou Prvé nasadenie nižšie (migrácia a `deploy`) a až
potom K2 a K3.

### K2: Google Cloud (prihlásenie cez Google)

1. V Google Cloud Console vytvor projekt.
2. OAuth consent screen: typ *External*, rozsahy `openid`, `email`, `profile`,
   stav publikovania *In production* (nie *Testing*, inak sa tokeny po 7 dňoch
   zneplatnia a prihlásiť sa môžu len testovací používatelia).
3. Vytvor OAuth klienta typu *Web application* s týmito autorizovanými návratovými
   adresami (redirect URI):
   - adresa vypísaná príkazom `deploy` s koncovkou
     `/api/auth/google/callback`, teda
     `https://recepty-web.<účet>.workers.dev/api/auth/google/callback`
   - `http://localhost:5173/api/auth/google/callback`
4. Client ID a Client secret použiješ v K3.

### K3: Tajné hodnoty

Tajné hodnoty sa dajú vložiť až keď Worker existuje, teda po prvom `deploy`.
Platia okamžite, nové nasadenie netreba. Pre nasadenú verziu (každý príkaz si
vypýta hodnotu, vlož ju a potvrď Enterom):

```powershell
cd web
npx.cmd wrangler secret put GOOGLE_CLIENT_ID
npx.cmd wrangler secret put GOOGLE_CLIENT_SECRET
npx.cmd wrangler secret put GEMINI_API_KEY
```

Rovnaké tri hodnoty patria lokálne do `web/.dev.vars`. Nikdy ich nevkladaj
priamo do príkazu ani do gitu.

### K4: Denné limity importov

V `web/wrangler.toml` sú dva denné limity (UTC deň), počítané v D1:
`USER_DAILY_EXTRACT_LIMIT` (predvolene 20 importov na používateľa) a
`TOTAL_DAILY_EXTRACT_LIMIT` (predvolene 100 importov spolu pre všetkých).
Zmena hodnoty znamená nové nasadenie (`npm.cmd run deploy -w web`). Keď je
vyčerpaný ktorýkoľvek z nich, používateľ uvidí správu „Dnes si už načítal veľa
receptov“. Bezplatný Gemini má navyše vlastný denný limit v Google AI Studio;
ak sa vyčerpá, import skončí chybou a pomôže až ďalší deň.

Model sa volí premennými `GEMINI_MODEL` a `GEMINI_FALLBACK_MODEL` (záložný model
pri preťažení hlavného; prázdny reťazec `""` = bez záložného modelu).

### K5: Čas CPU pri hesle (zmeraj hneď po prvom nasadení)

Hashovanie hesla (PBKDF2, `PASSWORD_ITERATIONS` = 100 000 v `src/worker/crypto.ts`)
je náročné na CPU a bezplatný plán má limit okolo 10 ms na požiadavku. Cena sa na
nasadenom Workeri nikdy nemerala, preto ju zmeraj hneď po prvom nasadení a PRED
tým, než niekoho pozveš: správca si na stránke Účet nastaví heslo, odhlási sa a
niekoľkokrát sa s ním prihlási; v dashboarde (Workers & Pages, `recepty-web`,
Metrics/Logs) skontroluj čas CPU. Ak prihlásenia zlyhávajú pre limit CPU, zníž
`PASSWORD_ITERATIONS` a nasaď znova.

Čas CPU sa nemeria len pri hesle. Rozpoznanie receptu (čistenie veľkej stránky
až do 3 MB, spracovanie screenshotov pre Gemini) beží tiež v tom istom Workeri.
Po teste hesla preto urob aj jeden import zo screenshotov (niekoľko obrázkov)
a jeden import z odkazu na veľkú stránku s receptom a skontroluj čas CPU v
dashboarde (Metrics) alebo cez `npx.cmd wrangler tail`. Čakanie na Gemini sa do
limitu CPU nepočíta, spracovanie veľkej stránky alebo obrázkov áno. Ak import
z veľkej stránky limit prekročí, uprednostni screenshoty, prípadne zníž
`MAX_PAGE_BYTES` v `src/worker/extract/fetch-page.ts` a nasaď znova (plán
Workers Paid nie je možnosť). Keď požiadavka limit CPU prekročí, používateľ
uvidí všeobecnú chybu a taký import sa aj tak započíta do denného limitu.

Zníženie konštanty nezlacní overenie už uložených hashov (počet iterácií je
uložený v hashi). Existujúci používatelia sa preto prehashujú automaticky pri
najbližšom úspešnom prihlásení. Ak sa prihlásenie pre limit CPU nedokončí vôbec,
správca takému používateľovi pošle „Odkaz na nové heslo“.

## Prvé nasadenie

Po kroku K1 (vrátane `ADMIN_EMAIL` v `wrangler.toml`):

```powershell
npm.cmd run db:migrate:remote -w web
npm.cmd run deploy -w web
```

Prvý príkaz založí tabuľky vo vzdialenej D1, druhý zostaví klienta a nasadí
Worker. Na konci sa vypíše URL `https://recepty-web.<účet>.workers.dev`; podľa
nej nastav návratovú adresu v K2 a potom vlož tajné hodnoty v K3 (až teraz, keď
Worker existuje; nové nasadenie netreba). Pri ďalších zmenách schémy pribudnú
nové súbory v `web/migrations/` a znova sa spustí `db:migrate:remote`.

## Prvé prihlásenie správcu

Práva správcu má iba účet, ktorého e-mail je `ADMIN_EMAIL` a ktorý je pripojený
cez Google. Registrácia heslom na tento e-mail je bežná čakajúca žiadosť bez
práv správcu.

1. Otvor nasadenú adresu a vyber prihlásenie cez Google s účtom, ktorého e-mail
   je `ADMIN_EMAIL`.
2. V menu pribudne správa používateľov: tu schvaľuješ, zamietaš a blokuješ
   žiadosti a vieš vytvoriť odkaz na nové heslo (platí 24 hodín a len raz).
3. Pred pozvaním ďalších ľudí urob meranie CPU (K5).

## Zmena správcu

Zmeň `ADMIN_EMAIL` v `web/wrangler.toml` a znova nasaď (`npm.cmd run deploy -w web`).
Nový správca sa musí prihlásiť cez Google s týmto e-mailom. Starý účet o práva
správcu príde hneď po nasadení.

## Sledovanie limitov

Bezplatný plán má tieto limity; pozri ich občas v dashboarde Cloudflare
(Workers & Pages, `recepty-web`, Metrics a Storage & Databases):

- KV (fotky): 1 GB a 1 000 zápisov a 1 000 zmazaní denne. Každá nová fotka je
  jeden zápis, takže pri hromadnom importe receptov sa limit dá vyčerpať.
- D1: 5 GB a 100 000 zápisov denne (pre malú skupinu používateľov s rezervou).
  Počítadlá importov sú tiež v D1, nie v KV.
- Worker: približne 10 ms CPU na požiadavku (pozri K5; platí pre heslá aj pre import veľkých stránok a screenshotov).
- Žiadosti o import: `USER_DAILY_EXTRACT_LIMIT` (20) na používateľa a
  `TOTAL_DAILY_EXTRACT_LIMIT` (100) spolu za UTC deň. Gemini má ešte vlastný
  denný limit v Google AI Studio.

Živé logy nasadeného Workera: `npx.cmd wrangler tail` v `web/`.

Pri chybe tam uvidíš riadok `ai_failed` alebo `extract_failed` s typom chyby,
HTTP stavom a pri AI aj `finishReason`/`blockReason` (prečo Gemini skončilo
alebo odpoveď zablokovalo) či `reason` (napr. `invalid_json`,
`missing_api_key`). Stav 429 znamená vyčerpaný limit Gemini (na bezplatnom
pláne je nízky), 503 alebo 504 preťaženie na strane Google, 400 pravdepodobne
zlý kľúč `GEMINI_API_KEY`.

Pri dočasných chybách (429, 500, 502, 503, 504) Worker skúša znova sám: najprv
po ~1 s ten istý model, potom raz záložný model. Každý taký neúspešný pokus sa
zapíše ako riadok `ai_retry` s modelom, poradím pokusu, typom chyby a stavom.
Riadok `ai_failed` príde až vtedy, keď zlyhajú všetky pokusy alebo keď chyba
nie je dočasná (napr. 400, vypršaný čas, nevalidná odpoveď). Všetky pokusy
spolu trvajú najviac 70 s. Obsah receptov, tokeny ani kľúče sa nelogujú.
Výpis ukončíš klávesmi Ctrl+C.

## Odinštalovanie a upratovanie

```powershell
cd web
npx.cmd wrangler delete
npx.cmd wrangler d1 delete recepty-web
npx.cmd wrangler kv namespace delete --namespace-id <id>
```

Lokálne dáta sú v `web/.wrangler/` (môžeš ho zmazať).
