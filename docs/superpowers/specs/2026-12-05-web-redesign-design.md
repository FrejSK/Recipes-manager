# Recepty na webe: nový vzhľad

Dátum: 2026-12-05

## Prečo

Vývojárovi sa nepáči súčasný vzhľad webu: niektoré farby písma majú slabý
kontrast a nie sú dobre čitateľné. Chce moderný, minimalistický dizajn.

## Rozhodnuté s vývojárom

- **Smer A: teplý, s fotkami.** Krémové pozadie, takmer čierny text, jedna
  tehlová farba na akcie (tlačidlá, vybraný filter, odkazy). Recepty v zozname
  ako dlaždice s veľkou fotkou.
- **Tmavý režim automaticky** podľa nastavenia zariadenia
  (`prefers-color-scheme`).
- Zamietnutý smer B: čiernobiely zoznam s malou fotkou.

## Ciele

- Všetok text a ikony spĺňajú WCAG 2.1 AA: bežný text aspoň 4,5:1, veľký text
  a okraje ovládacích prvkov aspoň 3:1, v oboch režimoch. Žiadny text cez
  `opacity`.
- Viditeľné zameranie klávesnicou (`:focus-visible`) na každom ovládacom prvku.
- **Responzívny, navrhnutý najprv pre mobil** (požiadavka vývojára): plne
  použiteľný od 360 px šírky po desktop, bez vodorovného posúvania stránky.
  Dotykové ciele aspoň 44 px, polia aspoň 16 px písmo (iOS inak približuje).
  - **Mobil (< 640 px):** navigácia ako spodná lišta (Recepty, Kategórie,
    Účet, a Používatelia pre správcu) s jednoduchými ikonami (vložené SVG)
    a popiskami, s `env(safe-area-inset-bottom)`; obsah má dole rezervu, aby
    ho lišta nezakrývala. Horná lišta len s názvom. Mriežka receptov 2 stĺpce
    menších kariet (pri < 380 px môže byť 1 stĺpec). Fotka receptu na celú
    šírku. Tlačidlá formulárov na celú šírku, okraje stránky 16 px.
  - **Tablet a desktop (≥ 640 px):** navigácia v hornej lište vedľa názvu,
    mriežka `auto-fill, minmax(220px, 1fr)`, širšie okraje.
  - Zoznamy (kategórie, používatelia, suroviny, kroky) sa na mobile zalamujú
    pod seba namiesto natláčania do riadku.
- Rešpektuje `prefers-reduced-motion`.

## Nie je cieľom

- Žiadna zmena správania, textov, API ani dát. Testy sa menia len tam, kde
  závisia od štruktúry HTML, nie od správania.
- Žiadne externé písma ani knižnice komponentov (systémové písma, vlastné CSS).

## Vizuálny systém (premenné CSS v `:root`, tmavé hodnoty v `@media (prefers-color-scheme: dark)`)

| Token | Svetlý | Tmavý | Použitie |
| --- | --- | --- | --- |
| `--bg` | `#FAF8F5` | `#1C1917` | pozadie stránky |
| `--surface` | `#FFFFFF` | `#262220` | karty, polia |
| `--surface-2` | `#F3EFEA` | `#2F2A27` | jemné plochy, zástupca fotky |
| `--text` | `#1C1917` | `#F5F5F4` | text |
| `--text-2` | `#57534E` | `#D6D3D1` | doplnkový text |
| `--text-3` | `#6B645E` | `#A8A29E` | popisky, metadáta (stále ≥ 4,5:1) |
| `--border` | `#E7E5E4` | `#3A3431` | jemné deliace čiary |
| `--border-strong` | `#A8A29E` | `#78716C` | okraje polí a tlačidiel (≥ 3:1) |
| `--accent` | `#9A3412` | `#F08A5D` | hlavné tlačidlo, vybraný filter |
| `--accent-hover` | `#7C2D12` | `#F5A37E` | |
| `--on-accent` | `#FFFFFF` | `#1C1917` | text na `--accent` |
| `--accent-text` | `#9A3412` | `#F5A37E` | odkazy, textové tlačidlá |
| `--accent-soft` | `#FBEDE5` | `#3B2419` | jemné zvýraznenie (pridávacie karty, oznamy) |
| `--danger` | `#B42318` | `#F87171` | mazanie, chyby |
| `--success` | `#166534` | `#4ADE80` | |

