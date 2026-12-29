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

   Doplň `GEMINI_API_KEY`. Pre lokálnu skúšku môžeš do `.dev.vars` pridať aj
   `ADMIN_EMAIL=tvoj@email`, ktorý prebije hodnotu z `wrangler.toml`.
   Prihlásenie je iba e-mailom a heslom.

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

4. Správcu lokálne schváliš rovnako ako po nasadení (pozri Prvé prihlásenie
   správcu), len s `--local` namiesto `--remote`.

Testy: `npm.cmd test -w web`, kontrola typov: `npm.cmd run typecheck -w web`,
zostavenie: `npm.cmd run build -w web`.

## Kroky, ktoré robíš sám (K1, K3, K4, K5)

Číslovanie zostalo z pôvodného návrhu; K2 sa nepoužíva.

Poradie pri prvom nasadení (tajná hodnota sa dá vložiť až keď Worker
existuje, preto je `deploy` pred K3):

1. K1: prihlásenie, D1, KV, ich id a `ADMIN_EMAIL` v `wrangler.toml`.
2. `db:migrate:remote` a `deploy` (vypíše adresu Workera).
3. K3: tajná hodnota `GEMINI_API_KEY`. Platí hneď, nové nasadenie netreba.
4. Zaregistruj sa na stránke s `ADMIN_EMAIL` a heslom a raz sa schváľ
   príkazom (pozri Prvé prihlásenie správcu).
5. K5: meranie CPU pred pozvaním ľudí.
6. K4 (voliteľné): úprava denných limitov importov.

### K1: D1 a KV

```powershell
cd web
npx.cmd wrangler login
npx.cmd wrangler d1 create recepty-web
npx.cmd wrangler kv namespace create IMAGES
```

Vypísané `database_id` a `id` zapíš do `web/wrangler.toml` namiesto nulových
zástupných hodnôt. Tamže nastav `ADMIN_EMAIL` na svoj e-mail. Súbor
`wrangler.toml` s týmito id sa môže commitnúť (nie sú tajné). Prihlasovacie
priečinky Wrangleru sú už zapísané v `INSTALLED.md`.

Potom pokračuj sekciou Prvé nasadenie nižšie (migrácia a `deploy`) a až
potom K3.

### K3: Tajná hodnota

Tajná hodnota sa dá vložiť až keď Worker existuje, teda po prvom `deploy`.
Platí okamžite, nové nasadenie netreba. Pre nasadenú verziu (príkaz si vypýta
hodnotu, vlož ju a potvrď Enterom):

```powershell
cd web
npx.cmd wrangler secret put GEMINI_API_KEY
```

