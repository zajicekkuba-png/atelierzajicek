(function () {
  "use strict";
  var $ = function (id) { return document.getElementById(id); };
  var PAGE = 8;
  var DATA = { categories: [], photos: [], reviews: [] };
  var CAT = {};
  /* Anglická verze (/en/): stejný skript, jen texty v angličtině a cesty k obrázkům od kořene webu. */
  var EN = document.documentElement.lang === "en";
  function L(cs, en) { return EN ? en : cs; }
  var CAT_EN = { "portrety": "People", "architektura": "Architecture & space", "priroda": "Nature", "volna-tvorba": "Personal work", "design": "Design", "video": "Video" };
  function abs(u) { return EN && u && !/^(\/|https?:|data:)/.test(u) ? "/" + u : u; }
  function toEN(d) {
    if (!EN) return d;
    (d.categories || []).forEach(function (c) { if (CAT_EN[c.id]) c.label = CAT_EN[c.id]; });
    (d.photos || []).forEach(function (p) { p.full = abs(p.full); p.thumb = abs(p.thumb); p.title = p.title_en || p.title; p.d = p.d_en || ""; if (p.vid && p.vid.src) p.vid.src = abs(p.vid.src); if (p.vid && p.vid.poster) p.vid.poster = abs(p.vid.poster); if (p.pj && p.pj.t_en) p.pj.t = p.pj.t_en; });
    (d.reviews || []).forEach(function (r) { if (r.text_en) r.text = r.text_en; });
    (d.projects || []).forEach(function (p) { p.thumb = abs(p.thumb); if (p.field_en) p.field = p.field_en; if (p.title_en) p.title = p.title_en; });
    return d;
  }
  var state = { view: "grid", filter: "vse", shown: PAGE, lbList: [], lbIndex: -1, lastFocus: null };

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function catOf(p) { return CAT[p.cat] || { label: p.cat, kind: "Fotografie" }; }
  function titleOf(p) { return p.title || catOf(p).label; }
  function toast(msg) { var t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, 3200); }

  /* ---------- filmstrip ---------- */
  function renderFilm() {
    var sec = $("filmSec"), film = $("film"), list = DATA.photos.filter(function (p) { return !p.vid; });
    if (!sec || !film) return; /* pás fotek je z hlavní stránky odstraněný */
    if (list.length < 3) { sec.hidden = true; return; }
    /* Náhodné pořadí při každém načtení stránky (Fisher–Yates) */
    var mix = list.slice();
    for (var k = mix.length - 1; k > 0; k--) { var r = Math.floor(Math.random() * (k + 1)), t = mix[k]; mix[k] = mix[r]; mix[r] = t; }
    var pick = mix.slice(0, 14);
    var item = function (p, i, dup) {
      return '<button type="button" class="film-item" data-film="' + i + '"' + (dup ? ' aria-hidden="true" tabindex="-1"' : ' aria-label="' + L("Otevřít: ", "Open: ") + esc(titleOf(p)) + '"') + '>' +
        '<img src="' + p.thumb + '" alt="" width="' + p.tw + '" height="' + p.th + '"' + (i < 4 && !dup ? "" : ' loading="lazy"') + '>' +
        '<span>' + (p.title ? "<b>" + esc(p.title) + "</b> · " : "") + esc(catOf(p).label) + "</span></button>";
    };
    film.innerHTML = '<div class="film-track" style="--dur:' + (pick.length * 6) + 's">' +
      pick.map(function (p, i) { return item(p, i, false); }).join("") +
      pick.map(function (p, i) { return item(p, i, true); }).join("") + "</div>";
    film._list = pick; sec.hidden = false;
  }
  if ($("film")) $("film").addEventListener("click", function (e) { var b = e.target.closest("[data-film]"); if (b) openFrom(this._list, +b.dataset.film); });

  /* ---------- gallery ---------- */
  function counts() { var c = {}; DATA.photos.forEach(function (p) { c[p.cat] = (c[p.cat] || 0) + 1; }); return c; }
  /* „Vše“ ukazuje fotografie bez grafického designu (design má svou kategorii). */
  var NOT_IN_ALL = { design: 1 };
  function filtered() { return state.filter === "vse" ? DATA.photos.filter(function (p) { return !NOT_IN_ALL[p.cat]; }) : DATA.photos.filter(function (p) { return p.cat === state.filter; }); }
  function renderFilters() {
    var c = counts(), f = $("filters");
    if (state.filter !== "vse" && !c[state.filter]) state.filter = "vse";
    var defs = [{ id: "vse", label: L("Vše", "All") }].concat(
      DATA.categories.filter(function (x) { return c[x.id]; }).map(function (x) { return { id: x.id, label: x.label, n: c[x.id] }; }));
    f.hidden = !DATA.photos.length || state.view === "list";
    if ($("viewtog")) $("viewtog").hidden = !DATA.photos.length;
    f.innerHTML = defs.map(function (d) { return '<button type="button" class="chip" data-f="' + d.id + '" aria-pressed="' + (d.id === state.filter) + '">' + "<span class=\"cl\">" + esc(d.label) + "</span></button>"; }).join("");
  }
  var MQ = window.matchMedia("(max-width:700px)");
  /* Fotky z projektu se v galerii ukáží jen jednou (první fotka), po kliknutí se otevře celý projekt. */
  function items() {
    var seen = {}, src = filtered().filter(function (p) { if (!p.proj) return true; if (seen[p.proj]) return false; seen[p.proj] = 1; return true; });
    if (state.filter !== "vse") return src;
    /* „Všechny práce“: střídají se kategorie po 3 fotkách (portréty, architektura, …), videa až na konci */
    var MIX = 3, groups = {}, ids = [], tail = [];
    src.forEach(function (p) {
      if (p.cat === "video" || p.vid) { tail.push(p); return; }
      if (!groups[p.cat]) { groups[p.cat] = []; ids.push(p.cat); }
      groups[p.cat].push(p);
    });
    var order = {}; DATA.categories.forEach(function (c, k) { order[c.id] = k; });
    ids.sort(function (a, b) { return (order.hasOwnProperty(a) ? order[a] : 999) - (order.hasOwnProperty(b) ? order[b] : 999); });
    var out = [], left = true;
    for (var r = 0; left; r++) {
      left = false;
      ids.forEach(function (id) { var part = groups[id].slice(r * MIX, r * MIX + MIX); if (part.length) { out = out.concat(part); left = true; } });
    }
    return out.concat(tail);
  }
  var PLAY = '<span class="play" aria-hidden="true"><i><svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"></path></svg></i></span>';
  function media(p, sizes) {
    if (p.vid) {
      var inner = p.thumb ? '<img src="' + p.thumb + '" alt="' + esc(titleOf(p)) + '" loading="lazy" decoding="async">'
        : p.vid.type === "file" ? '<video src="' + p.vid.src + '#t=0.1" muted loop playsinline preload="metadata" aria-hidden="true" data-hov></video>' : '<span class="vid-ph" aria-hidden="true"></span>';
      return inner + PLAY;
    }
    return '<img src="' + p.thumb + '" srcset="' + p.thumb + " " + p.tw + "w, " + p.full + " " + p.w + 'w" sizes="' + sizes + '" alt="' + esc(titleOf(p)) + '" loading="lazy" decoding="async">';
  }
  function isWide(p) { return p.tw > p.th * 1.15; }
  function tile(x, wide, mob) {
    var p = x.p, c = catOf(p), y = new Date(p.t * 1000).getFullYear();
    /* Na šířku: PC ořízne lehce na 16:9, panoramata a skoro čtvercové fotky neořezává (čtvercové jsou užší a na střed). */
    var nat = p.tw / p.th, ratio = "2 / 3", fig = "";
    if (wide && mob) ratio = p.tw + " / " + p.th;
    else if (wide) { var R = 16 / 9; ratio = nat < R ? (nat < 1.4 ? p.tw + " / " + p.th : "16 / 9") : p.tw + " / " + p.th; if (nat < 1.4) fig = ' style="flex-basis:' + (nat / R * 100).toFixed(1) + '%"'; }
    var sizes = wide ? "(max-width:700px) 100vw, 1184px" : (mob ? "50vw" : "(max-width:1232px) 33vw, 390px");
    return '<figure class="e-item"' + fig + '><button type="button" class="j" data-open="' + x.i + '" style="aspect-ratio:' + ratio + '" aria-label="' + L("Otevřít: ", "Open: ") + esc(titleOf(p)) + '">' +
      media(p, sizes) + "</button>" +
      "<figcaption><b>" + esc(titleOf(p)) + "</b>" + (function (t) { return t ? "<span>" + esc(t) + "</span>" : ""; })([p.d, p.y].filter(Boolean).join(", ")) + "</figcaption>" + "</figure>";
  }
  /* Rytmus podle návrhu: fotka na šířku přes celou šířku, pak řada fotek na výšku (3 na PC, 2 na mobilu). */
  function groupHTML(arr, mob) {
    var n = mob ? 2 : 3, L = arr.filter(function (x) { return isWide(x.p); }), P = arr.filter(function (x) { return !isWide(x.p); }), out = "", turn = 0;
    while (L.length || P.length) {
      if ((turn % 2 === 0 && L.length) || !P.length) out += '<div class="e-row">' + tile(L.shift(), true, mob) + "</div>";
      else out += '<div class="e-row" style="--n:' + n + '">' + P.splice(0, n).map(function (x) { return tile(x, false, mob); }).join("") + "</div>";
      turn++;
    }
    return out;
  }
  function editorialHTML(vis) {
    var mob = MQ.matches, all = vis.map(function (p, i) { return { p: p, i: i }; });
    if (state.filter !== "vse") return groupHTML(all, mob);
    var out = "", k = 0;
    while (k < all.length) {
      var cat = all[k].p.cat, grp = [];
      while (k < all.length && all[k].p.cat === cat) grp.push(all[k++]);
      out += '<h3 class="e-cat">' + esc(catOf(grp[0].p).label) + "</h3>" + groupHTML(grp, mob);
    }
    return out;
  }
  /* Redakční rozložení: fotky volně v 12sloupcové mřížce, každá s popiskem a číslem. */
  function workTile(p, i) {
    var c = catOf(p), meta = [p.d || c.label, p.y].filter(Boolean).join(", "), ratio = p.tw + " / " + p.th;
    return '<figure class="w ' + (p.tw > p.th * 1.15 ? "h" : "v") + '"><button type="button" class="j" data-open="' + i + '" style="aspect-ratio:' + ratio + '" aria-label="' + L("Otevřít: ", "Open: ") + esc(titleOf(p)) + '">' +
      media(p, "(max-width:700px) 100vw, 50vw") + '</button><figcaption><b>' + esc(titleOf(p)) + '</b><span>' + (i < 9 ? "0" : "") + (i + 1) + '</span>' +
      (meta ? '<small>' + esc(meta) + '</small>' : '') + '</figcaption></figure>';
  }
  /* Rozmístění: fotky na výšku užší (3–4 sloupce), na šířku širší (5–7), střídavě vlevo a vpravo s posunem dolů. */
  function worksHTML(vis) {
    var SV = [4, 3, 4, 3], SH = [6, 5, 7, 6], LS = [1, 3, 2, 1], RE = [13, 12, 13, 12], MT = [130, 60, 190, 90], leftEnd = 1, k = 0;
    return vis.map(function (p, i) {
      var wide = p.tw > p.th * 1.15, span = (wide ? SH : SV)[k % 4], side = i % 2, start, mt = 0;
      if (!side) { start = LS[k % 4]; leftEnd = start + span; }
      else {
        start = Math.max(leftEnd + 1, RE[k % 4] - span);
        if (start + span > 13) span = Math.max(3, 13 - start);
        mt = MT[k % 4]; k++;
      }
      return workTile(p, i).replace('<figure class="w', '<figure style="grid-column:' + start + ' / span ' + span + ';margin-top:' + mt + 'px" class="w');
    }).join("");
  }
  /* Mřížka: 6 políček na PC, 4 na tabletu, 3 na mobilu. Fotka na výšku = 1 políčko (výřez 4:5), fotka na šířku = 2 políčka. Celá fotka se ukáže po kliknutí. */
  function gridTile(p, i) {
    return '<figure class="gt' + ((p.w || p.tw) > (p.h || p.th) * 1.15 ? " h" : "") + '" style="--i:' + i + '"><button type="button" class="j" data-open="' + i + '" aria-label="' + L("Otevřít: ", "Open: ") + esc(titleOf(p)) + '">' +
      media(p, "(max-width:700px) 33vw, 16vw") + '<span class="gt-cap" aria-hidden="true"><b>' + esc(titleOf(p)) + "</b>" + (p.y ? "<span>" + esc(p.y) + "</span>" : "") + "</span></button></figure>";
  }
  /* Video se rozjede bez zvuku po najetí myší, na mobilu když je dlaždice uprostřed obrazovky. */
  var HOVER = window.matchMedia("(hover:hover) and (pointer:fine)").matches;
  var vio = !HOVER && "IntersectionObserver" in window ? new IntersectionObserver(function (es) {
    es.forEach(function (x) { var v = x.target; if (x.isIntersecting) { v.play().catch(function () {}); v.closest(".j").classList.add("playing"); } else { v.pause(); v.closest(".j").classList.remove("playing"); } });
  }, { rootMargin: "-30% 0px -30% 0px" }) : null;
  function wireVideos(root) {
    Array.prototype.forEach.call(root.querySelectorAll("video[data-hov]"), function (v) {
      var b = v.closest(".j"); if (!b || b._wired) return; b._wired = true;
      if (vio) { vio.observe(v); return; }
      b.addEventListener("mouseenter", function () { v.play().then(function () { b.classList.add("playing"); }).catch(function () {}); });
      b.addEventListener("mouseleave", function () { v.pause(); b.classList.remove("playing"); try { v.currentTime = 0.1; } catch (e) {} });
    });
  }
  /* ---------- Výstava: fotky jedna po druhé, celé, s popiskem ---------- */
  function two(n) { return (n < 9 ? "0" : "") + (n + 1); }
  function kind(p) { var w = p.tw || p.w, h = p.th || p.h; return w > h * 1.15 ? "L" : h > w * 1.15 ? "P" : "S"; }
  function ctxOf(p) { return [p.d, p.y].filter(Boolean).join(" · "); }
  function expoHTML(vis, total) {
    var alt = 0, POS = ["", "r", "c"];
    var figs = vis.map(function (p, i) {
      var k = kind(p), pos = k === "L" ? "" : POS[alt++ % 3], cx = ctxOf(p);
      var sizes = k === "L" ? "(max-width:900px) 100vw, 80vw" : "(max-width:900px) 86vw, 46vw";
      return '<figure class="x ' + k + (pos ? " " + pos : "") + '" data-k="' + i + '" style="--r:' + ((p.tw || p.w) / (p.th || p.h)).toFixed(4) + '">' +
        '<button type="button" class="j" data-open="' + i + '" style="aspect-ratio:' + (p.tw || p.w) + " / " + (p.th || p.h) + '" aria-label="' + L("Otevřít: ", "Open: ") + esc(titleOf(p)) + '">' + media(p, sizes) + "</button>" +
        '<figcaption><span class="x-t"><b>' + esc(titleOf(p)) + "</b>" + (cx ? "<i>" + esc(cx) + "</i>" : "") + '</span><span class="x-n">' + two(i) + " / " + two(total - 1) + "</span></figcaption></figure>";
    }).join("");
    var p0 = vis[0] || {};
    return '<div class="xpo-bar" aria-hidden="true"><span id="xBarN">01 / ' + two(total - 1) + '</span><button type="button" class="xpo-ov" data-ov>' + L("Přehled všech", "Overview") + "</button></div>" +
      '<div class="xpo"><aside class="xpo-side" aria-hidden="true"><div><div class="xs-n"><b id="xsN">01</b>' + L("z ", "of ") + two(total - 1) + '</div><div class="xs-t" id="xsT">' + esc(titleOf(p0)) + '</div><div class="xs-c" id="xsC">' + esc(ctxOf(p0)) + '</div>' +
      '<div class="xs-tk" id="xsTk">' + vis.map(function (_, i) { return "<i" + (i ? "" : ' class="on"') + "></i>"; }).join("") + '</div></div><button type="button" class="xpo-ov" data-ov>' + L("Přehled všech ", "Overview of all ") + total + " →</button></aside>" +
      '<div class="xpo-flow">' + figs + "</div></div>";
  }
  var xio = null, xin = null;
  function wireExpo(g, vis) {
    if (xio) xio.disconnect(); if (xin) xin.disconnect();
    if (!("IntersectionObserver" in window)) return;
    var figs = g.querySelectorAll(".x");
    if (!NOMOTION()) {
      g.classList.add("anim");
      xin = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("in"); xin.unobserve(e.target); } }); }, { rootMargin: "0px 0px -8% 0px" });
      Array.prototype.forEach.call(figs, function (f) { xin.observe(f); });
    }
    xio = new IntersectionObserver(function (es) { es.forEach(function (e) { if (e.isIntersecting) expoSide(+e.target.dataset.k, vis); }); }, { rootMargin: "-45% 0px -45% 0px" });
    Array.prototype.forEach.call(figs, function (f) { xio.observe(f); });
  }
  function expoSide(k, vis) {
    var p = vis[k]; if (!p) return; var tot = items().length;
    if ($("xsN")) { $("xsN").textContent = two(k); $("xsT").textContent = titleOf(p); $("xsC").textContent = ctxOf(p);
      Array.prototype.forEach.call($("xsTk").children, function (t, i) { t.classList.toggle("on", i === k); }); }
    if ($("xBarN")) $("xBarN").textContent = two(k) + " / " + two(tot - 1);
  }
  /* Přehled všech: malé náhledy v plném poměru, kliknutím skok na fotku. */
  function overview() {
    var ov = $("xov");
    if (!ov) {
      ov = document.createElement("div"); ov.id = "xov"; ov.className = "xov"; ov.setAttribute("role", "dialog"); ov.setAttribute("aria-modal", "true");
      ov.innerHTML = '<div class="xov-h"><b id="xovT"></b><button type="button" class="link-btn" id="xovX">' + L("Zavřít", "Close") + '</button></div><div class="xov-g" id="xovG"></div>';
      document.body.appendChild(ov);
      $("xovX").onclick = closeOv;
      $("xovG").addEventListener("click", function (e) { var b = e.target.closest("[data-j]"); if (!b) return; var j = +b.dataset.j; closeOv();
        if (j >= state.shown) { state.shown = Math.ceil((j + 1) / PAGE) * PAGE; renderGrid(); nbsp($("grid")); }
        var f = $("grid").querySelector('.x[data-k="' + j + '"]'); if (f) { f.classList.add("in"); window.scrollTo({ top: f.getBoundingClientRect().top + window.pageYOffset - (MQ.matches ? 110 : 120), behavior: "auto" }); } });
      document.addEventListener("keydown", function (e) { if (e.key === "Escape" && ov.classList.contains("open")) closeOv(); });
    }
    var l = items(), lab = state.filter === "vse" ? L("Vše", "All") : catOf({ cat: state.filter }).label;
    $("xovT").textContent = lab + " · " + l.length;
    $("xovG").innerHTML = l.map(function (p, i) { return '<button type="button" data-j="' + i + '" aria-label="' + esc(titleOf(p)) + '">' + (p.thumb ? '<img src="' + p.thumb + '" alt="" width="' + p.tw + '" height="' + p.th + '" loading="lazy">' : '<span class="vid-ph"></span>') + "<span>" + two(i) + "</span></button>"; }).join("");
    state.lastFocus = document.activeElement; ov.classList.add("open"); document.body.style.overflow = "hidden"; $("xovX").focus();
  }
  function closeOv() { var ov = $("xov"); if (!ov) return; ov.classList.remove("open"); document.body.style.overflow = ""; if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus({ preventScroll: true }); }
  function renderGrid() {
    var g = $("grid"), m = $("more");
    if (!DATA.photos.length) { g.className = ""; g.innerHTML = '<div class="empty">' + L("Galerie se právě připravuje. Ukázky práce rád pošlu e-mailem.", "The gallery is being prepared. I am happy to send samples by e-mail.") + '</div>'; m.innerHTML = ""; return; }
    if (state.view === "list") {
      var c = counts(); g.className = "catlist"; m.innerHTML = "";
      g.innerHTML = DATA.categories.filter(function (x) { return c[x.id]; }).map(function (x) {
        var cover = DATA.photos.filter(function (p) { return p.cat === x.id && p.thumb; })[0];
        return '<button type="button" class="cat-row" data-cat="' + x.id + '"><span class="cat-name">' + esc(x.label) + '</span><span class="cat-n">' + c[x.id] + '</span>' + (cover ? '<img class="cat-cover" src="' + cover.thumb + '" alt="" loading="lazy">' : "") + "</button>";
      }).join("");
      return;
    }
    var list = items(), vis = list.slice(0, state.shown);
    g.className = "xpo-wrap"; g.innerHTML = expoHTML(vis, list.length); wireVideos(g); wireExpo(g, vis);
    m.innerHTML = vis.length < list.length ? '<button type="button" class="xpo-more" id="moreBtn">' + L("Další fotky", "More photos") + " <span>(" + (list.length - vis.length) + ")</span></button>" : "";
    var mb = $("moreBtn"); if (mb) mb.onclick = function () { state.shown += PAGE; renderGrid(); nbsp($("grid")); };
  }
  function syncView() { if (!$("viewtog")) return; Array.prototype.forEach.call($("viewtog").children, function (b) { b.setAttribute("aria-pressed", String(b.dataset.v === state.view)); }); }
  if ($("viewtog")) $("viewtog").addEventListener("click", function (e) { var b = e.target.closest("[data-v]"); if (!b) return; state.view = b.dataset.v; if (state.view === "list") state.filter = "vse"; syncView(); renderFilters(); renderGrid(); });
  $("filters").addEventListener("click", function (e) { var b = e.target.closest("[data-f]"); if (!b) return; state.filter = b.dataset.f; state.shown = PAGE; renderFilters(); renderGrid(); });
  $("grid").addEventListener("click", function (e) {
    var cr = e.target.closest("[data-cat]");
    if (cr) { state.filter = cr.dataset.cat; state.view = "grid"; state.shown = PAGE; syncView(); renderFilters(); renderGrid(); $("portfolio").scrollIntoView(); return; }
    if (e.target.closest("[data-ov]")) { overview(); return; }
    var o = e.target.closest("[data-open]"); if (!o) return;
    var l = items(), k = +o.dataset.open;
    /* Na mobilu je fotka už přes celou šířku: otevírá se jen video nebo projekt. */
    if (MQ.matches && !l[k].vid && !l[k].proj) return;
    openFrom(l, k); if (!MQ.matches) zoomIn(o, l[k]);
  });
  if (MQ.addEventListener) MQ.addEventListener("change", function () { if (state.view === "grid") renderGrid(); });

  /* ---------- focus view ---------- */
  /* ---------- mobil: po kliknutí fotky na šířku stránky pod sebou ---------- */
  var feedOpen = false;
  function openFeed(list, i) {
    var all = [], start = 0;
    list.forEach(function (p, k) {
      var grp = p.proj ? DATA.photos.filter(function (x) { return x.proj === p.proj; }) : [p];
      if (k === i) start = all.length;
      all = all.concat(grp);
    });
    $("feedCat").textContent = catOf(list[i]).label;
    $("feedList").innerHTML = all.map(function (p, k) {
      var meta = [p.d, p.y].filter(Boolean).join(", "), link = p.pj && !p.proj ? '<a class="lb-proj" href="' + (EN ? "/en" : "") + "/projekty/" + p.pj.id + '/">' + esc(L("Z projektu ", "From the project ") + p.pj.t) + " →</a>" : "";
      var m = p.vid ? '<button type="button" class="j" data-v="' + k + '" aria-label="' + esc(titleOf(p)) + '">' + media(p, "100vw") + "</button>"
        : '<img src="' + p.thumb + '" srcset="' + p.thumb + " " + p.tw + "w, " + p.full + " " + p.w + 'w" sizes="100vw" width="' + p.tw + '" height="' + p.th + '" alt="' + esc(titleOf(p)) + '" ' + (Math.abs(k - start) > 2 ? 'loading="lazy" ' : "") + 'decoding="async">';
      return '<figure class="fd" id="fd' + k + '">' + m + "<figcaption><b>" + esc(titleOf(p)) + "</b>" + (meta ? "<span>" + esc(meta) + "</span>" : "") + link + "</figcaption></figure>";
    }).join("");
    $("feedList")._all = all; wireVideos($("feedList"));
    state.lastFocus = document.activeElement;
    $("feed").classList.add("open"); document.body.style.overflow = "hidden"; feedOpen = true;
    try { history.pushState({ feed: 1 }, ""); } catch (e) {}
    var t = $("fd" + start);
    requestAnimationFrame(function () { $("feed").scrollTop = t ? t.offsetTop - $("feed").querySelector(".feed-top").offsetHeight - 8 : 0; });
    $("feedClose").focus({ preventScroll: true, focusVisible: false });
  }
  function closeFeed(fromPop) {
    if (!feedOpen) return; feedOpen = false;
    $("feed").classList.remove("open"); document.body.style.overflow = ""; $("feedList").innerHTML = "";
    if (!fromPop && history.state && history.state.feed) history.back();
    if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus({ preventScroll: true });
  }
  $("feedClose").onclick = function () { closeFeed(false); };
  window.addEventListener("popstate", function () { closeFeed(true); });
  $("feedList").addEventListener("click", function (e) { var b = e.target.closest("[data-v]"); if (b) openLb([$("feedList")._all[+b.dataset.v]], 0); });

  function openFrom(list, i) {
    var p = list[i];
    if (p && p.proj) { var proj = DATA.photos.filter(function (x) { return x.proj === p.proj; }); if (proj.length > 1) { openLb(proj, proj.indexOf(p)); return; } }
    openLb(list, i);
  }
  function renderStrip() {
    var st = $("lbStrip"), l = state.lbList; st.hidden = l.length < 2;
    st.innerHTML = l.length < 2 ? "" : l.map(function (p, k) { return '<button type="button" class="lb-th" data-i="' + k + '" aria-label="Fotka ' + (k + 1) + ": " + esc(titleOf(p)) + '">' + (p.thumb ? '<img src="' + p.thumb + '" alt="" width="' + p.tw + '" height="' + p.th + '" loading="lazy">' : '<span class="vid-ph"></span>') + "</button>"; }).join("");
  }
  function openLb(list, i) { state.lbList = list; state.lbIndex = i; renderStrip(); state.lastFocus = document.activeElement; $("lb").classList.add("open"); document.body.style.overflow = "hidden"; showLb(); $("lbClose").focus(); }
  function showLb() {
    var l = state.lbList, i = state.lbIndex, p = l[i]; if (!p) return; var c = catOf(p);
    var img = $("lbImg"), box = $("lbVid");
    if (!box) { box = document.createElement("div"); box.className = "lb-vid"; box.id = "lbVid"; box.hidden = true; img.after(box); }
    box.innerHTML = ""; box.hidden = !p.vid; img.hidden = !!p.vid;
    if (p.vid) {
      var v = p.vid, tall = p.h > p.w;
      box.classList.toggle("tall", tall);
      box.innerHTML = v.type === "file" ? '<video src="' + v.src + '" controls autoplay playsinline></video>'
        : '<iframe src="' + (v.type === "yt" ? "https://www.youtube-nocookie.com/embed/" + v.id + "?autoplay=1&rel=0&playsinline=1" : "https://player.vimeo.com/video/" + v.id + "?autoplay=1") +
          '" title="' + esc(titleOf(p)) + '" allow="autoplay; fullscreen; picture-in-picture; encrypted-media" allowfullscreen></iframe>';
    } else { img.classList.add("loading"); img.onload = function () { img.classList.remove("loading"); }; img.src = p.thumb; img.alt = titleOf(p);
    var full = new Image(); full.onload = function () { if (state.lbList[state.lbIndex] === p) img.src = full.src; }; full.src = p.full; }
    $("lbTitle").textContent = titleOf(p); $("lbMeta").textContent = [p.d || c.label, p.y].filter(Boolean).join(", ");
    var pl = $("lbProj"); if (pl) { if (p.pj && !p.proj) { pl.href = (EN ? "/en" : "") + "/projekty/" + p.pj.id + "/"; pl.textContent = L("Z projektu ", "From the project ") + p.pj.t + " →"; pl.hidden = false; } else pl.hidden = true; }
    var st = $("lbStrip"), cur = null;
    Array.prototype.forEach.call(st.children, function (b, k) { var on = k === i; b.setAttribute("aria-current", String(on)); if (on) cur = b; });
    if (cur) requestAnimationFrame(function () { st.scrollLeft = cur.offsetLeft - st.clientWidth / 2 + cur.clientWidth / 2; });
    $("lbCount").textContent = l.length > 1 ? (p.proj && l.every(function (x) { return x.proj === p.proj; }) ? L("Projekt, ", "Project, ") : "") + (i + 1) + " / " + l.length : "";
    $("lbPrev").style.visibility = $("lbNext").style.visibility = l.length > 1 ? "visible" : "hidden";
    if (l[i + 1] && l[i + 1].thumb) { var n = new Image(); n.src = l[i + 1].thumb; }
  }
  function stepLb(d) { var n = state.lbList.length; if (n < 2) return; state.lbIndex = (state.lbIndex + d + n) % n; showLb(); }
  function closeLb() {
    var p = state.lbList[state.lbIndex], img = $("lbImg");
    var tile = !p || p.vid || NOMOTION() || MQ.matches ? null : $("grid").querySelector('[data-open="' + items().indexOf(p) + '"]');
    var r1 = tile && tile.getBoundingClientRect(), r0 = img.getBoundingClientRect();
    var done = function () { $("lbVid").innerHTML = ""; $("lb").classList.remove("open", "lb-fade"); document.body.style.overflow = ""; if (state.lastFocus && state.lastFocus.focus) state.lastFocus.focus({ preventScroll: true }); };
    if (!tile || !r0.width || r1.bottom < 0 || r1.top > innerHeight) { done(); return; }
    var c = flyer(img.currentSrc || img.src, r0);
    $("lb").classList.add("lb-fade"); img.style.visibility = "hidden";
    requestAnimationFrame(function () { requestAnimationFrame(function () { place(c, r1); }); });
    setTimeout(function () { c.remove(); img.style.visibility = ""; done(); }, 460);
  }
  /* Fotka plynule vyroste z dlaždice v mřížce do plné velikosti (a při zavření se vrátí). */
  function NOMOTION() { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; }
  function flyer(src, r) { var d = document.createElement("div"); d.className = "flyer"; d.innerHTML = '<img src="' + src + '" alt="">'; place(d, r); document.body.appendChild(d); return d; }
  function place(d, r) { d.style.left = r.left + "px"; d.style.top = r.top + "px"; d.style.width = r.width + "px"; d.style.height = r.height + "px"; }
  function zoomIn(tile, p) {
    if (!tile || !p || p.vid || NOMOTION()) return;
    var img = $("lbImg"), r0 = tile.getBoundingClientRect(), c = flyer(p.thumb, r0);
    img.style.visibility = "hidden"; $("lb").classList.add("lb-in");
    var ran = false, go = function () {
      if (ran) return; ran = true;
      var r1 = img.getBoundingClientRect(); if (!r1.width) { r1 = { left: innerWidth / 2 - 200, top: innerHeight / 2 - 250, width: 400, height: 500 }; }
      requestAnimationFrame(function () { place(c, r1); });
      setTimeout(function () { img.style.visibility = ""; c.remove(); $("lb").classList.remove("lb-in"); }, 470);
    };
    if (img.complete && img.naturalWidth) requestAnimationFrame(go); else { img.addEventListener("load", function f() { img.removeEventListener("load", f); go(); }); setTimeout(go, 600); }
  }
  $("lbStrip").addEventListener("click", function (e) { var b = e.target.closest("[data-i]"); if (!b) return; state.lbIndex = +b.dataset.i; showLb(); });
  $("lbClose").onclick = closeLb; $("lbPrev").onclick = function () { stepLb(-1); }; $("lbNext").onclick = function () { stepLb(1); };
  $("lb").addEventListener("click", function (e) { if (e.target.id === "lbStage") closeLb(); });
  /* Na počítači místo šipky popisek u kurzoru: levá půlka fotky = předchozí, pravá = další, mimo fotku = zavřít. */
  (function () {
    if (!window.matchMedia("(hover:hover) and (pointer:fine)").matches) return;
    var st = $("lbStage"), img = $("lbImg"), lab = document.createElement("span"); lab.className = "lb-cur"; lab.setAttribute("aria-hidden", "true"); $("lb").appendChild(lab);
    function zone(e) {
      var p = state.lbList[state.lbIndex]; if (!p || p.vid || e.target.closest(".lb-btn")) return "";
      var r = img.getBoundingClientRect(), inImg = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      if (!inImg || state.lbList.length < 2) return inImg && state.lbList.length < 2 ? "close" : (e.target === st ? "close" : "");
      return e.clientX < r.left + r.width / 2 ? "prev" : "next";
    }
    st.addEventListener("mousemove", function (e) {
      var z = zone(e); st.classList.toggle("cur-on", !!z);
      lab.textContent = z === "prev" ? L("← Předchozí", "← Previous") : z === "next" ? L("Další →", "Next →") : z === "close" ? L("Zavřít", "Close") : "";
      lab.style.transform = "translate(" + e.clientX + "px," + e.clientY + "px)"; lab.classList.toggle("show", !!z);
    });
    st.addEventListener("mouseleave", function () { lab.classList.remove("show"); st.classList.remove("cur-on"); });
    img.addEventListener("click", function (e) { var z = zone(e); if (z === "prev") stepLb(-1); else if (z === "next") stepLb(1); else if (z === "close") closeLb(); });
  })();
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && feedOpen && !$("lb").classList.contains("open")) closeFeed(false); });
  document.addEventListener("keydown", function (e) {
    if (!$("lb").classList.contains("open")) return;
    if (e.key === "Escape") closeLb(); else if (e.key === "ArrowLeft") stepLb(-1); else if (e.key === "ArrowRight") stepLb(1);
    else if (e.key === "Tab") { var f = Array.prototype.filter.call($("lb").querySelectorAll("button"), function (x) { return x.offsetParent && x.style.visibility !== "hidden"; }); var k = f.indexOf(document.activeElement); e.preventDefault(); f[(k + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
  });
  (function () {
    var x0 = null, y0 = 0, s = $("lbStage");
    s.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
    s.addEventListener("touchend", function (e) { if (x0 === null) return; var dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) stepLb(dx < 0 ? 1 : -1); x0 = null; }, { passive: true });
  })();

  /* ---------- contact ---------- */
  if ($("form")) {
  function mailBody() { return L("Dobrý den,\n\n", "Hello,\n\n") + $("fMsg").value.trim() + "\n\n" + $("fName").value.trim() + "\n" + $("fEmail").value.trim(); }
  $("fSend").onclick = function () {
    var err = $("fErr"), name = $("fName").value.trim(), mail = $("fEmail").value.trim(), msg = $("fMsg").value.trim(), bad = null;
    if (!name) bad = [L("Vyplňte prosím své jméno.", "Please fill in your name."), "fName"];
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) bad = [L("Zkontrolujte prosím e-mailovou adresu.", "Please check your e-mail address."), "fEmail"];
    else if (!msg) bad = [L("Napište prosím pár slov o tom, co potřebujete.", "Please write a few words about what you need."), "fMsg"];
    if (bad) { err.textContent = bad[0]; err.classList.add("show"); $(bad[1]).focus(); return; }
    err.classList.remove("show");
    var topic = $("fSubj").value.trim(), subj = (topic || L("Poptávka", "Enquiry")) + " – " + name;
    $("fMail").href = "mailto:zajicekkuba@seznam.cz?subject=" + encodeURIComponent(subj) + "&body=" + encodeURIComponent(mailBody());
    $("form").classList.add("sent"); $("fMail").focus();
  };
  $("fBack").onclick = function () { $("form").classList.remove("sent"); $("fMsg").focus(); };
  $("fCopy").onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(mailBody()).then(function () { toast(L("Text zprávy je zkopírovaný.", "The message text has been copied.")); }, function () { toast(L("Kopírování se nepovedlo, označte text ručně.", "Copying failed, please select the text manually.")); }); };

  }

  /* ---------- reviews ---------- */
  /* Jen křestní jméno a první písmeno příjmení: „Jakub Zajíček“ → „Jakub Z.“ */
  function shortName(n) { var w = String(n).trim().split(/\s+/).filter(Boolean); return w.length > 1 ? w[0] + " " + w[w.length - 1].charAt(0).toUpperCase() + "." : (w[0] || ""); }
  function initials(n) { return n.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join(""); }
  function renderReviews() {
    var r = DATA.reviews || [], g = $("revGrid");
    g.hidden = !r.length;
    g.innerHTML = r.map(function (x) {
      x = { name: shortName(x.name), text: x.text };
      return '<figure class="rv"><blockquote>„' + esc(x.text) + '“</blockquote><figcaption>' + esc(x.name) + "</figcaption></figure>";
    }).join("");
    $("revLead").textContent = r.length ? L("Fotil jsem vás? Budu rád za pár slov.", "Have I photographed you? I would love a few words.") : L("Zatím tu žádné recenze nejsou. Fotil jsem vás? Budete první.", "No reviews yet. Have I photographed you? Be the first.");
  }
  $("rOpen").onclick = function () { var f = $("rForm"), open = f.hidden; f.hidden = !open; this.setAttribute("aria-expanded", String(open)); if (open) $("rName").focus(); };
  function clean(s) { return s.replace(/\|/g, "/").replace(/\s+/g, " ").trim(); }
  function revBody() {
    var n = shortName($("rName").value), t = $("rText").value.trim();
    return L("Dobrý den,\n\nposílám recenzi na web.\n\nJméno: ", "Hello,\n\nhere is my review for the website.\n\nName: ") + n + L("\nRecenze: ", "\nReview: ") + t +
      L("\n\nSouhlasím se zveřejněním svého jména a recenze na webu atelierzajicek.cz.", "\n\nI agree to my name and review being published on atelierzajicek.cz.") + L("\n\n---\nŘádek pro recenze.txt:\n", "\n\n---\nLine for recenze.txt:\n") + clean(n) + " | " + clean(t);
  }
  $("rSend").onclick = function () {
    var err = $("rErr"), bad = null;
    if (!$("rName").value.trim()) bad = [L("Vyplňte prosím své jméno.", "Please fill in your name."), "rName"];
    else if ($("rText").value.trim().length < 10) bad = [L("Napište prosím aspoň jednu větu.", "Please write at least one sentence."), "rText"];
    else if (!$("rOk").checked) bad = [L("Pro zveřejnění je potřeba souhlas.", "Consent is required for publishing."), "rOk"];
    if (bad) { err.textContent = bad[0]; err.classList.add("show"); $(bad[1]).focus(); return; }
    err.classList.remove("show");
    $("rMail").href = "mailto:zajicekkuba@seznam.cz?subject=" + encodeURIComponent("Recenze na web – " + $("rName").value.trim()) + "&body=" + encodeURIComponent(revBody());
    $("rForm").classList.add("sent"); $("rMail").focus();
  };
  $("rBack").onclick = function () { $("rForm").classList.remove("sent"); $("rText").focus(); };
  $("rCopy").onclick = function () { if (navigator.clipboard) navigator.clipboard.writeText(revBody()).then(function () { toast(L("Text recenze je zkopírovaný.", "Review text copied.")); }, function () { toast(L("Kopírování se nepovedlo, označte text ručně.", "Copying failed, please select the text manually.")); }); };

  /* ---------- typografie: jednopísmenná slova (a, i, k, o, s, u, v, z) nezůstanou na konci řádku ---------- */
  var ONE = /(^|[\s\u00A0(„"'])([AaIiKkOoSsUuVvZz])[ \t\n\r]+(?=\S)/g;
  function nbsp(root) {
    var w = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) { return n.parentNode.closest("script,style,textarea,pre,code,input") ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; }
    }), n;
    while ((n = w.nextNode())) {
      var t = n.nodeValue, u = t.replace(ONE, "$1$2\u00A0").replace(ONE, "$1$2\u00A0");
      if (u !== t) n.nodeValue = u;
    }
  }

  /* ---------- start ---------- */
  /* ---------- menu: kategorie portfolia ---------- */
  function renderMenu() {
    if (!$("ddMenu")) return;
    var c = counts();
    $("ddMenu").innerHTML = DATA.categories.filter(function (x) { return c[x.id]; }).map(function (x) {
      return '<a href="#' + x.id + '" data-go="' + x.id + '">' + esc(x.label) + "</a>";
    }).join("") + ((DATA.projects || []).length ? '<a href="#projekty" class="dd-proj">Projekty</a>' : "");
  }
  function goCat(id) {
    state.filter = id; state.view = "grid"; state.shown = PAGE;
    syncView(); renderFilters(); renderGrid(); nbsp($("grid"));
    $("portfolio").scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }
  if ($("ddBtn")) {
  function ddClose() { $("navDd").classList.remove("open"); $("ddBtn").setAttribute("aria-expanded", "false"); }
  $("ddBtn").onclick = function (e) { e.stopPropagation(); var open = !$("navDd").classList.contains("open"); $("navDd").classList.toggle("open", open); this.setAttribute("aria-expanded", String(open)); if (open) { var f = $("ddMenu").querySelector("a"); if (f) f.focus(); } };
  $("ddMenu").addEventListener("click", function (e) {
    if (e.target.closest(".dd-proj")) { ddClose(); return; }
    var a = e.target.closest("[data-go]"); if (!a) return;
    e.preventDefault(); ddClose(); a.blur();
    history.pushState(null, "", a.dataset.go === "vse" ? "#portfolio" : "#" + a.dataset.go);
    goCat(a.dataset.go);
  });
  document.addEventListener("click", function (e) { if (!e.target.closest("#navDd")) ddClose(); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape" && $("navDd").classList.contains("open")) { ddClose(); $("ddBtn").focus(); } });
  }
  function fromHash() { var h = decodeURIComponent(location.hash.slice(1)); if (h && CAT[h]) goCat(h); }
  window.addEventListener("hashchange", fromHash);

  /* ---------- tlačítko „Přeskočit portfolio“: ukáže se jen při procházení dlouhé galerie ---------- */
  var skipTick = false;
  function skipCheck() {
    skipTick = false;
    var sec = $("portfolio"), r = sec.getBoundingClientRect(), vh = window.innerHeight;
    var show = $("grid").offsetHeight > vh && r.top < vh * 0.25 && r.bottom > vh * 1.2;
    if (!$("skipPf")) return;
    $("skipPf").classList.toggle("show", show);
    $("skipPf").tabIndex = show ? 0 : -1;
  }
  window.addEventListener("scroll", function () { if (!skipTick) { skipTick = true; requestAnimationFrame(skipCheck); } }, { passive: true });
  window.addEventListener("resize", skipCheck);

  /* ---------- projekty: index pod galerií, odkazy na podstránky /projekty/<nazev>/ ---------- */
  function renderProjects() {
    var list = (DATA && DATA.projects) || [], sec = $("projekty");
    if (!sec) return;
    sec.hidden = !list.length;
    if ($("navProj")) $("navProj").hidden = !list.length;
    $("prGrid").className = "ix"; $("prGrid")._list = list;
    $("prGrid").innerHTML = list.map(function (p, i) {
      return '<a class="ix-r" href="projekty/' + encodeURIComponent(p.id) + '/"><span class="ix-th"><img src="' + esc(p.thumb) + '" width="' + p.tw + '" height="' + p.th + '" alt="" loading="lazy" decoding="async"></span><span class="ix-n">' + (i < 9 ? "0" : "") + (i + 1) + '</span><span class="ix-t">' + esc(p.title) + '</span>' +
        '<span class="ix-f">' + esc(p.field || "") + '</span><span class="ix-y">' + esc(p.year || "") + '</span><span class="ix-a" aria-hidden="true">↗</span></a>';
    }).join("");
  }

  /* Index: na počítači se u kurzoru ukáže titulní fotka projektu. */
  (function () {
    var g = $("prGrid"); if (!g || !window.matchMedia("(hover:hover) and (pointer:fine)").matches) return;
    var pv = document.createElement("div"); pv.className = "ix-pv"; pv.setAttribute("aria-hidden", "true"); pv.innerHTML = "<img alt=\"\">"; document.body.appendChild(pv);
    var im = pv.querySelector("img"), cur = -1;
    g.addEventListener("mousemove", function (e) {
      var r = e.target.closest(".ix-r"); if (!r) return;
      var i = Array.prototype.indexOf.call(g.children, r), p = (g._list || [])[i]; if (!p) return;
      if (i !== cur) { cur = i; im.src = p.thumb; }
      var w = 300, h = w * (p.th / p.tw), x = Math.min(innerWidth - w - 24, e.clientX + 28), y = Math.max(12, Math.min(innerHeight - h - 12, e.clientY - h / 2));
      pv.style.width = w + "px"; pv.style.transform = "translate(" + x + "px," + y + "px)"; pv.classList.add("show");
    });
    g.addEventListener("mouseleave", function () { pv.classList.remove("show"); cur = -1; });
  })();

  var hashDone = false;
  function renderAll() {
    renderFilm(); renderFilters(); renderGrid(); renderReviews(); renderMenu(); renderProjects(); nbsp(document.body);
    if (!hashDone && DATA.categories.length) { hashDone = true; fromHash(); }
  }
  renderAll();
  fetch(EN ? "/gallery.json" : "gallery.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (d) {
    DATA = toEN(d); CAT = {}; d.categories.forEach(function (c) { CAT[c.id] = c; }); renderAll();
  }).catch(function () { renderAll(); });
})();

