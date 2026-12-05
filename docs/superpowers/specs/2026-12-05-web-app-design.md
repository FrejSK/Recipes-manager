# Recepty na webe: návrh

Dátum: 2026-12-05

## Prečo

Recepty chce používať aj rodina a známi, nielen mama na telefóne. Chceme
webovú verziu, kde má každý vlastný účet a vlastné recepty. Na web sa dostane
iba ten, koho schváli vývojár (admin).

Mobilná aplikácia (`app/`) je **samostatný projekt** a zostáva bez zmeny:
recepty má len v telefóne a s webom sa nijako neprepája.

## Ciele

- Web funguje rovnako ako mobilná aplikácia, s výnimkou zdieľania zo systému
  (pozri Rozsah).
- Prihlásiť sa dá **e-mailom a heslom** alebo **účtom Google**.
- Nový človek sa zaregistruje sám. Kým ho admin neschváli, k receptom sa
  nedostane.
- Admin v jednom zozname vidí čakajúce žiadosti a jedným kliknutím ich
  schváli alebo zamietne.
- Všetko beží na **Cloudflare v bezplatnom pláne bez platobnej karty**.

## Mimo rozsahu

- Zmeny v mobilnej aplikácii a akékoľvek prepojenie s ňou (synchronizácia,
  import či export zálohy ZIP).
- Import a export receptov na webe.
- Zdieľanie receptov medzi používateľmi. Každý vidí iba svoje recepty.
- Posielanie e-mailov (overenie e-mailu, obnova hesla e-mailom, upozornenia
  pre admina).
- Otvorená registrácia bez schválenia, verejné zverejnenie.
- Zmazanie účtu aj s dátami (admin môže používateľa iba zablokovať).
- Vlastná doména. Dá sa doplniť neskôr bez zmeny kódu, okrem nastavenia
  návratovej adresy Google.

## Čo by bolo zlyhaním, aj keby to technicky fungovalo

- Prihlásenie alebo registrácia sú pre rodičov a starých rodičov príliš
  zložité.
- Niekto neschválený vidí cudzie recepty alebo obrázky.
- Web prestane fungovať, lebo narazil na limit bezplatného plánu
  (výpočtový čas, zápisy do KV, miesto).
- Cloudflare si vynúti platobnú kartu (napríklad kvôli R2 alebo plánu
  Workers Paid).

## Obmedzenia

- **Bezplatný plán Cloudflare bez karty.** Preto sa **nepoužíva R2**, lebo
  vyžaduje kartu. Limity, na ktoré treba dávať pozor:
  - Workers: asi **10 ms výpočtového času (CPU)** na požiadavku,
    100 000 požiadaviek denne. Statické súbory (stránky webu) sa do limitu
    požiadaviek nerátajú.
  - KV: **1 GB** spolu, **1 000 zápisov a 1 000 zmazaní denne** na celý účet,
    jedna hodnota najviac 25 MB.
  - D1: 5 GB, 5 miliónov čítaní a 100 000 zápisov denne.
- AI kľúč (Gemini) zostáva iba na existujúcom serveri `recepty-extract`.
- Rozhranie je v slovenčine. Web musí fungovať na počítači aj v prehliadači
  v mobile.
- Vývojár pracuje na Windowse a pozná Javu. Plán má obsahovať krátke
  vysvetlenia vecí z TypeScriptu, Reactu a Cloudflare, ktoré nepozná, ako aj
  kroky, ktoré urobí sám (Google Cloud, nasadenie, tajné kľúče).
- Každý nástroj nainštalovaný do počítača sa zapisuje do `INSTALLED.md`
  spolu s príkazom na odinštalovanie.

## Zvažované prístupy

### Webové rozhranie

| Možnosť | Za | Proti |
|---|---|---|
| A) Expo aplikácia prerobená pre web (react-native-web) | Hotové obrazovky a formulár surovín a krokov. | Pod obrazovkami treba vymeniť celú dátovú vrstvu (SQLite, súbory v telefóne). Web a mobil by na seba ťahali, hoci majú byť samostatné. Výsledok sa nespráva ako normálny web. |
| **B) Nová webová aplikácia (React + Vite) v `web/`, zdieľa iba `core/`** *(zvolené)* | Úplne oddelená od mobilu. Logika z `core/` (prepočet, jednotky, vyhľadávanie, kategórie, kontrakt importu, dlaždice obrázkov) sa použije bez zmeny. Normálny web. | Obrazovky a formulár treba napísať znova. |

