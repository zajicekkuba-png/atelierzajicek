import hashlib, json, re, shutil, subprocess, unicodedata
from pathlib import Path
from PIL import ImageStat
from PIL import Image, ImageOps
try:
    from pillow_heif import register_heif_opener
    register_heif_opener()
except Exception:
    pass

ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / "fotky", ROOT / "_site"
ASSETS = {}
SITE_FILES = ["index.html", "404.html", "style.css", "app.js", "menu.js", "profil.jpg", "og.jpg", "hero.jpg", "hero-m.jpg", "fonts/Satoshi-Variable.woff2", "logo/apple-touch-icon.png", "logo/icon-192.png"]
KNOWN = {  # pořadí tady = pořadí kategorií na webu
    "portrety": ("Portréty a lidé", "Fotografie"),
    "produkt": ("Produkty a značky", "Fotografie"),
    "architektura": ("Architektura a prostor", "Fotografie"),
    "priroda": ("Příroda", "Fotografie"),
    "volna-tvorba": ("Volná tvorba", "Fotografie"),
    "design": ("Design", "Design"),
    "video": ("Video", "Video"),
    "reportaz": ("Reportáž", "Fotografie"),
    "ostatni": ("Ostatní", "Fotografie"),
}
VIDEO_EXT = {".mp4", ".webm"}
EXT = {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif", ".tif", ".tiff"}
CAMERA = re.compile(r"^(img|dsc|dscf|dscn|_mg|_dsc|_dsf|dsf|pxl|mvimg|photo|image|gopr|dji|screenshot|snimek|whatsapp|\d|[_a-z]{1,5}\d{3,})", re.I)

def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "x"

def nice(name):
    s = re.sub(r"[-_]+", " ", name).strip()
    return s[:1].upper() + s[1:]

def folder_title(folder, fallback):
    f = folder / "nazev.txt"
    if f.exists():
        text = f.read_text("utf-8").strip()
        if text:
            return text.splitlines()[0].strip()
    return fallback

YEAR = re.compile(r"^(?:19|20)\d{2}(?:\s*[–-]\s*(?:(?:19|20)?\d{2}|současnost|dosud))?$", re.I)

def name_meta(value):
    """„Název | 2024 | Popis“ -> (název, rok, popis).
    Rok i popis jsou nepovinné a nezáleží na pořadí: rok se pozná podle čísla (2024, 2023–2024),
    všechno ostatní za názvem je popis. Prázdná pole a mezery navíc nevadí."""
    parts = [x.strip() for x in (value or "").split("|")]
    title = parts[0] if parts else ""
    year, desc = "", []
    for p in parts[1:]:
        if not p:
            continue
        if not year and YEAR.match(p):
            year = p
        else:
            desc.append(p)
    return title, year, ", ".join(desc)

def norm(s):
    """Porovnání názvů souborů bez ohledu na velká písmena, diakritiku, koncovku,
    číslo pořadí na začátku, „(1)“ na konci a mezery/podtržítka/pomlčky."""
    s = Path(str(s).strip()).name
    s = re.sub(r"\.(jpe?g|png|webp|heic|heif|tiff?|mp4|webm)$", "", s, flags=re.I)
    s = re.sub(r"^\d{1,4}[ _.\-]+", "", s)
    s = re.sub(r"\s*\(\d+\)$", "", s)
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[\s_.\-]+", " ", s).strip()

def load_names(folder):
    """nazvy.txt: na každém řádku  soubor.jpg = Název | rok | popis  (rok a popis nepovinné).
    Řádek se najde i podle názvu, když soubor mezitím přejmenuješ přímo na ten název."""
    names, f = {}, folder / "nazvy.txt"
    if f.exists():
        for line in f.read_text("utf-8-sig").splitlines():
            if line.strip().startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip()
            if k and v:
                names.setdefault(norm(k), v)
                t = name_meta(v)[0]
                if t:
                    names.setdefault("title:" + norm(t), v)
    return names

def find_name(names, path):
    key = norm(path.name)
    return names.get(key) or names.get("title:" + key)

def yt_or_vimeo(url):
    """Vrátí (typ, id, na_výšku) pro odkaz z YouTube nebo Vimea."""
    m = re.search(r"(?:youtu\.be/|youtube\.com/(?:watch\?(?:.*&)?v=|embed/|shorts/|live/))([\w-]{11})", url)
    if m:
        return "yt", m.group(1), "/shorts/" in url
    m = re.search(r"vimeo\.com/(?:video/)?(\d+)", url)
    if m:
        return "vimeo", m.group(1), False
    return None

def load_videos(folder, cat):
    """videa.txt: na každém řádku  Název | odkaz na YouTube nebo Vimeo. Nahoře = nejnovější."""
    f, out = folder / "videa.txt", []
    if not f.exists():
        return out
    lines = [l.strip() for l in f.read_text("utf-8").splitlines() if l.strip() and not l.strip().startswith("#")]
    base = added_time(f)
    for i, line in enumerate(lines):
        title, _, url = line.rpartition("|") if "|" in line else ("", "", line)
        found = yt_or_vimeo(url.strip())
        if not found:
            continue
        kind, vid, tall = found
        w, h = (900, 1600) if tall else (1600, 900)
        thumb = f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg" if kind == "yt" else ""
        out.append({"full": thumb, "thumb": thumb, "w": w, "h": h, "tw": w, "th": h, "cat": cat,
                    "title": title.strip(), "proj": None, "t": base + len(lines) - i, "name": f"~video{i:03d}", "vid": {"type": kind, "id": vid}})
    return out

def video_file(path, cat, out_dir, names):
    """Krátké video (.mp4/.webm) přímo na webu – do 25 MB."""
    key = hashlib.sha1(str(path.relative_to(ROOT)).encode()).hexdigest()[:12]
    out_dir.mkdir(exist_ok=True)
    dest = out_dir / f"{key}{path.suffix.lower()}"
    shutil.copy2(path, dest)
    order, clean = split_order(path.stem)
    own_title, year, desc = name_meta(find_name(names, path))
    title = own_title or ("" if CAMERA.match(clean) else nice(clean))
    return {"full": "", "thumb": "", "w": 1600, "h": 900, "tw": 1600, "th": 900, "cat": cat, "title": title,
            "proj": None, "t": added_time(path), "o": order, "y": year, "d": desc, "name": path.stem.lower(), "vid": {"type": "file", "src": f"video/{dest.name}"}}

def load_reviews():
    """recenze.txt: jedna recenze na řádek ve tvaru  Jméno | Text
    (starší tvar s hvězdičkami „Jméno | 5 | Text“ funguje taky, hvězdičky se ignorují)"""
    f, out = ROOT / "recenze.txt", []
    if f.exists():
        for line in f.read_text("utf-8-sig").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "|" not in line:
                continue
            parts = [x.strip() for x in line.split("|")]
            name = parts[0]
            rest = parts[1:]
            if len(rest) >= 2 and (rest[0].isdigit() or rest[0] == ""):
                rest = rest[1:]  # starý sloupec s hvězdičkami
            text = " | ".join(rest).strip(' "„“”')
            if name and text:
                out.append({"name": name, "text": text})
    return out

def added_time(path):
    try:
        out = subprocess.run(["git", "log", "-1", "--format=%ct", "--", str(path.relative_to(ROOT))],
                             cwd=ROOT, capture_output=True, text=True).stdout.strip()
        if out:
            return int(out)
    except Exception:
        pass
    return int(path.stat().st_mtime)

def save(im, dest, max_px, quality):
    im = im.copy()
    im.thumbnail((max_px, max_px), Image.LANCZOS)
    im.save(dest, "JPEG", quality=quality, optimize=True, progressive=True)
    return im.size

BIG = 10**6
ORDER = re.compile(r"^(\d{1,4})[ _.\-]+(.+)$")
def split_order(stem):
    """„03_dsf0368“ -> (3, „dsf0368“). Bez čísla na začátku -> (BIG, stem)."""
    m = ORDER.match(stem)
    return (int(m.group(1)), m.group(2)) if m else (BIG, stem)

def process(path, cat, proj, proj_title, img_dir, names=None):
    key = hashlib.sha1(str(path.relative_to(ROOT)).encode()).hexdigest()[:12]
    full, thumb = img_dir / f"{key}.jpg", img_dir / f"{key}-n.jpg"
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im)
        if im.mode not in ("RGB", "L"):
            rgba = im.convert("RGBA")
            bg = Image.new("RGB", im.size, "white")
            bg.paste(rgba, mask=rgba.split()[-1])
            im = bg
        im = im.convert("RGB")
        w, h = save(im, full, 2400, 86)
        tw, th = save(im, thumb, 900, 80)
    stem = path.stem
    names = names or {}
    order, clean = split_order(stem)
    own_title, year, desc = name_meta(find_name(names, path))
    title = own_title or proj_title or ("" if CAMERA.match(clean) else nice(clean))
    return {"o": order, "y": year, "d": desc, "full": f"img/{full.name}", "thumb": f"img/{thumb.name}", "w": w, "h": h, "tw": tw, "th": th,
            "cat": cat, "title": title, "proj": proj, "t": added_time(path), "name": stem.lower(), "src": str(path)}