/* Úvodní fotka: barva textu podle jasu fotky v místě, kde je text (dole vlevo). */
(function () {
  var sec = document.querySelector(".hero-photo");
  var img = sec && sec.querySelector(".hp-media img");
  if (!img) return;
  function tone() {
    try {
      var W = 64, H = 36, c = document.createElement("canvas");
      c.width = W; c.height = H;
      var x = c.getContext("2d", { willReadFrequently: true });
      x.drawImage(img, 0, 0, W, H);
      var y0 = Math.round(H * 0.45), d = x.getImageData(0, y0, Math.round(W * 0.5), H - y0).data, s = 0, n = 0;
      for (var i = 0; i < d.length; i += 4) { s += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
      var light = s / n / 255 > 0.55;
      sec.classList.toggle("tone-light", light);
      sec.classList.toggle("tone-dark", !light);
    } catch (e) {}
  }
  if (img.complete && img.naturalWidth) tone(); else img.addEventListener("load", tone);
})();

/* Úvodní prezentace: fotky se střídají po 5 s, pruhy dole ukazují průběh a dají se kliknout, na mobilu jde i přejet prstem. */
(function () {
  var sec = document.querySelector(".hero-photo.has-slides");
  if (!sec) return;
  var slides = [].slice.call(sec.querySelectorAll(".hp-slide")),
      dots = [].slice.call(sec.querySelectorAll(".hp-dot"));
  if (slides.length < 2) return;
  var TIME = 5000, cur = 0, timer = null, started = 0, left = TIME,
      still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  sec.style.setProperty("--hp-time", TIME / 1000 + "s");
  /* Fotka se stáhne až když je potřeba (úvod se tak načte rychleji). */
  function wake(sl) {
    if (!sl) return;
    var so = sl.querySelector("source[data-srcset]"), im = sl.querySelector("img[data-src]");
    if (so) { so.srcset = so.getAttribute("data-srcset"); so.removeAttribute("data-srcset"); }
    if (im) { im.src = im.getAttribute("data-src"); im.removeAttribute("data-src"); }
  }
  function show(i) {
    cur = (i + slides.length) % slides.length;
    wake(slides[cur]);
    slides.forEach(function (s, k) { s.classList.toggle("is-active", k === cur); });
    dots.forEach(function (d, k) {
      d.classList.remove("is-active");
      d.classList.toggle("is-done", k < cur);
      d.setAttribute("aria-current", k === cur ? "true" : "false");
    });
    void (dots[cur] && dots[cur].offsetWidth); /* restart animace pruhu */
    if (dots[cur]) dots[cur].classList.add("is-active");
    var light = slides[cur].getAttribute("data-tone") === "light";
    sec.classList.toggle("tone-light", light);
    sec.classList.toggle("tone-dark", !light);
    sec.classList.toggle("side-active", slides[cur].classList.contains("is-side"));
    var nx = slides[(cur + 1) % slides.length]; /* další fotku načíst dopředu, ale až po načtení stránky */
    if (document.readyState === "complete") wake(nx); else window.addEventListener("load", function () { wake(nx); }, { once: true });
    schedule(TIME);
  }
  function schedule(ms) {
    clearTimeout(timer);
    if (still) return;
    left = ms; started = Date.now();
    timer = setTimeout(function () { show(cur + 1); }, ms);
  }
  function pause() {
    if (sec.classList.contains("is-paused")) return;
    clearTimeout(timer); left = Math.max(0, left - (Date.now() - started));
    sec.classList.add("is-paused");
  }
  function resume() {
    if (!sec.classList.contains("is-paused")) return;
    sec.classList.remove("is-paused"); schedule(left);
  }
  dots.forEach(function (d, k) { d.addEventListener("click", function () { sec.classList.remove("is-paused"); show(k); }); });
  document.addEventListener("visibilitychange", function () { document.hidden ? pause() : resume(); });
  var x0 = null;
  sec.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
  sec.addEventListener("touchend", function (e) {
    if (x0 === null) return;
    var dx = e.changedTouches[0].clientX - x0; x0 = null;
    if (Math.abs(dx) > 45) show(cur + (dx < 0 ? 1 : -1));
  }, { passive: true });
  show(0);
})();

/* Malý pozdrav pro zvědavce, kteří otevřou vývojářskou konzoli 🙂 */
try { console.log(L("%cAhoj, zvědavče 👋%c\nTenhle web nafotil, navrhl a poskládal Jakub Zajíček.\nDívám se na svět po svém → atelierzajicek.cz", "%cHi there, curious one 👋%c\nThis site was photographed, designed and built by Jakub Zajíček.\nI see the world my own way → atelierzajicek.cz"), "font:600 16px serif;color:#36492E", "font:13px sans-serif;color:#555"); } catch (e) {}

/* Hlavička: nad úvodem průhledná s bílým písmem, po odjetí z úvodu bílá. */
(function () {
  var h = document.getElementById("head"), hero = document.getElementById("uvod");
  if (!h || !hero) return;
  function upd() { h.classList.toggle("solid", hero.getBoundingClientRect().bottom < 60); }
  upd(); window.addEventListener("scroll", upd, { passive: true }); window.addEventListener("resize", upd);
})();