**Zvolená je B.** Rozhodlo, že mobil má zostať samostatný. Pri A by ho bolo
treba rozobrať.

### Prihlasovanie

| Možnosť | Za | Proti |
|---|---|---|
| Cloudflare Access (jednorazový kód e-mailom) | Žiadny kód na prihlasovanie. | Prihlasovacia stránka od Cloudflare, nedá sa pridať schvaľovanie žiadostí jedným klikom. Vývojár chce vlastné prihlasovanie. |
| Knižnica (napr. Better Auth) | Veľa hotových funkcií. | Veľký balík a hashovanie hesla v JavaScripte presahujú limit 10 ms CPU v bezplatnom pláne. |
| **Vlastné malé prihlasovanie** *(zvolené)* | Heslo cez WebCrypto (natívne, rýchle), Google cez OAuth, session v cookie. Malé, zmestí sa do limitov, presne podľa toho, čo chceme. | Bezpečnosť je na nás. Treba ju dôkladne otestovať. |

### Úložisko obrázkov

R2 by bolo prirodzené, ale vyžaduje platobnú kartu. **Vývojár určil Workers
KV.**

## Architektúra

```
┌────────────── Prehliadač ──────────────┐
│  React aplikácia (Vite), slovenčina    │
│  zmenšuje a delí obrázky pred nahraním │
└───────────────┬────────────────────────┘
                │ HTTPS, cookie session
┌───────────────▼──── Worker `recepty-web` (web/) ─────────────────┐
│  statické súbory aplikácie (Workers Static Assets)               │
│  /api/auth/*   registrácia, prihlásenie, Google OAuth, odhlásenie│
│  /api/admin/*  používatelia: schváliť, zamietnuť, blokovať, reset│
│  /api/recipes, /api/categories, /api/images/:id                  │
│  /api/extract  limit na používateľa → service binding            │
│  D1: používatelia, sessions, recepty, kategórie, počítadlá       │
│  KV: obrázky                                                     │
└───────────────┬──────────────────────────────────────────────────┘
                │ service binding (+ APP_TOKEN)
┌───────────────▼──── Worker `recepty-extract` (server/, bez zmeny) ┐
│  POST /extract → Gemini                                           │
└───────────────────────────────────────────────────────────────────┘
```

- **Nový priečinok `web/`** ako ďalší npm workspace vedľa `core`, `server`
  a `app`. Obsahuje frontend (React + Vite) aj Worker s API. Nasadzuje sa ako
  jeden Worker so statickými súbormi.
- **Import cez AI** volá existujúci `recepty-extract` cez *service binding*
  (priame volanie medzi Workermi, zadarmo). Import tak beží v samostatnej
  požiadavke s vlastným limitom CPU. `recepty-extract` sa nemení, web posiela
  rovnaký `Authorization: Bearer <APP_TOKEN>` ako mobil.

## Používatelia a prihlasovanie

### Stavy účtu

`pending` (čaká) → `approved` (schválený) alebo `rejected` (zamietnutý).
Schválený môže byť neskôr `blocked` (zablokovaný) a znova schválený.

- **Čaká:** po prihlásení vidí iba stránku „Čakáš na schválenie. Daj vedieť
  správcovi.“ a tlačidlo Odhlásiť.
- **Zamietnutý:** vidí „Prístup bol zamietnutý.“ Znova sa zaregistrovať
  s rovnakým e-mailom nemôže. Admin ho môže neskôr schváliť.
- **Zablokovaný:** všetky jeho sessions sa zrušia, po prihlásení vidí to isté
  ako zamietnutý. Recepty mu zostávajú.
