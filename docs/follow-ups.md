# Čo ostáva po implementácii

Stav k 2026-11-24, vetva `feature/recipes-app`. Od 2026-11-25 server namiesto Claude volá Gemini (Google AI Studio). Všetkých 17 úloh plánu je hotových a skontrolovaných. Testy prechádzajú: core 32, server 59, app 151.

## Kroky, ktoré musí urobiť vývojár (účty, telefón, platené volania)

1. **Test Gemini API (na bezplatnom pláne v rámci denného limitu).** V `server/` vlož kľúč `GEMINI_API_KEY` do `.dev.vars`. Potom spusti `npx.cmd tsx --env-file=.dev.vars scripts/smoke.ts`. Over tieto položky:
   - „½ lyžičky soli“ → `amount: 0.5, unit: CL`
   - „2–3 strúčiky“ → `amount: 2, amountMax: 3, unit: strucik`
   - soľ podľa chuti → `amount: null`
2. **Nasadenie servera** podľa [server/README.md](../server/README.md). Prihlasovacie priečinky Wrangler sú už zapísané v [INSTALLED.md](../INSTALLED.md).
3. **Vývojová verzia v testovacom telefóne** podľa [docs/install.md](install.md), sekcia 2.
4. **Skúška v telefóne.** Overuj na vývojovej verzii, sekcia 6 v install.md:
   - Zatvor aplikáciu (vynútené zastavenie) a potom do nej zdieľaj screenshot. Musí sa otvoriť „Čítam recept…“.
   - Zdieľaj odkaz z Chromu, recept so screenshotom aj dlhý „scroll“ screenshot.
   - Zdieľaj odkaz z Facebooku. Aplikácia má odporučiť poslať screenshot.
   - Vytvor, uprav a zmaž recept, pridaj a odstráň fotku.
   - Vyskúšaj prepočet porcií a over, že obrazovka nezhasína.
   - Zálohuj recepty, odinštaluj aplikáciu, nainštaluj ju znova a obnov zálohu.
   - Počas skúšania sleduj `npx.cmd wrangler tail` a čas CPU v Cloudflare. Bezplatný plán má nízky limit CPU na jednu požiadavku.
   - Zapisuj si, čo AI rozpoznala zle. Podľa toho sa upraví prompt.
5. **Verzia pre mamu** podľa install.md, sekcia 3.

## Odložené drobnosti (nebránia testovaniu)

**Server**
- Ignoruje kódovanie stránky (windows-1250). Na starších SK/CZ weboch môže pokaziť diakritiku.
- Niektoré regulárne výrazy sú pomalé pri patologickom HTML. Telo stránky je obmedzené na 3 MB.
- Token sa porovnáva bez konštantného času. Riziko je nízke.

**Aplikácia: import a obrázky**
- Pri odchode z obrazovky importu sa platená požiadavka nezruší.
- Každý obrázok sa pri importe dekóduje dvakrát. Pri chybe dekódovania sa neuvoľní natívny kontext.
- Dočasné dlaždice ostávajú v cache, systém ich časom zmaže.

**Aplikácia: formulár a obrazovky**
- Množstvá ako „1/2“, „½“ či „2–3“ zadané ručne vo formulári sa uložia bez množstva.
- Chýba upozornenie na neuložené zmeny vo formulári.
- Niektoré chyby na obrazovkách sa ticho ignorujú, napríklad zlyhanie mazania alebo otvorenia odkazu.

**Aplikácia: záloha**
- „Posledná záloha“ sa zaznamená už po zatvorení dialógu Zdieľať, aj keď sa nič neuložilo.
- Ak sa po obnove nepodarí presunúť obrázky, niektoré môžu chýbať. Pomôže opakovať obnovu.

**Ostatné**
- Ikona aplikácie je zatiaľ predvolená z Expo.
- iOS je druhá fáza (Apple Developer účet, TestFlight).

## Web

Stav k 2026-12-05, vetva `feature/web-app`: webová verzia (`web/`, Worker `recepty-web`) je implementovaná a pokrytá automatickými testami. Nenasadená. Postup je v [web/README.md](../web/README.md).

### Kroky pre vývojára (K1, K3, K4, K5)