# ---------- Fotky z galerie, které jsou i v projektu: najdeme je podle podobnosti obrázku (stejná fotka, jiný soubor) ----------
def ahash(path):
    with Image.open(path) as im:
        im = ImageOps.exif_transpose(im).convert("L").resize((16, 16))
        px = list(im.tobytes())
    m = sum(px) / len(px)
    return [v > m for v in px]

def link_projects(photos):
    if not PROJ_SRC.exists():
        return
    known = []
    for folder in PROJ_SRC.iterdir():
        if not folder.is_dir() or folder.name.startswith((".", "_")):
            continue
        meta, _ = read_project(folder)
        pid = slug(split_order(folder.name)[1])
        t_en = read_project(folder, "projekt-en.txt")[0].get("title", "") if (folder / "projekt-en.txt").exists() else ""
        for f in folder.iterdir():
            if f.is_file() and f.suffix.lower() in EXT:
                try:
                    known.append((ahash(f), pid, meta.get("title") or nice(split_order(folder.name)[1]), t_en))
                except Exception:
                    pass
    for p in photos:
        src = p.get("src")
        if not src or p.get("vid"):
            continue
        try:
            h = ahash(Path(src))
        except Exception:
            continue
        best = min(known, key=lambda k: sum(a != b for a, b in zip(h, k[0])), default=None)
        if best and sum(a != b for a, b in zip(h, best[0])) <= 12:
            p["pj"] = {"id": best[1], "t": best[2]}
            if best[3]:
                p["pj"]["t_en"] = best[3]

# ---------- Projekty: složka projekty/<nazev>/ s projekt.txt a fotkami -> podstránka /projekty/<nazev>/ ----------
PROJ_SRC = ROOT / "projekty"
SITE_URL = "https://atelierzajicek.cz"
FIELDS = {"pořadí": "order", "poradi": "order", "nazev": "title", "název": "title", "podtitul": "sub", "rok": "year", "klient": "client",
          "obor": "field", "role": "role", "obal": "cover", "popis": "desc",
          "title": "title", "subtitle": "sub", "year": "year", "client": "client", "field": "field", "description": "desc"}