- **Admin** je bežný účet, ktorého e-mail je v premennej `ADMIN_EMAIL`
  v `wrangler.toml`. Má menu „Používatelia“. Práva admina a automatické
  schválenie dostane účet iba vtedy, keď sa s týmto e-mailom prihlási
  **cez Google** (`email_verified`). Registrácia heslom na e-mail admina
  skončí ako bežná čakajúca žiadosť. Inak by si ktokoľvek, kto pozná e-mail
  admina, mohol pred ním zaregistrovať heslom a hneď získať práva admina,
  lebo registrácia heslom e-mail neoveruje. Po prvom prihlásení cez Google
  si admin môže nastaviť aj heslo.

### E-mail a heslo

- Registrácia: e-mail, meno (ako ho uvidí admin) a heslo s aspoň 8 znakmi.
  E-mail sa ukladá malými písmenami a overuje sa iba jeho tvar, nie že
  existuje. Overenie robí admin pri schvaľovaní.
- Heslo sa hashuje cez **PBKDF2-SHA256 z WebCrypto** s náhodnou soľou.
  Počet iterácií je čo najvyšší, aby prihlásenie stále prešlo v limite CPU
  bezplatného plánu. Workers povolia najviac 100 000. Staviteľ hodnotu
  odmeria na nasadenom Workeri a zapíše ju do hashu, aby sa dala neskôr
  zvýšiť.
- Ochrana proti hádaniu hesla: po 10 neúspešných pokusoch pre jeden e-mail
  za 15 minút sa ďalšie pokusy odmietnu (počítadlo v D1).
- Zmena hesla: prihlásený používateľ s heslom si ho zmení na stránke Účet
  (zadá staré aj nové heslo).

### Účet Google

- Štandardný OAuth 2.0 *authorization code* tok s PKCE a parametrom `state`,
  rozsahy `openid email profile`. Z ID tokenu sa berie `sub`, `email`,
  `email_verified` a `name`.
- **Prepojenie účtov:** registrácia heslom e-mail neoveruje, kým Google
  ho overí. Preto sa prihlásenie cez Google s overeným e-mailom, ku ktorému
  už existuje účet s heslom, správa takto:
  - **Schválený účet:** admin ho pri schvaľovaní overil, takže ide o ten
    istý účet. Google sa k nemu pripojí, heslo aj stav zostanú.
  - **Čakajúci alebo zamietnutý účet iba s heslom:** nikto ho neoveril.
    Mohol ho vytvoriť niekto cudzí s cudzím e-mailom. Prihlásenie cez Google
    ho prevezme: heslo a všetky sessions sa zmažú a účet sa vráti do stavu
    *čaká*, takže ho admin uvidí ako novú žiadosť (cez Google). Skutočný
    majiteľ e-mailu tak nemôže byť zablokovaný cudzou registráciou.
  - Kto má účet cez Google, si môže v Účte nastaviť heslo.
- Admin stránka pri žiadosti zobrazí, či prišla cez Google (e-mail overený)
  alebo heslom (neoverený), s krátkou pripomienkou overiť si u človeka, že
  žiadosť poslal on.
- Google projekt (robí vývojár, plán to popíše krok za krokom): OAuth
  consent screen typu *External*, publikovaný (*In production*). Pri
  rozsahoch `openid email profile` nie je potrebné overenie od Google.
  Režim *Testing* nepoužívať, lebo by každého človeka bolo treba pridávať aj
  v Google konzole. Návratová adresa je
  `https://recepty-web.<účet>.workers.dev/api/auth/google/callback`, plus
  lokálna adresa na vývoj.

### Session

- Náhodný token v cookie (`HttpOnly`, `Secure`, `SameSite=Lax`). V D1 sa
  ukladá iba jeho hash.
- Platnosť 30 dní od posledného použitia. Predĺženie sa zapisuje najviac
  raz denne, aby sa šetrili zápisy.
- Odhlásenie zmaže session. Zablokovanie alebo zamietnutie zmaže všetky
  sessions používateľa.
- API prijíma iba JSON. Požiadavky, ktoré menia dáta, musia mať vlastnú
  hlavičku (napr. `X-Requested-With`). V kombinácii so `SameSite=Lax` to
  chráni proti CSRF.

