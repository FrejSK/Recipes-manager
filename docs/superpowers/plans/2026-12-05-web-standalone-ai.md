# Web bez `recepty-extract` – plán implementácie

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Worker `recepty-web` rozpoznáva recepty sám (Gemini), bez service bindingu na `recepty-extract`, takže web funguje po samostatnom nasadení.

**Architecture:** Moduly rozpoznávania zo `server/src` sa skopírujú do `web/src/worker/extract/` (aj s testami). Route `/api/extract` po kontrole limitov zavolá extraktor priamo. Extraktor sa do aplikácie dostáva cez `AppDeps`, aby sa dal v testoch nahradiť.

**Tech Stack:** ako doteraz + `@google/genai` a `entities` (rovnaké verzie ako `server/package.json`).

**Spec:** `docs/superpowers/specs/2026-12-05-web-app-design.md` (sekcie „Obmedzenia“, „Architektúra“, „Import cez AI“, „Nasadenie a nastavenia“, zmena 2026-12-05)

## Global Constraints

- `server/`, `app/` a `core/` sa nemenia. Z `core/` sa iba importuje.
- Žiadny service binding, žiadny `EXTRACT`, žiadny `EXTRACT_APP_TOKEN` nikde vo `web/` (kód, testy, konfigurácia, dokumentácia).
- Tajná hodnota `GEMINI_API_KEY`; premenné `GEMINI_MODEL = "gemini-3.6-flash"`, `GEMINI_FALLBACK_MODEL = "gemini-3.8-flash"` (`""` = bez záložného modelu), `USER_DAILY_EXTRACT_LIMIT = "20"`, `TOTAL_DAILY_EXTRACT_LIMIT = "100"`.
- Oba limity sú v D1 (UTC deň `YYYY-MM-DD`), nie v KV. Kontrola a započítanie oboch limitov je jeden atomický SQL príkaz.
- Telo požiadavky sa validuje `ExtractRequestSchema` z core pred započítaním limitu (zlé telo limit neminie).
- Chyby `{ "error": "<kód>" }` so statusom z `ERROR_STATUS` (core). Výnimka extraktora → `502 ai_failed` + `console.error`.
- Rozhranie a texty klienta sa nemenia (kódy chýb sú rovnaké).

## Review Focus

1. **Celkový strop:** dvaja používatelia spolu vyčerpajú `TOTAL_DAILY_EXTRACT_LIMIT` → ďalší import ktoréhokoľvek z nich dostane 429 a extraktor sa nezavolá → test v Task 1.
2. **Zlé telo** neminie limit ani nezavolá AI → test v Task 1.
3. **Výnimka z Gemini** (sieť, timeout) skončí 502 `ai_failed`, nie 500 → test v Task 1.
4. **Prepísané testy rozpoznávania** (JSON-LD `@graph`, pole `@type`, stránka bez JSON-LD, odkaz zo sociálnej siete) prechádzajú aj vo `web/` → testy v Task 1.
5. **Nasadenie bez `recepty-extract`:** `wrangler.toml` neobsahuje `[[services]]` a build prejde → kontrola v Task 1.

---

### Task 1: Rozpoznávanie receptu priamo vo Workeri

**Files:**
- Create: `web/src/worker/extract/{ai,extract,fetch-page,html-text,jsonld,prompt,log}.ts` (kópie zo `server/src/` s upravenými importmi), `web/migrations/0002_extract_total.sql` (len ak ho zvolený SQL príkaz potrebuje)
- Modify: `web/package.json`, `web/src/worker/env.ts`, `web/src/worker/app.ts`, `web/src/worker/limits.ts`, `web/src/worker/routes/extract.ts`, `web/wrangler.toml`, `web/.dev.vars.example`, `web/test/worker/fakes.ts`, `web/test/worker/extract.test.ts`, `web/test/worker/limits.test.ts`
- Test (kópie zo `server/test/` s upravenými importmi): `web/test/worker/extract/{extract,html-text,jsonld}.test.ts`, `web/test/worker/fixtures/*.html`