Poradie pri prvom nasadení: K1, migrácia a `deploy`, K3, registrácia a schválenie správcu príkazom, K5 (pred pozvaním ľudí), K4 (číslovanie zostalo, K2 sa nepoužíva). Tajné hodnoty sa dajú vložiť až keď Worker existuje a platia hneď. Web je samostatný, od `recepty-extract` nezávisí.

- [ ] **K1: D1 a KV.** `npx.cmd wrangler login`, `npx.cmd wrangler d1 create recepty-web` a `npx.cmd wrangler kv namespace create IMAGES`; vypísané `id` zapíš do `web/wrangler.toml` a nastav `ADMIN_EMAIL`.
- [ ] **Nasadenie.** `npm.cmd run db:migrate:remote -w web`, potom `npm.cmd run deploy -w web` (vypíše adresu `https://recepty-web.<účet>.workers.dev`).
- [ ] **K3: Tajná hodnota.** Až po prvom `deploy`: `npx.cmd wrangler secret put GEMINI_API_KEY` (v `web/`; kľúč z https://aistudio.google.com/apikey, stačí bezplatný plán). Nové nasadenie netreba. Rovnaká hodnota do `web/.dev.vars`.
- [ ] **Prvé prihlásenie správcu.** Zaregistruj sa na stránke s e-mailom z `ADMIN_EMAIL` a heslom (žiadosť čaká), potom sa raz schváľ (v `web/`): `npx.cmd wrangler d1 execute recepty-web --remote --command "UPDATE users SET status = 'approved' WHERE email = lower('tvoj@email')"`. Pred schválením sa uisti, že účet je naozaj tvoj (vieš sa s heslom prihlásiť); ak nie, zmaž ho a zaregistruj sa znova. Prvé hashovanie hesla sa robí pri tvojej registrácii a prihlásení: ak skončí všeobecnou chybou, pozri CPU v Metrics a pri dosiahnutí limitu zníž `PASSWORD_ITERATIONS` v `src/worker/crypto.ts`, nasaď, zmaž svoj riadok a zaregistruj sa znova. Web e-maily neoveruje; príkaz vie spustiť iba človek s prístupom k tvojmu Cloudflare účtu. Ak sa s tvojím e-mailom zaregistroval niekto iný skôr: `DELETE FROM users WHERE email = lower('…')` a zaregistruj sa sám. Potom sa odhlás a prihlás (alebo obnov stránku); v menu pribudne Používatelia.
- [ ] **K5 (pred pozvaním ľudí): CPU pri hesle.** Správca sa odhlási a niekoľkokrát sa prihlási svojím heslom; v dashboarde (Workers, `recepty-web`, Metrics/Logs) skontroluj čas CPU. Ak prihlásenia zlyhávajú pre limit CPU, zníž `PASSWORD_ITERATIONS` a nasaď znova. Existujúci používatelia sa prehashujú automaticky pri najbližšom úspešnom prihlásení; ak sa prihlásenie pre limit CPU nedokončí vôbec, správca pošle „Odkaz na nové heslo“. Potom urob jeden import zo screenshotov (niekoľko obrázkov) a jeden import z odkazu na veľkú stránku a skontroluj CPU (Metrics alebo `npx.cmd wrangler tail`); čakanie na Gemini sa do limitu CPU nepočíta, spracovanie veľkej stránky alebo obrázkov áno. Ak import z veľkej stránky limit prekročí, uprednostni screenshoty alebo zníž `MAX_PAGE_BYTES` v `web/src/worker/extract/fetch-page.ts` a nasaď znova; pri prekročení limitu používateľ uvidí všeobecnú chybu a import sa započíta do denného limitu. Podrobnosti: web/README.md, K5.
- [ ] **K4: Denné limity importov (voliteľné).** `USER_DAILY_EXTRACT_LIMIT` (20) a `TOTAL_DAILY_EXTRACT_LIMIT` (100) v `web/wrangler.toml`; zmena znamená nové nasadenie. Bezplatný Gemini má vlastný denný limit.

### Otvorené body (web)

- [ ] `extract_usage` nemá index na `day` a staré dni sa nikdy nemažú. Neskôr: `CREATE INDEX extract_usage_day ON extract_usage(day)` alebo mazanie starých dní.
- [ ] Neúspešný import sa tiež počíta do limitu; pri výpadku Gemini sa opakované pokusy započítavajú aj do spoločného `TOTAL_DAILY_EXTRACT_LIMIT`.

### Ručná skúška (lokálne aj po nasadení)

Lokálne: `web/.dev.vars` s `GEMINI_API_KEY` a `ADMIN_EMAIL`, `npm.cmd run db:migrate:local -w web`, `npm.cmd run dev -w web` (`http://localhost:5173`). AI import beží priamo vo Workeri, druhý server netreba.

Automatická lokálna skúška (health, registrácia, `/api/me`, SPA) už prebehla; ostatné treba prejsť ručne:

- [ ] Čakajúci účet s e-mailom z `ADMIN_EMAIL` nemá v menu Používatelia (nemá práva správcu).
- [ ] Po príkaze `UPDATE users SET status = 'approved' …` (`--local` lokálne, `--remote` po nasadení) a novom prihlásení má v menu Používatelia a má predvolené kategórie.
- [ ] V inom prehliadači (alebo súkromnom okne) sa zaregistruje druhý účet heslom; vidí „Čakáš na schválenie. Daj vedieť správcovi.“.
- [ ] Admin druhý účet schváli; druhý účet po obnovení vidí zoznam receptov a predvolené kategórie.
- [ ] Druhý účet vytvorí recept ručne s fotkou, uloží, upraví (zmení text aj fotku) a zmaže; fotka sa po zmazaní nenačíta.
- [ ] Import z textu: vložený text receptu sa rozpozná a recept sa dá uložiť.
- [ ] Import zo screenshotov a z odkazu (fotka z odkazu sa stiahne; ak sa nedá, recept sa uloží bez fotky).
- [ ] Import so zlým `GEMINI_API_KEY` (napr. dočasne zmeň hodnotu v `.dev.vars`): zobrazí sa „Recept sa nepodarilo prečítať…“. Potom vráť správny kľúč.
- [ ] Limity importov: s nízkym `USER_DAILY_EXTRACT_LIMIT` (napr. 1) druhý import ukáže „Dnes si už načítal veľa receptov…“.
- [ ] Admin druhý účet zablokuje; druhý účet je pri najbližšej požiadavke odhlásený a vidí „Prístup bol zamietnutý.“.
- [ ] Admin vytvorí odkaz na nové heslo; odkaz funguje raz (druhé použitie ukáže chybu) a po nastavení hesla sú ostatné sessions zrušené.
- [ ] Zmena hesla v časti Účet.
- [ ] Druhý správca: do `ADMIN_EMAIL` pridaj ďalší e-mail oddelený čiarkou, nasaď, druhý účet schváľ v Používatelia; po novom prihlásení má v menu Používatelia a pri správcoch nie je „Zmazať účet“.
- [ ] Zmazanie účtu: v Používatelia zmaž testovací účet s receptom a fotkou; potvrdenie obsahuje meno a e-mail, riadok zmizne, prihlásenie tým účtom už nejde a fotka sa nenačíta.
- [ ] Pridať recept: štyri veľké tlačidlá (fotka sa hneď otvorí na výber, odkaz a text majú samostatný krok so „Späť“, „Napíšem sám“ otvorí prázdny formulár); skús aj na mobile a klávesnicou (Tab, Enter).
- [ ] Druh porcie: v recepte nastav „plech“, detail ukazuje „1 plech“ a po „+“ „2 plechy“; starý recept ukazuje „Porcie:“ ako predtým.
- [ ] Zdieľanie (Android, nainštalovaný web): vo Fotkách zdieľaj obrázok do Recepty; skús „Prečítať recept“ aj „Použiť ako fotku jedla“.
- [ ] Nahrávanie obrázkov v skutočnom prehliadači: malé PNG, veľká fotka z mobilu (viac ako 5 MB pôvodne; po zmenšení sa musí uložiť) a súbor HEIC (iPhone). Over, že každý sa zobrazí a pri HEIC buď prebehne konverzia, alebo je zrozumiteľná chyba.
- [ ] Rozloženie na mobilnej šírke aj na počítači (jeden stĺpec, max. 720 px).
- [ ] Po nasadení: sledovanie KV zápisov (1 000 za deň) a CPU v dashboarde.