### Zabudnuté heslo (bez e-mailov)

- Admin v zozname používateľov klikne „Odkaz na nové heslo“. Dostane
  jednorazový odkaz platný 24 hodín, ktorý skopíruje a pošle človeku sám
  (WhatsApp, SMS…).
- V D1 sa ukladá iba hash tokenu. Po nastavení nového hesla sa token zneplatní
  a všetky sessions používateľa sa zrušia.
- Funguje aj pre účet iba cez Google: nastaví si heslo.

### Admin stránka „Používatelia“

```
Používatelia
─ Čakajú na schválenie (2) ─────────────────────────────
  Jana Nováková  jana.novakova@gmail.com  Google  dnes 14:02   [Schváliť] [Zamietnuť]
  Peter          peter@example.sk         heslo   včera 20:15  [Schváliť] [Zamietnuť]
─ Schválení (5) ────────────────────────────────────────
  Mama           mama@...    Google   12 receptov   [Odkaz na nové heslo] [Zablokovať]
─ Zamietnutí a zablokovaní (1) ─────────────────────────
  ...                                              [Schváliť]
```

- V menu je pri položke „Používatelia“ počet čakajúcich žiadostí.
- Admin nemôže zablokovať ani zamietnuť sám seba.
- Schválenie, zamietnutie a zablokovanie sa dajú vrátiť (Schváliť).

## Recepty

- **Formát** je rovnaký ako v mobile (`Recipe` z pôvodného návrhu
  a `core/`). Každý recept a kategória patrí jednému používateľovi
  (`user_id`). Každý dotaz na API filtruje podľa prihláseného používateľa.
- **Kategórie:** pri schválení dostane používateľ predvolené kategórie
  z `core/` (`DEFAULT_CATEGORIES`). Ďalej sa správajú ako v mobile.
- **Obrázky** (fotka jedla, originálne screenshoty) sa ukladajú do KV pod
  kľúčom s ID používateľa. Servíruje ich `/api/images/:id` iba vlastníkovi.
  Hlavičky povolia súkromnú cache v prehliadači, obrázok sa nemení.
  - Prehliadač pred nahraním obrázok zmenší a skomprimuje (orientačne
    1600 px na dlhšiu stranu, JPEG alebo WebP, okolo 200 KB). Dlhé
    screenshoty na import sa delia na dlaždice ako v mobile (`core/tiles`).
  - Pri zmazaní receptu alebo obrázka sa obrázok zmaže aj z KV.
  - Fotku jedla z importu cez odkaz (`photoUrl`) stiahne Worker pri uložení
    receptu a uloží ju do KV. Ak sa to nepodarí, recept sa uloží bez fotky.
- **Vyhľadávanie, prepočet porcií a zaokrúhľovanie** sa robí v prehliadači
  pomocou `core/`, rovnako ako v mobile. Pre pár stoviek receptov na
  používateľa stačí načítať zoznam naraz.

## Import cez AI

- Rovnaké tri cesty ako v mobile: **obrázky** (jeden alebo viac, výber
  súborov alebo fotoaparát v mobile), **text** a **odkaz**. Všetky končia
  formulárom na kontrolu pred uložením. Pri obrázkoch sú originály viditeľné
  vedľa formulára.
- `/api/extract` skontroluje **denný limit na používateľa** (premenná
  `USER_DAILY_EXTRACT_LIMIT`, predvolene 20; počítadlo v D1) a pošle
  požiadavku cez service binding do `recepty-extract`. Odpovede a chyby
  (`not_a_recipe`, `url_unreadable`, `rate_limited`…) sa zobrazia ľudsky ako
  v mobile (`app/src/import/messages.ts` slúži ako vzor textov).
- **Spoločný denný limit:** `recepty-extract` má celkový limit `DAILY_LIMIT`
  (dnes 50), ktorý sa delí s mamou v mobile. Plán má upozorniť, že ho treba
  zvýšiť (napr. na 200) a že bezplatný plán Gemini má vlastný denný limit.

## Obrazovky

1. **Prihlásenie / Registrácia:** „Prihlásiť sa cez Google“, alebo e-mail
   a heslo. Prepínač na registráciu.