Rovnaká hodnota patrí lokálne do `web/.dev.vars`. Nikdy ju nevkladaj priamo do
príkazu ani do gitu.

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
Predvolený je `gemini-3.5-flash-lite`: v bezplatnom pláne má 500 požiadaviek za
deň (stav v AI Studio 2026-12-05; aktuálne čísla pre svoj projekt nájdeš na
https://aistudio.google.com/rate-limit). `TOTAL_DAILY_EXTRACT_LIMIT` drž pod
týmto číslom.

### K5: Čas CPU pri hesle (zmeraj hneď po prvom nasadení)

Hashovanie hesla (PBKDF2, `PASSWORD_ITERATIONS` = 100 000 v `src/worker/crypto.ts`)
je náročné na CPU a bezplatný plán má limit okolo 10 ms na požiadavku. Cena sa na
nasadenom Workeri nikdy nemerala, preto ju zmeraj hneď po prvom nasadení a PRED
tým, než niekoho pozveš: správca sa odhlási a niekoľkokrát sa prihlási
svojím heslom; v dashboarde (Workers & Pages, `recepty-web`,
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
nej si otvor web. Potom vlož tajnú hodnotu v K3 (až teraz, keď Worker
existuje; nové nasadenie netreba). Pri ďalších zmenách schémy pribudnú
nové súbory v `web/migrations/` a znova sa spustí `db:migrate:remote`.

## Prvé prihlásenie správcu

Práva správcu má iba účet, ktorého e-mail je v `ADMIN_EMAIL` a ktorý je
schválený. `ADMIN_EMAIL` môže obsahovať aj viac e-mailov oddelených čiarkou
(napr. `"a@gmail.com, b@gmail.com"`). Príkaz D1 nižšie je potrebný iba pre
úplne prvého správcu; ďalších správcov schváliš v zozname Používatelia. Registrácia na tento e-mail je bežná čakajúca žiadosť bez práv
správcu.

1. Otvor nasadenú adresu a zaregistruj sa s e-mailom z `ADMIN_EMAIL` a heslom.
   Žiadosť bude čakať.
2. Raz sa schváľ príkazom (v `web/`; e-mail nahraď svojím):

   ```powershell
   npx.cmd wrangler d1 execute recepty-web --remote --command "UPDATE users SET status = 'approved' WHERE email = lower('tvoj@email')"
   ```

   Najprv sa uisti, že účet je naozaj tvoj (vieš sa s heslom prihlásiť); ak nie,
   zmaž ho a zaregistruj sa znova, lebo e-maily sa neoverujú.

   Prečo takto: web e-maily neoveruje, preto si správcovské práva nemôže
   vybrať cudzí človek, ktorý sa zaregistruje s tvojím e-mailom. Príkaz vie
   spustiť iba človek s prístupom k tvojmu Cloudflare účtu.
3. Odhlás sa a prihlás, alebo obnov stránku. Server schválenie dokončí
   (založí predvolené kategórie) a v menu pribudne Používatelia: tu schvaľuješ,
   zamietaš a blokuješ žiadosti a vieš vytvoriť odkaz na nové heslo (platí
   24 hodín a len raz).
4. Prvé hashovanie hesla sa teraz robí pri tvojej registrácii a prihlásení.
   Ak registrácia alebo prihlásenie skončí všeobecnou chybou, pozri čas CPU v
   Metrics; ak sa dosiahol limit, zníž `PASSWORD_ITERATIONS` v
   `src/worker/crypto.ts`, nasaď znova, zmaž svoj riadok (príkaz DELETE nižšie)
   a zaregistruj sa znova.
5. Pred pozvaním ďalších ľudí urob meranie CPU (K5) a potom prípadne uprav
   limity (K4).

Ak sa s tvojím e-mailom zaregistroval niekto iný skôr, zmaž jeho riadok
(`npx.cmd wrangler d1 execute recepty-web --remote --command "DELETE FROM users WHERE email = lower('tvoj@email')"`)
a zaregistruj sa sám.

## Mazanie účtov

Správca môže v zozname Používatelia zmazať účet tlačidlom „Zmazať účet“
(nie vlastný ani iného správcu). Je to nevratné: zmažú sa používateľ, jeho
recepty, kategórie, sessions a všetky jeho fotky. Dáta v D1 sa zmažú najprv;
fotky v KV potom, a ak KV zlyhá, ostanú len nepoužité súbory a chyba sa zapíše
do logu. KV má v bezplatnom pláne 1 000 zmazaní za deň, takže mazanie účtu s
veľa fotkami môže limit vyčerpať.

## Zmena správcu

Zmeň `ADMIN_EMAIL` v `web/wrangler.toml` a znova nasaď (`npm.cmd run deploy -w web`).
Skôr než ho schváliš alebo prepneš `ADMIN_EMAIL`, over, že účet je naozaj jeho
(vie sa prihlásiť svojím heslom); ak nie, zmaž ho a nech sa zaregistruje znova,
lebo e-maily sa neoverujú. Účet nového správcu musí byť schválený: starý správca ho schváli v zozname
Používatelia, alebo ho schváliš rovnakým príkazom ako v Prvom prihlásení
správcu. Starý účet o práva správcu príde hneď po nasadení.

## Zdieľanie obrázkov z telefónu (Android)

Web sa dá vybrať v systémovej ponuke Zdieľať, keď je nainštalovaný: v Chrome
otvor web, ponuka, *Inštalovať aplikáciu* (nie iba skratka na ploche). Potom vo
Fotkách zdieľaj obrázok do aplikácie Recepty. Kto mal web nainštalovaný už
predtým, nech ho odinštaluje a nainštaluje znova, inak sa zmena manifestu
prejaví až neskôr. Na iPhone to nejde, Safari túto funkciu nepodporuje.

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