Hodnoty sú východisko; implementácia ich smie upraviť, ak výpočet kontrastu
ukáže, že niektorá dvojica nespĺňa ciele.

- **Písmo:** systémové bezpätkové (`system-ui, -apple-system, "Segoe UI",
  Roboto, sans-serif`); nadpisy receptov pätkové (`ui-serif, Georgia,
  "Times New Roman", serif`) pre teplý, kuchársky dojem. Základ 16 px,
  riadkovanie 1,6. Nadpisy hrubé 650–700.
- **Tvary:** polia a tlačidlá polomer 10 px, karty 16 px, štítky ako „pilulky“.
  Tiene len veľmi jemné na kartách (alebo žiadne), žiadne prechody farieb.
- **Rozloženie:** horná lišta (názov + navigácia), obsah s max. šírkou ~1040 px
  pre zoznam a ~720 px pre čítanie receptu a formuláre. Zoznam receptov ako
  mriežka kariet (`auto-fill, minmax(220px, 1fr)`), fotka 4:3 s `object-fit:
  cover`; recept bez fotky má pokojného zástupcu na `--surface-2`.
- **Detail receptu:** veľká fotka so zaoblením, pätkový nadpis, riadok
  metadát, suroviny v karte, postup s číslovanými krokmi (číslo v
  akcentovom krúžku).
- **Formuláre:** polia 44 px, jasný popis nad poľom, `:focus-visible` krúžok
  v akcentovej farbe.

## Prístupy

- **Prepísať `web/src/client/styles.css` s premennými CSS** *(zvolené)*:
  malý rozsah, žiadna nová závislosť, tmavý režim zadarmo cez premenné.
- Tailwind alebo knižnica komponentov: väčšia zmena nástrojov a markupu pre
  malú aplikáciu, zamietnuté.

## Zmena 2026-12-05: kategórie bez samostatnej stránky

Vývojárovi sa nepáči samostatná stránka len na kategórie. Rozhodnuté:
kategórie sa spravujú tam, kde sa používajú, a záložka Kategórie zmizne
(v hornej aj spodnej lište). Adresa `/kategorie` presmeruje na zoznam
receptov. API kategórií sa nemení.

- **Zoznam receptov, rad filtrov:** za štítkami kategórií je štítok
  „+ Nová“. Klik ho zmení na malé pole (Enter uloží, Esc zruší). Na konci
  radu je textové tlačidlo „Upraviť“, ktoré prepne štítky do režimu úprav:
  každý štítok má tlačidlá „Premenovať {názov}“ (ceruzka) a „Zmazať
  {názov}“ (krížik) a tlačidlo sa zmení na „Hotovo“. Premenovanie prebieha
  priamo v štítku. Zmazanie sa potvrdzuje rovnakou otázkou ako doteraz
  („Zmazať kategóriu „…“? Recepty v nej ostanú.“). V režime úprav sa
  nefiltruje; ak sa zmaže práve vybraná kategória, filter sa vráti na
  „Všetko“.
- **Formulár receptu, výber kategórií:** za štítkami je „+ Nová
  kategória“. Klik ho zmení na pole; uložená kategória sa pridá do zoznamu
  a hneď sa vyberie pre tento recept.
- Texty chýb ostávajú („Kategóriu sa nepodarilo uložiť.“, „Kategóriu sa
  nepodarilo zmazať.“, „Kategórie sa nepodarilo načítať.“), zobrazené pri
  danom rade štítkov ako `role="alert"`. Názov sa oreže, prázdny sa
  neuloží, najviac 50 znakov.
- Všetko ovládateľné klávesnicou, dotykové ciele aspoň 44 px, na mobile sa
  štítky zalamujú.