2. **Čakáš na schválenie** / **Prístup zamietnutý.**
3. **Zoznam receptov:** vyhľadávanie, záložky kategórií, zoznam s fotkou,
   tlačidlo „Pridať recept“.
4. **Pridať recept:** Obrázky / Vložiť text / Vložiť odkaz / Vyplniť ručne.
5. **Čítam recept…** s chybami a možnosťou skúsiť znova alebo vyplniť
   ručne.
6. **Formulár** na kontrolu, úpravu a ručné pridanie receptu.
7. **Detail receptu:** ako v mobile. Obrazovka nezhasne (Screen Wake Lock
   API, ak ho prehliadač podporuje).
8. **Kategórie.**
9. **Účet:** meno, e-mail, zmena alebo nastavenie hesla, odhlásenie.
10. **Nové heslo** (z odkazu od admina).
11. **Používatelia** (iba admin).

Rozloženie sa prispôsobí mobilu aj počítaču. Na počítači stačí obsah
v stĺpci rozumnej šírky.

## Nasadenie a nastavenia

- `web/wrangler.toml`: Worker `recepty-web`, statické súbory, D1, KV,
  service binding na `recepty-extract`, premenné `ADMIN_EMAIL`
  a `USER_DAILY_EXTRACT_LIMIT`.
- Tajné hodnoty (`wrangler secret put`): `GOOGLE_CLIENT_ID`,
  `GOOGLE_CLIENT_SECRET`, `EXTRACT_APP_TOKEN` (rovnaký ako `APP_TOKEN`
  v `recepty-extract`).
- Schéma D1 cez migrácie Wrangler (`migrations/`).
- `web/README.md` po slovensky v štýle `server/README.md`: lokálny vývoj,
  prvé nasadenie, nastavenie Google, zmena admina.

## Kroky, ktoré urobí vývojár sám

1. Vytvoriť D1 databázu a KV namespace (príkazy Wrangler, `id` zapísať do
   `wrangler.toml`).
2. Google Cloud: projekt, consent screen, OAuth klient typu Web application,
   návratové adresy, publikovať.
3. Nastaviť tajné hodnoty a nasadiť.
4. Prihlásiť sa **cez Google** účtom z `ADMIN_EMAIL`, pozvať prvých ľudí
   a schváliť ich.
5. Zvážiť zvýšenie `DAILY_LIMIT` v `recepty-extract`.

## Rozhodnutia navrhovateľa (na kontrolu)

- Admin je bežný účet určený premennou `ADMIN_EMAIL`, nie samostatné
  prihlásenie. Práva admina vzniknú iba pri prihlásení cez Google.
- Zamietnutý človek sa nemôže znova zaregistrovať heslom s rovnakým
  e-mailom, admin ho však môže dodatočne schváliť. Prihlásenie cez Google
  zamietnutý účet iba s heslom prevezme a vráti medzi čakajúce.
- Google a heslo s rovnakým e-mailom tvoria jeden účet, ak ho admin už
  schválil. Neschválený účet iba s heslom prevezme Google.
- Sessions sú v D1, nie v KV, aby obmedzené zápisy do KV zostali pre obrázky.
- Limit importov je 20 na používateľa za deň a dá sa zmeniť bez kódu.
- Pri registrácii heslom sa e-mail neoveruje, overí ho admin pri schvaľovaní.
- Predvolené kategórie dostane používateľ pri schválení.

## Čo je na staviteľovi

- Knižnice pre frontend (router, formuláre, štýly), smerovanie v API (napr.
  Hono alebo vlastné), štruktúra projektu a vzhľad.
- Presná schéma D1 a tvar API.
- Počet iterácií PBKDF2 podľa merania, detaily zmenšovania obrázkov.
- Či sa časti formulára prevezmú z `app/` ako vzor (bez zdieľania kódu
  s mobilom).
- Testy: hlavne prihlasovanie a session, prepojenie Google s účtom s heslom,
  prechody stavov účtu, oddelenie dát medzi používateľmi (nikto nevidí cudzí
  recept ani obrázok), limit importov a admin API dostupné iba adminovi.