**Interfaces:**
- `extract/extract.ts`: `ExtractResult = { ok: true; data: ExtractResponse } | { ok: false; error: ExtractErrorCode }` (definované tu, nie v handleri); `extract(req, { ai, fetchPage })` bez zmeny správania.
- `env.ts`: `Env` bez `EXTRACT` a `EXTRACT_APP_TOKEN`, pribudne `GEMINI_API_KEY: string`, `GEMINI_MODEL: string`, `GEMINI_FALLBACK_MODEL?: string`, `TOTAL_DAILY_EXTRACT_LIMIT: string`.
- `AppDeps` pribudne `makeExtractor: (env: Env) => (req: ExtractRequest) => Promise<ExtractResult>`; predvolená implementácia vytvorí `createGeminiAI(env.GEMINI_API_KEY, env.GEMINI_MODEL || DEFAULT_MODEL, undefined, { fallbackModel: env.GEMINI_FALLBACK_MODEL })` a `fetchPage` (presne ako `server/src/index.ts`).
- `limits.ts`: `takeExtractQuota(db, userId, userLimit: number, totalLimit: number, now: Date): Promise<boolean>` – jeden atomický príkaz, ktorý započíta import iba vtedy, keď je používateľ pod `userLimit` A súčet dňa pod `totalLimit`; limit ≤ 0 → false.
- `routes/extract.ts`: validácia → `takeExtractQuota` (429 `rate_limited`) → `c.get('deps').makeExtractor(c.env)(req)` → ok: 200 `ExtractResponse`; chyba: `ERROR_STATUS[code]`; výnimka: 502 `ai_failed`.

- [ ] **Step 1:** Skopíruj moduly a testy zo `server/` (vrátane fixtures), uprav importy, pridaj závislosti `@google/genai` a `entities`. Spusti `npm test -w web -- extract/` → skopírované testy PASS.
- [ ] **Step 2: Failing testy** v `limits.test.ts` a `extract.test.ts`:
  - `takeExtractQuota`: používateľ s limitom 2 → tretí false; dvaja používatelia, `totalLimit = 3` → štvrtý import (ktoréhokoľvek) false a počítadlá sa nezmenili; nový deň → znova true; `userLimit` 0 alebo `totalLimit` 0 → false.
  - route: úspech → 200 a telo z extraktora; `{ok:false, error:'not_a_recipe'}` → 422; výnimka → 502 `ai_failed` (console.error spy); zlé telo → 400 a extraktor sa nevolal; celkový strop vyčerpaný → 429 a extraktor sa nevolal; `pending` → 403.
- [ ] **Step 3:** → FAIL. **Step 4:** implementuj, odstráň `EXTRACT`/`EXTRACT_APP_TOKEN` z kódu, testov, `wrangler.toml` (`[[services]]`) a `.dev.vars.example` (pribudne `GEMINI_API_KEY=`); do `[vars]` pridaj `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL`, `TOTAL_DAILY_EXTRACT_LIMIT` s komentármi. **Step 5:** `npm test -w web`, `npm run typecheck -w web`, `npm run build -w web` → PASS; `grep -rn "EXTRACT_APP_TOKEN\|recepty-extract\|EXTRACT:" web/src web/test web/wrangler.toml` → nič.
- [ ] **Step 6: Commit** `feat(web): recognise recipes in the web worker without recepty-extract`

---

### Task 2: Dokumentácia nasadenia

**Files:**
- Modify: `web/README.md`, `docs/follow-ups.md` (sekcia „Web“), `README.md` (ak spomína prepojenie webu so `server/`)

- [ ] **Step 1:** `web/README.md`:
  - Predpoklady: Cloudflare účet, Google účet, Gemini API kľúč z https://aistudio.google.com/apikey (stačí bezplatný plán; prevezmi poznámku o ochrane údajov zo `server/README.md`). Bez zmienky o `recepty-extract`.
  - Lokálny vývoj: jeden server (`npm.cmd run dev -w web`), `.dev.vars` s `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GEMINI_API_KEY`.
  - Poradie nasadenia: K1 (login, D1, KV, id do `wrangler.toml`, `ADMIN_EMAIL`) → `db:migrate:remote` → `deploy` (vypíše adresu) → K2 Google (návratová adresa z vypísanej adresy) → K3 tajné hodnoty `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GEMINI_API_KEY` (platia hneď, nové nasadenie netreba) → prvé prihlásenie správcu cez Google → K5 meranie CPU pred pozvaním ľudí.
  - K4: `USER_DAILY_EXTRACT_LIMIT` a `TOTAL_DAILY_EXTRACT_LIMIT` v `wrangler.toml`, zmena = nové nasadenie; bezplatný Gemini má vlastný denný limit.
  - Sledovanie limitov: bez zmienky o `LIMITS` v `recepty-extract`.
  - Upratovanie: bez zmien.
- [ ] **Step 2:** `docs/follow-ups.md`, sekcia „Web“: rovnaké poradie krokov (K5 až po nasadení, pred pozvaním ľudí), kontrolný zoznam ručnej skúšky bez krokov so `recepty-extract` a s jedným importom so zlým `GEMINI_API_KEY` (očakávaná hláška „Recept sa nepodarilo prečítať…“).
- [ ] **Step 3:** `grep -rn "recepty-extract\|EXTRACT_APP_TOKEN\|service binding" web/README.md docs/follow-ups.md` → nič (okrem prípadnej vety, že web od `recepty-extract` nezávisí).
- [ ] **Step 4: Commit** `docs(web): standalone deployment guide`