def esc(s):
    return (str(s).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;"))

ONE = re.compile(r"(^|[\s(„\"'])([AaIiKkOoSsUuVvZz])\s+(?=\S)")
def nb(s):
    """Jednopísmenná slova (a, i, k, o, s, u, v, z) spojí s dalším slovem nezlomitelnou mezerou."""
    s = esc(s)
    return ONE.sub(lambda m: m.group(1) + m.group(2) + "&nbsp;", ONE.sub(lambda m: m.group(1) + m.group(2) + "&nbsp;", s))

def read_project(folder, fname="projekt.txt"):
    f = folder / fname
    meta, body = {}, []
    if f.exists():
        lines = f.read_text("utf-8-sig").splitlines()
        in_body = False
        for line in lines:
            if line.strip().startswith("#") and not line.strip().startswith("##"):
                continue
            if not in_body:
                if line.strip() == "---":
                    in_body = True
                    continue
                if ":" in line:
                    k, v = line.split(":", 1)
                    key = FIELDS.get(k.strip().lower())
                    if key and v.strip():
                        meta[key] = v.strip()
            else:
                body.append(line)
    meta.setdefault("title", nice(split_order(folder.name)[1]))
    return meta, "\n".join(body).strip()

def body_html(text):
    out = []
    for block in re.split(r"\n\s*\n", text):
        block = block.strip()
        if not block:
            continue
        lines = block.splitlines()
        if lines[0].startswith("## "):
            out.append(f"<h2>{nb(lines[0][3:].strip())}</h2>")
            lines = lines[1:]
        if lines:
            out.append("<p>" + "<br>".join(nb(l.strip()) for l in lines) + "</p>")
    return "\n".join(out)

def page_head(title, desc, image, url, css, lang="cs", alt_url=""):
    en = lang == "en"
    pre = "/en" if en else ""
    other = alt_url.replace(SITE_URL, '') or '/'
    lang_sw = (f'<a class="lang" href="{other}" hreflang="cs" lang="cs">CZ</a> / <b class="lang-on">EN</b>' if en
               else f'<b class="lang-on">CZ</b> / <a class="lang" href="{other}" hreflang="en" lang="en">EN</a>')
    return f"""<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<script>/* Barva stránky podle skutečného slunce v Ostravě s plynulým přechodem.
   Kolem východu slunce noc přejde do ranního papíru, 3 h po východu do bílé, kolem západu do noci. Náhled: ?doba=rano | den | noc */
(function(){{var R={{bg:[242,239,232],foot:[22,22,22],line:[217,212,202],panel:[233,229,220]}},D={{bg:[255,255,255],foot:[22,22,22],line:[218,218,218],panel:[244,244,242]}},N={{bg:[19,19,19],foot:[19,19,19],line:[44,44,44],panel:[29,29,29]}},
e=document.documentElement,Q=(location.search.match(/[?&]doba=(rano|den|noc)/)||[])[1],q=Q||(function(){{try{{return localStorage.getItem("barva")}}catch(x){{}}}})(),LAT=49.82,LON=18.26,rad=Math.PI/180;
function sun(d){{/* východ a západ slunce (UTC hodiny) podle NOAA */
 var n=Math.floor((Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())-Date.UTC(2000,0,1,12))/864e5)+1,J=n-LON/360,M=(357.5291+.98560028*J)%360,
 C=1.9148*Math.sin(M*rad)+.02*Math.sin(2*M*rad)+.0003*Math.sin(3*M*rad),L=(M+C+282.9372)%360,T=2451545+J+.0053*Math.sin(M*rad)-.0069*Math.sin(2*L*rad),
 s=Math.sin(L*rad)*Math.sin(23.44*rad),c=Math.cos(Math.asin(s)),w=Math.acos((Math.sin(-.833*rad)-Math.sin(LAT*rad)*s)/(Math.cos(LAT*rad)*c))/rad;
 var noon=((T%1)*24+12)%24;return [noon-w/15,noon+w/15]}}
function mix(a,b,t){{return a.map(function(v,i){{return Math.round(v+(b[i]-v)*t)}})}}
function c(v){{return "rgb("+v.join(",")+")"}}
function set(){{var d=new Date(),p,i,a,b,t;
 if(q)p=q=="rano"?R:q=="den"?D:N;else{{
  var z=sun(d),off=-d.getTimezoneOffset()/60,up=z[0]+off,dn=z[1]+off,h=d.getHours()+d.getMinutes()/60,
  K=[[0,N],[up-.5,N],[up+.5,R],[up+2.5,R],[up+3.5,D],[dn-.5,D],[dn+.5,N],[24,N]];
  for(i=0;i<K.length-1;i++)if(h>=K[i][0]&&h<K[i+1][0])break;if(i>=K.length-1)i=K.length-2;
  a=K[i];b=K[i+1];t=Math.min(1,Math.max(0,(h-a[0])/(b[0]-a[0])));p={{}};for(var k in D)p[k]=mix(a[1][k],b[1][k],t)}}
 var L=(.2126*p.bg[0]+.7152*p.bg[1]+.0722*p.bg[2])/255,dark=L<.45,s=e.style,m=document.querySelector('meta[name="theme-color"]');
 s.setProperty("--bg",c(p.bg));s.setProperty("--foot",c(p.foot));s.setProperty("--line",c(p.line));s.setProperty("--panel",c(p.panel));
 s.setProperty("--footline",dark?c(p.line):"transparent");
 s.setProperty("--ink",dark?"#E9E7E2":"#141414");s.setProperty("--muted",dark?"#8C8A86":(L<.97?"#6E6A62":"#6B6B6B"));s.colorScheme=dark?"dark":"light";
 if(!m){{m=document.createElement("meta");m.name="theme-color";document.head.appendChild(m)}}m.content=c(p.bg);
 /* ikona v záložce: přes den bílý čtverec s černým logem, v noci obráceně */
 var f=document.querySelector('link[rel="icon"][href^="data:image/svg"]');if(f){{if(!f.dataset.day){{f.dataset.day=f.getAttribute("href");document.querySelectorAll('link[rel="icon"][type="image/png"]').forEach(function(x){{x.remove()}})}}
  var w=dark?f.dataset.day.replace("%23fff","%23131313").replace(/%23111/g,"%23E9E7E2"):f.dataset.day;if(f.getAttribute("href")!==w)f.setAttribute("href",w)}}}}
set();document.addEventListener("DOMContentLoaded",set);setInterval(set,60000);
/* ruční volba barvy: barva("den" | "noc" | "") – prázdné = podle slunce */
window.barva=function(v){{try{{v?localStorage.setItem("barva",v):localStorage.removeItem("barva")}}catch(x){{}}q=Q||v;e.classList.add("barva-anim");set();setTimeout(function(){{e.classList.remove("barva-anim")}},1600)}}
/* jméno v patičce pomalu vyroste, když dojedeš na konec stránky (jen jednou) */
document.addEventListener("DOMContentLoaded",function(){{var f=document.querySelector(".foot");if(!f||!("IntersectionObserver" in window)||matchMedia("(prefers-reduced-motion: reduce)").matches)return;e.classList.add("rise");new IntersectionObserver(function(es,o){{es.forEach(function(x){{if(x.isIntersecting){{f.classList.add("in");o.disconnect()}}}})}},{{threshold:.9}}).observe(f)}});}})();</script>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>{esc(title)} – Jakub Zajíček</title>
<meta name="description" content="{esc(desc)}">
<meta property="og:title" content="{esc(title)} – Jakub Zajíček">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:url" content="{url}">
<link rel="alternate" hreflang="{"cs" if en else "en"}" href="{alt_url}">
{f'<meta property="og:image" content="{image}">' if image else ''}
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='-150.0 -123.0 1300 1300'%3E%3Crect x='-150.0' y='-123.0' width='1300' height='1300' fill='%23fff'/%3E%3Cpath fill='%23111' fill-rule='evenodd' d='M100.365 127.478 L899.635 127.478 L899.635 926.748 L703.814 926.748 L703.814 499.138 L613.496 499.138 L613.496 926.748 L100.365 926.748 Z M658.655 260.956 C617.161 260.956 583.524 294.593 583.524 336.087 C583.524 377.581 617.161 411.219 658.655 411.219 C700.149 411.219 733.787 377.581 733.787 336.087 C733.787 294.593 700.149 260.956 658.655 260.956 Z'/%3E%3Cpath fill='%23111' d='M613.496 926.748 L703.814 926.748 L703.814 966.712 C703.814 1094.595 615.894 1168.128 472.026 1134.558 L490.409 1044.241 C570.336 1067.42 613.496 1032.252 613.496 966.712 Z'/%3E%3C/svg%3E">
<link rel="icon" type="image/png" sizes="192x192" href="/logo/icon-192.png">
<link rel="apple-touch-icon" href="/logo/apple-touch-icon.png">

<link rel="stylesheet" href="/{css}">
</head>
<body class="proj-page">
<header class="site-head solid">
  <a class="brand" href="{pre}/" aria-label="{"Jakub Zajíček – home" if en else "Jakub Zajíček – hlavní stránka"}"><svg class="mark" viewBox="100 127 800 1013" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="M100.365 127.478 L899.635 127.478 L899.635 926.748 L703.814 926.748 L703.814 499.138 L613.496 499.138 L613.496 926.748 L100.365 926.748 Z M658.655 260.956 C617.161 260.956 583.524 294.593 583.524 336.087 C583.524 377.581 617.161 411.219 658.655 411.219 C700.149 411.219 733.787 377.581 733.787 336.087 C733.787 294.593 700.149 260.956 658.655 260.956 Z"/><path fill="currentColor" d="M613.496 926.748 L703.814 926.748 L703.814 966.712 C703.814 1094.595 615.894 1168.128 472.026 1134.558 L490.409 1044.241 C570.336 1067.42 613.496 1032.252 613.496 966.712 Z"/></svg><span>Jakub Zajíček</span></a>
  <nav class="nav" aria-label="{"Main navigation" if en else "Hlavní navigace"}"><a href="{pre}/#portfolio">Portfolio</a><a href="{pre}/#projekty">{"Projects" if en else "Projekty"}</a><a href="{pre}/#o-mne">{"About" if en else "O mně"}</a><a href="{pre}/#kontakt">{"Contact" if en else "Kontakt"}</a></nav>
  <span class="head-r lang-sw"><button type="button" class="theme-btn" id="themeBtn" aria-label="{"Page colour" if en else "Barva stránky"}"><i aria-hidden="true"></i></button> {lang_sw}</span>
  <button type="button" class="menu-btn" id="menuBtn" aria-expanded="false" aria-controls="mmenu"><i aria-hidden="true"></i><span>Menu</span></button>
</header>
<div class="mmenu" id="mmenu">
  <nav aria-label="Menu"><a href="{pre}/#portfolio">Portfolio<sup>01</sup></a><a href="{pre}/#projekty">{"Projects" if en else "Projekty"}<sup>02</sup></a><a href="{pre}/#o-mne">{"About" if en else "O mně"}<sup>03</sup></a><a href="{pre}/#kontakt">{"Contact" if en else "Kontakt"}<sup>04</sup></a></nav>
  <div class="mm-foot"><span class="lang-sw">{lang_sw}</span><a class="mail" href="mailto:zajicekkuba@seznam.cz">zajicekkuba@seznam.cz</a></div>
</div>
<script src="/{ASSETS.get("menu.js", "menu.js")}" defer></script>
"""

def video_size(path):
    try:
        out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height",
                              "-of", "csv=p=0", str(path)], capture_output=True, text=True).stdout.strip()
        w, h = (int(x) for x in out.split(",")[:2])
        return w, h
    except Exception:
        return 16, 9

