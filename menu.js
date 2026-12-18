/* Společné pro hlavní stránku i stránky projektů:
   hodiny v hlavičce (čas v Ostravě), menu přes celou obrazovku na mobilu,
   zvýraznění sekce v bočním menu a kopírování e-mailu po kliknutí. */
(function () {
  var EN = document.documentElement.lang === "en";
  function L(cs, en) { return EN ? en : cs; }
  var $ = function (id) { return document.getElementById(id); };

  function toast(msg) {
    var t = $("toast");
    if (!t) { t = document.createElement("div"); t.id = "toast"; t.className = "toast"; t.setAttribute("role", "status"); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add("show"); clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove("show"); }, 2600);
  }
  /* ---------- hodiny ---------- */
  var clock = $("clock");
  if (clock) {
    var f; try { f = new Intl.DateTimeFormat("cs-CZ", { timeZone: "Europe/Prague", hour: "2-digit", minute: "2-digit" }); } catch (e) { f = null; }
    var tick = function () { var d = new Date(); clock.textContent = f ? f.format(d) : d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0"); clock.setAttribute("datetime", d.toISOString()); };
    tick(); setInterval(tick, 15000);
  }

  /* ---------- barva stránky: podle slunce / světlá / tmavá ---------- */
  var tb = $("themeBtn");
  if (tb && window.barva) {
    var NAMES = { "": L("podle slunce", "follows the sun"), den: L("světlá", "light"), noc: L("tmavá", "dark") };
    var cur = function () { try { return localStorage.getItem("barva") || ""; } catch (e) { return ""; } };
    var paint = function (m) { tb.dataset.mode = m || "auto"; var t = L("Barva stránky: ", "Page colour: ") + NAMES[m]; tb.title = t; tb.setAttribute("aria-label", t); };
    paint(cur());
    /* Každé ťuknutí viditelně změní barvu: z „podle slunce“ na opak toho, co je teď vidět, a dalším ťuknutím zpět na „podle slunce“. */
    var isDark = function () { var v = (getComputedStyle(document.documentElement).getPropertyValue("--bg").match(/\d+/g) || [255, 255, 255]).map(Number); return (0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]) / 255 < 0.45; };
    tb.addEventListener("click", function () {
      var m = cur() ? "" : (isDark() ? "den" : "noc"); window.barva(m); paint(m);
      toast(L("Barva stránky: ", "Page colour: ") + NAMES[m]);
    });
  }

  /* ---------- mobil: menu přes celou obrazovku ---------- */
  var btn = $("menuBtn"), mm = $("mmenu");
  if (btn && mm) {
    var label = btn.querySelector("span");
    var setOpen = function (open) {
      mm.classList.toggle("open", open); document.documentElement.classList.toggle("mm-open", open);
      btn.setAttribute("aria-expanded", String(open)); label.textContent = open ? L("Zavřít", "Close") : "Menu";
      document.body.style.overflow = open ? "hidden" : "";
      if (open) { var a = mm.querySelector("a"); if (a) a.focus({ preventScroll: true }); }
    };
    btn.addEventListener("click", function () { setOpen(!mm.classList.contains("open")); });
    mm.addEventListener("click", function (e) { if (e.target.closest("a")) setOpen(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && mm.classList.contains("open")) { setOpen(false); btn.focus(); } });
    window.matchMedia("(min-width:701px)").addEventListener("change", function (m) { if (m.matches) setOpen(false); });
  }

  /* ---------- menu v hlavičce a menu na mobilu ukazují sekci, kde právě jsi ---------- */
  var links = Array.prototype.slice.call(document.querySelectorAll(".site-head .nav a, .mmenu nav a"));
  var ids = links.map(function (a) { var h = a.getAttribute("href") || ""; return h.charAt(0) === "#" ? h.slice(1) : ""; }).filter(Boolean);
  var secs = ids.filter(function (id, i) { return ids.indexOf(id) === i && $(id); }).map($);
  if (secs.length && "IntersectionObserver" in window) {
    var mark = function (id) { links.forEach(function (a) { var on = a.getAttribute("href") === "#" + id; a.classList.toggle("on", on); if (on) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current"); }); };
    var io = new IntersectionObserver(function (es) { es.forEach(function (x) { if (x.isIntersecting) mark(x.target.id); }); }, { rootMargin: "-45% 0px -50% 0px" });
    secs.forEach(function (s) { io.observe(s); });
    var hero = $("uvod"); if (hero) new IntersectionObserver(function (es) { if (es[0].isIntersecting) mark(""); }, { rootMargin: "-45% 0px -50% 0px" }).observe(hero);
  }

  /* ---------- e-mail: kliknutí ho zároveň zkopíruje ---------- */
  document.addEventListener("click", function (e) {
    var a = e.target.closest('a.mail[href^="mailto:"]'); if (!a || !navigator.clipboard) return;
    var mail = a.getAttribute("href").slice(7).split("?")[0];
    navigator.clipboard.writeText(mail).then(function () { toast(L("E-mail zkopírován: ", "E-mail copied: ") + mail); }, function () {});
  });
})();
