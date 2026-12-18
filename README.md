# Ateliér Zajíček – návod k webu

Web **atelierzajicek.cz** se sestavuje sám. Když na GitHubu nahraješ nebo upravíš soubor, za 1–2 minuty je změna na webu. Průběh vidíš v záložce **Actions**: žlutá tečka znamená, že se web sestavuje, zelená fajfka, že je hotovo.

Nahrávání: v příslušné složce **Add file → Upload files**, dole **Commit changes**. Úprava textu: otevři soubor, klikni na tužku, uprav ho a dej **Commit changes**. Mazání: otevři soubor, klikni na tři tečky vpravo nahoře, vyber **Delete file** a dej **Commit changes**.

## Fotky v galerii – složka `fotky`

Každá podsložka je jedna kategorie (filtr nad galerií):
- `portrety` = Portréty a lidé
- `architektura` = Architektura a prostor
- `priroda` = Příroda
- `volna-tvorba` = Volná tvorba
- `design` = Design
- `video` = Video

Web si fotky zmenší sám. Nahrávej JPG, ideálně s delší stranou kolem 3000 px. Přes web jde nahrát soubor do 25 MB. Fotky z iPhonu (HEIC) web převede.

- **Pořadí:** číslo na začátku názvu souboru (`1_Poutník.jpg`, `2_…`). Fotky bez čísla jdou za očíslované.
- **Název, rok a kontext:** soubor `nazvy.txt` ve složce kategorie, jeden řádek na fotku: `soubor.jpg = Název | rok | kontext`. Jak psát kontext, najdeš v `fotky/JAK-PSAT-POPISKY.txt`.
- **Skrýt fotku bez smazání:** v kořeni webu vytvoř `skryte.txt` a napiš do něj cestu k fotce, například `portrety/Eva.jpg`. Jedna fotka na řádek.
- **Videa:** soubory MP4 patří do `fotky/video`. Videa z YouTube nebo Vimea zapiš do `fotky/video/videa.txt` ve tvaru `Název | odkaz`.

## Úvodní prezentace – `uvod.txt`

Jedna fotka na řádek, v pořadí, v jakém se střídají. Za svislou čarou jde posunout výřez: `pc 30` posune výřez na počítači nahoru nebo dolů, `mobil 70` posune výřez na mobilu doleva nebo doprava. Řádek `Pás:` určuje fotku v tmavém pásu. Návod je přímo v souboru.

## Projekty – složka `projekty`

Jeden projekt = jedna složka. Číslo na začátku názvu složky určuje pořadí (`01_hefaiston`, `02_kafeza`, …).
- **Nový projekt:** zkopíruj `projekty/_vzor` a přejmenuj ho.
- **Fotky v projektu:** pořadí určuje číslo na začátku názvu (`1_`, `2_` …). První fotka je titulní.
- **Text projektu:** `projekt.txt` (název, podtitul, obor, klient, role, rok, pod čarou `---` samotný text).
- **Popisky pod fotkami:** `nazvy.txt` (nepovinné).
- **PDF:** web z něj udělá tlačítko ke stažení.

## Angličtina (`/en/`)

Anglická verze se sestaví sama z české.
- **Texty stránky:** `preklad-en.txt`, ve tvaru `česky ==> anglicky`.
- **Názvy a popisky fotek a recenze:** `preklad-fotky-en.txt`. Když přidáš fotku nebo recenzi, doplň sem její překlad. Co chybí, zůstane v angličtině česky a v záložce Actions se to vypíše.
- **Projekty:** `projekt-en.txt` ve složce projektu.

## Další soubory

| Soubor | K čemu je |
|---|---|
| `index.html` | texty hlavní stránky (O mně, praxe, kontakt) |
| `recenze.txt` | recenze klientů, jeden řádek ve tvaru `Jméno \| text` |
| `profil.jpg` | autoportrét v sekci O mně (nový soubor se stejným názvem starý nahradí) |
| `og.jpg` | náhled webu při sdílení odkazu |
| `hero.jpg`, `hero-m.jpg` | záloha úvodu, kdyby `uvod.txt` byl prázdný |
| `404.html` | stránka „nic tu není“ se hrou |
| `style.css`, `app.js`, `menu.js` | vzhled a funkce webu |
| `scripts/build.py` | sestavení webu: zmenšení fotek, angličtina, projekty, sitemap |
| `logo/` | ikony webu a zdrojové logo |
| `.github/workflows/web.yml` | automatické sestavení po každé změně |

## Barva stránky

Barva se mění podle skutečného východu a západu slunce v Ostravě (ráno, den, noc). Návštěvník si může kolečkem v hlavičce zapnout světlou nebo tmavou barvu natrvalo.

Náhled konkrétní doby: přidej k adrese `?doba=rano`, `?doba=den` nebo `?doba=noc`.