def build_projects(img_dir, css):
    projects, failed = [], []
    if not PROJ_SRC.exists():
        return projects, failed
    folders = sorted((p for p in PROJ_SRC.iterdir() if p.is_dir() and not p.name.startswith((".", "_"))),
                     key=lambda p: (split_order(p.name)[0], p.name))
    for folder in folders:
        meta, text = read_project(folder)
        pid = slug(split_order(folder.name)[1])
        names = load_names(folder)
        imgs, files = [], []
        for f in sorted(folder.iterdir(), key=lambda f: (split_order(f.stem)[0], f.name.lower())):
            if not f.is_file():
                continue
            ext = f.suffix.lower()
            key = hashlib.sha1(str(f.relative_to(ROOT)).encode()).hexdigest()[:12]
            t, y, d = name_meta(find_name(names, f))
            cap = ", ".join(x for x in (t, d, y) if x)
            if ext == ".pdf":
                # PDF (např. manuál identity) -> tlačítko ke stažení
                dest = OUT / "files" / f"{slug(split_order(f.stem)[1])}-{key[:6]}.pdf"
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, dest)
                files.append({"href": "files/" + dest.name, "label": t or nice(split_order(f.stem)[1]),
                              "size": f"{f.stat().st_size / 1e6:.0f} MB" if f.stat().st_size >= 1e6 else f"{f.stat().st_size // 1000} kB"})
                continue
            if ext == ".gif" or ext in VIDEO_EXT:
                # animovaný GIF a video se kopírují beze změny, aby zůstal pohyb
                sub = "img" if ext == ".gif" else "video"
                dest = OUT / sub / f"{key}{ext}"
                dest.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(f, dest)
                if ext == ".gif":
                    with Image.open(f) as im:
                        w, h = im.size
                else:
                    w, h = video_size(f)
                imgs.append({"full": f"{sub}/{dest.name}", "thumb": f"{sub}/{dest.name}", "w": w, "h": h, "tw": w, "th": h,
                             "cap": cap, "file": f.name.lower(), "kind": "video" if ext in VIDEO_EXT else "gif"})
                continue
            if ext in EXT:
                try:
                    p = process(f, "projekt", pid, None, img_dir, names)
                    p["cap"] = cap
                    p["file"] = f.name.lower()
                    imgs.append(p)
                except Exception as e:
                    failed.append(f"{f.relative_to(ROOT)}: {e}")
        if not imgs:
            continue
        cover = next((p for p in imgs if p.get("kind") != "video"), imgs[0])
        if meta.get("cover"):
            want = norm(meta["cover"])
            cover = next((p for p in imgs if norm(p["file"]) == want), cover)
        en_meta, en_text = read_project(folder, "projekt-en.txt") if (folder / "projekt-en.txt").exists() else ({}, "")
        en_meta.pop("title", None) if not (folder / "projekt-en.txt").exists() else None
        projects.append({"id": pid, "meta": meta, "text": text, "imgs": imgs, "cover": cover, "files": files, "fold": split_order(folder.name)[0], "en": (en_meta, en_text)})

    # Pořadí: řádek „Pořadí: 1“ v projekt.txt (dá se upravit i z mobilu), jinak číslo na začátku názvu složky.
    def _order(pr):
        try:
            return int(re.sub(r"\D", "", pr["meta"].get("order", "")) or pr["fold"])
        except ValueError:
            return pr["fold"]
    projects.sort(key=_order)
    for i, pr in enumerate(projects):
        m, cover = pr["meta"], pr["cover"]
        nxt = projects[(i + 1) % len(projects)] if len(projects) > 1 else None
        sub = m.get("sub", "")
        desc = m.get("desc") or sub or f"Projekt {m['title']} – Jakub Zajíček, fotograf, videomaker a grafik."
        rows = [(k, m[v]) for k, v in (("Klient", "client"), ("Obor", "field"), ("Role", "role"), ("Rok", "year")) if m.get(v)]
        # Rozložení „zarovnané řady“: fotky v jedné řadě mají vždy stejnou výšku a dohromady vyplní celou šířku.
        # Výrazně široké fotky a videa mají řadu samy pro sebe, ostatní se skládají po 2–3,
        # dokud řada nemá rozumnou výšku (součet poměrů stran aspoň ~1,6). Poslední neúplná řada se zmenší a vycentruje.
        rest = [p for p in pr["imgs"] if p is not cover]
        grows, cur = [], []
        def ar(p):
            return max(0.3, p["w"] / p["h"])
        for p in rest:
            solo = p.get("kind") == "video" or (ar(p) >= 1.6 and p["w"] >= 1400)
            if solo:
                if cur: grows.append(cur); cur = []
                grows.append([p]); continue
            cur.append(p)
            if sum(ar(x) for x in cur) >= 1.6 or len(cur) == 3:
                grows.append(cur); cur = []
        if cur: grows.append(cur)
        figs = []
        for row in grows:
            total = sum(ar(p) for p in row)
            cells = []
            for p in row:
                cap = f"<figcaption>{nb(p['cap'])}</figcaption>" if p["cap"] else ""
                if p.get("kind") == "video":
                    media = f'<video src="/{p["full"]}" width="{p["w"]}" height="{p["h"]}" controls playsinline preload="metadata"></video>'
                else:
                    media = f'<img src="/{p["full"]}" width="{p["w"]}" height="{p["h"]}" loading="lazy" decoding="async" alt="{esc(p["cap"] or m["title"])}">'
                cells.append(f'<figure class="pj-img" style="flex:{ar(p):.4f} 1 0%">{media}{cap}</figure>')
            style = f' style="max-width:{total * 620:.0f}px"' if total < 1.4 else ""
            figs.append(f'<div class="pj-row"{style}>{"".join(cells)}</div>')
        dl = "".join(f'<a class="pj-file" href="/{x["href"]}" download><svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><path d="M9 2.5v9M5 8l4 4 4-4M3 15.5h12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span><b>{nb(x["label"])}</b><small>PDF · {x["size"]}</small></span></a>' for x in pr["files"])
        mcs = m
        for lang in ("cs", "en"):
            en = lang == "en"
            pre, alt = ("/en", "") if en else ("", "/en")
            T = {"back": "← All projects" if en else "← Všechny projekty", "proj": "Project" if en else "Projekt",
                 "cta": "Have a similar project? Get in touch." if en else "Máte podobný projekt? Napište mi.",
                 "next": "Next project →" if en else "Další projekt →", "home": "Home" if en else "Hlavní stránka"}
            m = dict(mcs, **pr["en"][0]) if en else mcs
            text = (pr["en"][1] or pr["text"]) if en else pr["text"]
            nxt_title = (dict(nxt["meta"], **nxt["en"][0])["title"] if en else nxt["meta"]["title"]) if nxt else ""
            sub = m.get("sub", "")
            desc = m.get("desc") or sub or (f"Project {m['title']} – Jakub Zajíček, photographer, videomaker and designer." if en else f"Projekt {m['title']} – Jakub Zajíček, fotograf, videomaker a grafik.")
            rows = [(k, m[v]) for k, v in ((("Client" if en else "Klient"), "client"), (("Field" if en else "Obor"), "field"), ("Role", "role"), (("Year" if en else "Rok"), "year")) if m.get(v)]
            html = page_head(m["title"], desc, f"{SITE_URL}/{cover['full']}", f"{SITE_URL}{pre}/projekty/{pr['id']}/", css, lang, f"{SITE_URL}{alt}/projekty/{pr['id']}/")
            html += f"""
    <main class="pj-page">
      <div class="wrap">
        <a class="pj-back" href="{pre}/#projekty">{T["back"]}</a>
        <header class="pj-head">
          <span class="lbl">{T["proj"]}{(' · ' + esc(str(m.get('year')))) if m.get('year') else ''}</span>
          <h1>{nb(m['title'])}</h1>
          {f'<p class="pj-sub">{nb(sub)}</p>' if sub else '<span></span>'}
        </header>
        {('<dl class="pj-meta">' + ''.join(f'<div><dt>{k}</dt><dd>{nb(v)}</dd></div>' for k, v in rows) + '</dl>') if rows else ''}
      </div>
      <figure class="pj-cover"><img src="/{cover['full']}" width="{cover['w']}" height="{cover['h']}" alt="{esc(m['title'])}" fetchpriority="high"></figure>
      {f'<div class="wrap pj-text">{body_html(text)}</div>' if text else ''}
      {f'<div class="wrap pj-files">{dl}</div>' if dl else ''}
      {f'<div class="wrap pj-grid">{"".join(figs)}</div>' if figs else ''}
      <div class="wrap pj-end">
        <div class="pj-cta">
          <h2>{T["cta"]}</h2>
          <a class="mail" href="mailto:zajicekkuba@seznam.cz">zajicekkuba@seznam.cz</a>
        </div>
        {f'<a class="pj-next" href="{pre}/projekty/{nxt["id"]}/"><span>{T["next"]}</span><b>{nb(nxt_title)}</b></a>' if nxt else ''}
      </div>
    </main>
    <footer class="foot">
      <div class="foot-top"><span class="foot-id"><svg class="mark" viewBox="100 127 800 1013" aria-hidden="true" focusable="false"><path fill="currentColor" fill-rule="evenodd" d="M100.365 127.478 L899.635 127.478 L899.635 926.748 L703.814 926.748 L703.814 499.138 L613.496 499.138 L613.496 926.748 L100.365 926.748 Z M658.655 260.956 C617.161 260.956 583.524 294.593 583.524 336.087 C583.524 377.581 617.161 411.219 658.655 411.219 C700.149 411.219 733.787 377.581 733.787 336.087 C733.787 294.593 700.149 260.956 658.655 260.956 Z"/><path fill="currentColor" d="M613.496 926.748 L703.814 926.748 L703.814 966.712 C703.814 1094.595 615.894 1168.128 472.026 1134.558 L490.409 1044.241 C570.336 1067.42 613.496 1032.252 613.496 966.712 Z"/></svg><span>{"Photography / Video / Design" if en else "Fotografie / Video / Design"}</span></span><nav aria-label="{"Footer" if en else "Patička"}"><a href="{pre}/#portfolio">Portfolio</a><a href="{pre}/#projekty">{"Projects" if en else "Projekty"}</a><a href="{pre}/#o-mne">{"About" if en else "O mně"}</a><a href="{pre}/#kontakt">{"Contact" if en else "Kontakt"}</a><a class="lang" href="{alt}/projekty/{pr['id']}/">{"Česky" if en else "English"}</a></nav><span>© 2026</span></div>
      <div class="foot-marks" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
      <a class="giant" href="{pre}/" aria-label="{T["home"]}">Jakub Zajíček</a>
    </footer>
    </body>
    </html>
    """
            if en:  # popisky fotek a souborů přeložíme podle preklad-fotky-en.txt, nepřeložené na anglické stránce nezobrazujeme
                html = html.replace(f'alt="{esc(mcs["title"])}"', f'alt="{esc(m["title"])}"')
                for cz, tx in photo_tr().items():
                    html = (html.replace(f"<figcaption>{nb(cz)}</figcaption>", f"<figcaption data-en>{nb(tx)}</figcaption>")
                                .replace(f'alt="{esc(cz)}"', f'alt="{esc(tx)}"').replace(f"<b>{nb(cz)}</b>", f"<b>{nb(tx)}</b>"))
                html = re.sub(r"<figcaption>.*?</figcaption>", "", html).replace("<figcaption data-en>", "<figcaption>")
            d = OUT / pre.strip("/") / "projekty" / pr["id"] if pre else OUT / "projekty" / pr["id"]
            d.mkdir(parents=True, exist_ok=True)
            (d / "index.html").write_text(html, "utf-8")
        m = mcs

    cards = [{"id": pr["id"], "title": pr["meta"]["title"], "sub": pr["meta"].get("sub", ""),
              "field": pr["meta"].get("field", ""), "year": pr["meta"].get("year", ""),
              "title_en": pr["en"][0].get("title", ""), "field_en": pr["en"][0].get("field", ""),
              "thumb": pr["cover"]["thumb"], "tw": pr["cover"]["tw"], "th": pr["cover"]["th"]} for pr in projects]
    return cards, failed

def find_photo(spec):
    """Najde fotku podle cesty (fotky/…/soubor.jpg) nebo podle názvu z nazvy.txt či názvu souboru."""
    spec = spec.strip()
    p = ROOT / spec
    if "/" in spec and p.exists():
        return p
    want = norm(spec)
    if not SRC.exists():
        return None
    for folder in sorted(SRC.iterdir()):
        if not folder.is_dir():
            continue
        names = load_names(folder)
        for f in sorted(folder.iterdir()):
            if f.is_file() and f.suffix.lower() in EXT:
                if norm(f.name) == want or norm(name_meta(find_name(names, f))[0]) == want:
                    return f
    return None

def build_hero_slides():
    """uvod.txt -> prezentace fotek v úvodu. Vrací True, když vznikla."""
    cfg, idx = ROOT / "uvod.txt", OUT / "index.html"
    if not (cfg.exists() and idx.exists()):
        return False
    items, band = [], None
    for line in cfg.read_text("utf-8-sig").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        if line.lower().startswith(("pás:", "pas:")):
            band = find_photo(line.split(":", 1)[1].strip())
            if not band:
                print("Úvod: fotku pro pás jsem nenašel.")
            continue
        parts = [x.strip() for x in line.split("|")]
        spec, opts = parts[0], [x.lower() for x in parts[1:] if x]
        f = find_photo(spec)
        if not f:
            print(f"Úvod: fotku „{spec}“ jsem nenašel, přeskakuji.")
            continue
        # volby: „pc 30“ = posun výřezu na počítači nahoru/dolů (0 = horní okraj, 100 = dolní),
        #        „mobil 70“ = posun výřezu na mobilu doleva/doprava (0 = levý okraj, 100 = pravý),
        #        samotné číslo = totéž co „pc“
        xpos, mpos, side = 50, 50, False
        for o in opts:
            o2 = o.replace(":", " ").split()
            if o.isdigit():
                xpos = max(0, min(100, int(o)))
            elif len(o2) == 2 and o2[1].isdigit() and o2[0] in ("pc", "počítač", "pocitac", "desktop"):
                xpos = max(0, min(100, int(o2[1])))
            elif len(o2) == 2 and o2[1].isdigit() and o2[0] in ("mobil", "mobile", "telefon"):
                mpos = max(0, min(100, int(o2[1])))
            elif o in ("vpravo", "celá", "cela", "bokem"):
                side = True  # celá fotka vpravo, vlevo navazuje barva jejího pozadí
        items.append((f, xpos, mpos, side))
    out = OUT / "hero"
    out.mkdir(parents=True, exist_ok=True)
    if band:
        with Image.open(band) as im0:
            bim = ImageOps.exif_transpose(im0).convert("RGB")
        bim.thumbnail((1800, 1800), Image.LANCZOS)
        bkey = hashlib.sha1(str(band.relative_to(ROOT)).encode()).hexdigest()[:8]
        bim.save(out / f"pas-{bkey}.jpg", "JPEG", quality=80, optimize=True, progressive=True)
        s0 = idx.read_text("utf-8")
        s0 = s0.replace('<img class="band-img" src="hero.jpg"', f'<img class="band-img" src="hero/pas-{bkey}.jpg"', 1)
        idx.write_text(s0, "utf-8")
    if not items:
        return False
    slides, dots = [], []
    for i, (f, xpos, mpos, side) in enumerate(items[:8]):
        with Image.open(f) as im0:
            im = ImageOps.exif_transpose(im0).convert("RGB")
        w, h = im.size
        big = im.copy()
        if side:
            # u snímku „vpravo“ ořízneme prázdné pozadí po stranách, aby motiv mohl být větší
            g0 = im.convert("L")
            sm = g0.resize((200, max(1, round(200 * h / w))))
            bgL = ImageStat.Stat(g0.crop((0, 0, max(1, w // 40), h))).mean[0]
            cols = [x for x in range(sm.width) if any(abs(sm.getpixel((x, y)) - bgL) > 28 for y in range(sm.height))]
            if cols:
                pad = 0.03 * w
                x0 = max(0, int(cols[0] / sm.width * w - pad)); x1 = min(w, int((cols[-1] + 1) / sm.width * w + pad))
                big = im.crop((x0, 0, x1, h))
        big.thumbnail((2400, 2400), Image.LANCZOS)
        key = hashlib.sha1(f"{f.relative_to(ROOT)}{xpos}-{mpos}".encode()).hexdigest()[:8]
        big.save(out / f"{key}.jpg", "JPEG", quality=84, optimize=True, progressive=True)
        # výřez na mobil na výšku 1:2 (celá obrazovka telefonu); vodorovně podle „mobil“, svisle podle „pc“
        cw = min(w, int(h / 2)); ch = min(h, int(w * 2))
        left = int((w - cw) * mpos / 100); top = int((h - ch) * xpos / 100)
        im.crop((left, top, left + cw, top + ch)).resize((900, 1800), Image.LANCZOS).save(out / f"{key}-m.jpg", "JPEG", quality=82, optimize=True, progressive=True)
        # jas v místě textu (dole vlevo) -> barva textu
        g = im.convert("L")
        light = ImageStat.Stat(g.crop((0, int(h * 0.5), int(w * 0.5), h))).mean[0] / 255 > 0.55
        extra = ""
        if side:
            edge = ImageStat.Stat(im.crop((0, 0, max(1, w // 40), h))).mean
            extra = ' style="--slide-bg:#%02x%02x%02x"' % tuple(round(v) for v in edge[:3])
            light = sum(edge[:3]) / 3 / 255 > 0.55
        tone = "light" if light else "dark"
        title = name_meta(find_name(load_names(f.parent), f))[0] or nice(split_order(f.stem)[1])
        first = i == 0
        # další snímky se stáhnou až těsně předtím, než přijdou na řadu (data-src), první hned
        load_attr = ' fetchpriority="high"' if first else ''
        pos_attr = "" if side else f' style="object-position:50% {xpos}%"'
        pre = "" if first else "data-"
        slides.append(
            f'<figure class="hp-slide{" is-active" if first else ""}{" is-side" if side else ""}" data-tone="{tone}"{extra}>'
            f'<picture><source media="(max-width: 700px)" {pre}srcset="hero/{key}-m.jpg" width="900" height="1800">'
            f'<img {pre}src="hero/{key}.jpg" width="{big.width}" height="{big.height}" alt="{esc(title)}"{pos_attr}'
            f'{load_attr} decoding="async"></picture></figure>')
        dots.append(f'<button type="button" class="hp-dot{" is-active" if first else ""}" aria-label="Fotka {i + 1}: {esc(title)}"><span></span></button>')
    first_tone = "tone-light" if 'data-tone="light"' in slides[0] else "tone-dark"
    media = (f'<div class="hp-slides">{"".join(slides)}'
             f'<div class="hp-dots">{"".join(dots) if len(slides) > 1 else ""}</div></div>')
    s = idx.read_text("utf-8")
    m = re.search(r'<picture class="hp-media">.*?</picture>', s, re.S)
    if not m:
        return False
    s = s[:m.start()] + media + s[m.end():]
    s = s.replace('class="hero-photo"', f'class="hero-photo has-slides {first_tone}"', 1)
    idx.write_text(s, "utf-8")
    return True

def hero_tone():
    """Podle jasu hero.jpg v místě textu (dole vlevo) nastaví světlý nebo tmavý text v úvodu."""
    f, idx = ROOT / "hero.jpg", OUT / "index.html"
    if not (f.exists() and idx.exists()):
        return
    try:
        with Image.open(f) as im:
            g = im.convert("L")
            w, h = g.size
            r = g.crop((0, int(h * 0.45), int(w * 0.5), h))
            light = ImageStat.Stat(r).mean[0] / 255 > 0.55
        with Image.open(f) as im:
            rgb = im.convert("RGB")
            w, h = rgb.size
            edge = ImageStat.Stat(rgb.crop((0, 0, max(1, w // 40), h))).mean  # barva levého okraje fotky
        bg = "#%02x%02x%02x" % tuple(round(v) for v in edge[:3])
        s = idx.read_text("utf-8")
        s = s.replace('class="hero-photo"', f'class="hero-photo {"tone-light" if light else "tone-dark"}" style="--hero-bg:{bg}"', 1)
        idx.write_text(s, "utf-8")
    except Exception:
        pass

def bust_cache():
    """style.css a app.js dostanou v názvu otisk obsahu, aby prohlížeče vždy načetly novou verzi."""
    names = {}
    for f in ("style.css", "app.js", "menu.js"):
        src = OUT / f
        if src.exists():
            h = hashlib.sha1(src.read_bytes()).hexdigest()[:8]
            new = f"{src.stem}.{h}{src.suffix}"
            src.rename(OUT / new)
            names[f] = new
    idx = OUT / "index.html"
    if idx.exists():
        s = idx.read_text("utf-8")
        for old, new in names.items():
            s = s.replace(f'"{old}"', f'"{new}"')
        idx.write_text(s, "utf-8")
    return names

# ---------- Anglická verze úvodní stránky: /en/ vznikne z hotové české stránky podle souboru preklad-en.txt ----------
_PTR = None
def photo_tr():
    """Slovník česky ==> anglicky z preklad-fotky-en.txt (názvy fotek, popisky, recenze)."""
    global _PTR
    if _PTR is None:
        _PTR, f = {}, ROOT / "preklad-fotky-en.txt"
        if f.exists():
            for line in f.read_text("utf-8-sig").splitlines():
                if line.strip().startswith("#") or "==>" not in line:
                    continue
                cz, en = (x.strip() for x in line.split("==>", 1))
                if cz:
                    _PTR[cz] = en
    return _PTR

def add_english(photos, reviews):
    """preklad-fotky-en.txt: anglické názvy a popisky fotek a recenze (řádek „česky ==> anglicky“).
    Co v souboru chybí, zůstane v angličtině česky a build to vypíše."""
    f = ROOT / "preklad-fotky-en.txt"
    tr = {}
    if f.exists():
        for line in f.read_text("utf-8-sig").splitlines():
            if line.strip().startswith("#") or "==>" not in line:
                continue
            cz, en = (x.strip() for x in line.split("==>", 1))
            if cz:
                tr[cz] = en
    missing = []
    def t(x):
        x = (x or "").strip()
        if not x:
            return ""
        if x in tr:
            return tr[x]
        if not re.search(r"[áčďéěíňóřšťúůýžÁČĎÉĚÍŇÓŘŠŤÚŮÝŽ]", x) and len(x.split()) <= 2:
            return x  # jména a anglické názvy (Lukáš je výjimka níže)
        missing.append(x)
        return x
    for p in photos:
        p["title_en"] = t(p.get("title"))
        p["d_en"] = t(p.get("d"))
    for r in reviews:
        r["text_en"] = t(r.get("text"))
    if missing:
        print("Chybí anglický překlad (doplň do preklad-fotky-en.txt):")
        for m in sorted(set(missing)):
            print("  " + m[:80])

def build_sitemap():
    """sitemap.xml (české i anglické stránky s odkazy na jazykové verze) a robots.txt pro vyhledávače."""
    import datetime
    today = datetime.date.today().isoformat()
    pages = [("/", "/en/")]
    for d in sorted((OUT / "projekty").glob("*/index.html")):
        pid = d.parent.name
        pages.append((f"/projekty/{pid}/", f"/en/projekty/{pid}/" if (OUT / "en" / "projekty" / pid / "index.html").exists() else None))
    rows = []
    for cs, en in pages:
        for loc in [cs] + ([en] if en else []):
            alt = (f'<xhtml:link rel="alternate" hreflang="cs" href="{SITE_URL}{cs}"/>'
                   + (f'<xhtml:link rel="alternate" hreflang="en" href="{SITE_URL}{en}"/>' if en else ""))
            rows.append(f"<url><loc>{SITE_URL}{loc}</loc><lastmod>{today}</lastmod>{alt}</url>")
    (OUT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
                                    + "\n".join(rows) + "\n</urlset>\n", "utf-8")
    (OUT / "robots.txt").write_text(f"User-agent: *\nAllow: /\n\nSitemap: {SITE_URL}/sitemap.xml\n", "utf-8")

def build_en_home():
    src, tr = OUT / "index.html", ROOT / "preklad-en.txt"
    if not src.exists() or not tr.exists():
        return
    html = src.read_text("utf-8").replace("\u00a0", " ").replace("&nbsp;", " ")
    pairs = []
    for line in tr.read_text("utf-8-sig").splitlines():
        if line.strip().startswith("#") or "==>" not in line:
            continue
        cz, en = (x.strip() for x in line.split("==>", 1))
        if cz:
            pairs.append((cz, en))
    for cz, en in sorted(pairs, key=lambda x: -len(x[0])):
        html = html.replace(cz, en)
    ft = ROOT / "preklad-fotky-en.txt"
    if ft.exists():
        for line in ft.read_text("utf-8-sig").splitlines():
            if line.strip().startswith("#") or "==>" not in line:
                continue
            cz, en = (x.strip() for x in line.split("==>", 1))
            if cz and len(cz) < 80:
                html = html.replace(f'alt="{cz}"', f'alt="{en}"').replace(f': {cz}"', f': {en}"')
    html = html.replace('<html lang="cs">', '<html lang="en">').replace('content="cs_CZ"', 'content="en_US"')
    html = html.replace('<link rel="canonical" href="https://atelierzajicek.cz/">', '<link rel="canonical" href="https://atelierzajicek.cz/en/">')
    html = html.replace('<meta property="og:url" content="https://atelierzajicek.cz/">', '<meta property="og:url" content="https://atelierzajicek.cz/en/">')
    html = html.replace('<b class="lang-on">CZ</b> / <a class="lang" href="/en/" hreflang="en" lang="en">EN</a>', '<a class="lang" href="/" hreflang="cs" lang="cs">CZ</a> / <b class="lang-on">EN</b>')
    html = html.replace('<a class="lang" href="/en/" hreflang="en" lang="en">EN</a>', '<a class="lang" href="/" hreflang="cs" lang="cs">CZ</a>')
    html = html.replace('<a class="lang" href="/en/" hreflang="en" lang="en">English</a>', '<a class="lang" href="/" hreflang="cs" lang="cs">Česky</a>')
    # relativní cesty (obrázky, styl, skript) musí v /en/ vést do kořene webu
    html = re.sub(r'(\s(?:src|href|srcset|poster|data-src|data-srcset)=")(?!https?:|/|#|mailto:|tel:|data:|javascript:)([^"]+)"', r'\1/\2"', html)
    (OUT / "en").mkdir(parents=True, exist_ok=True)
    (OUT / "en" / "index.html").write_text(html, "utf-8")

def main():
    if OUT.exists():
        shutil.rmtree(OUT)
    img_dir = OUT / "img"
    img_dir.mkdir(parents=True)
    for f in SITE_FILES:
        if (ROOT / f).exists():
            (OUT / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ROOT / f, OUT / f)
    categories, photos, failed = [], [], []
    # skryte.txt: fotky, které na webu nechceme ukazovat, ale nechceme je mazat (jeden soubor na řádek, např. portrety/Eva.jpg)
    hidden = set()
    if (ROOT / "skryte.txt").exists():
        for ln in (ROOT / "skryte.txt").read_text(encoding="utf-8").splitlines():
            ln = ln.split("#")[0].strip().strip("/")
            if ln:
                hidden.add(unicodedata.normalize("NFC", ln.removeprefix("fotky/")).lower())
    def is_hidden(f):
        rel = unicodedata.normalize("NFC", f"{f.parent.name}/{f.name}").lower()
        return rel in hidden or unicodedata.normalize("NFC", f.name).lower() in hidden
    if SRC.exists():
        order = list(KNOWN)
        rank = lambda p: (order.index(slug(p.name)) if slug(p.name) in order else len(order), p.name)
        for cat_dir in sorted((p for p in SRC.iterdir() if p.is_dir() and not p.name.startswith(".")), key=rank):
            cid = slug(cat_dir.name)
            label, kind = KNOWN.get(cid, (nice(cat_dir.name), "Fotografie"))
            label = folder_title(cat_dir, label)
            categories.append({"id": cid, "label": label, "kind": kind})
            cat_names = load_names(cat_dir)
            photos.extend(load_videos(cat_dir, cid))
            for item in sorted(cat_dir.iterdir()):
                if item.is_file() and is_hidden(item):
                    continue
                try:
                    if item.is_file() and item.suffix.lower() in VIDEO_EXT:
                        photos.append(video_file(item, cid, OUT / "video", cat_names))
                    elif item.is_file() and item.suffix.lower() in EXT:
                        photos.append(process(item, cid, None, None, img_dir, cat_names))
                    elif item.is_dir():
                        pid = cid + "/" + slug(item.name)
                        ptitle = folder_title(item, nice(item.name))
                        pnames = load_names(item)
                        for f in sorted(item.iterdir()):
                            if f.is_file() and f.suffix.lower() in EXT:
                                try:
                                    photos.append(process(f, cid, pid, ptitle, img_dir, pnames))
                                except Exception as e:
                                    failed.append(f"{f.relative_to(ROOT)}: {e}")
                except Exception as e:
                    failed.append(f"{item.relative_to(ROOT)}: {e}")
    order = list(KNOWN)
    categories.sort(key=lambda c: (order.index(c["id"]) if c["id"] in order else 99, c["label"]))
    # Fotky s číslem na začátku názvu (01_…, 02_…) jdou první v tomto pořadí, ostatní za nimi od nejnovější.
    photos.sort(key=lambda p: (p.get("o", BIG), -p["t"], p["proj"] or "", p["name"]))
    for p in photos:
        p.pop("name")
    if not build_hero_slides():
        hero_tone()
    global ASSETS
    assets = bust_cache()
    ASSETS = assets
    projects, pfail = build_projects(img_dir, assets.get("style.css", "style.css"))
    failed += pfail
    link_projects(photos)
    for p in photos:
        p.pop("src", None)
    reviews = load_reviews()
    add_english(photos, reviews)
    (OUT / "gallery.json").write_text(json.dumps({"categories": categories, "photos": photos, "projects": projects, "reviews": reviews}, ensure_ascii=False), "utf-8")
    (OUT / ".nojekyll").write_text("")
    build_en_home()
    build_sitemap()
    print(f"Hotovo: {len(photos)} fotek v {len(categories)} kategoriích, {len(projects)} projektů.")
    for f in failed:
        print("Nepodařilo se zpracovat:", f)

if __name__ == "__main__":
    main()
