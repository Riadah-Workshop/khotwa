/* Khotwa showcase: simulation core. Sample data only; nothing here talks to a server. */
(function (w) {
  "use strict";
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var Sim = w.Sim = { lang: "ar", I: {}, M: {}, H: [], onLang: [], keepUrl: false };
  Sim.$ = $; Sim.$$ = $$;
  Sim.D = function (o) { for (var k in o) Sim.I[k] = o[k]; };
  Sim.t = function (k) { var v = Sim.I[k]; return v ? v[Sim.lang === "ar" ? 1 : 0] : k; };
  Sim.fmt = function (n, d) { d = d || 0; return Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d }); };
  Sim.sar = function (n, d) { d = d === undefined ? 2 : d; return Sim.lang === "ar" ? Sim.fmt(n, d) + " ر.س" : "SAR " + Sim.fmt(n, d); };
  Sim.nm = function (o) { return o[Sim.lang]; };
  Sim.esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };
  Sim.clock = function () { var d = new Date(); return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2); };
  Sim.sb = function () { return '<div class="sbar"><span>9:41</span><span>●●● ▮</span></div>'; };
  Sim.back = function (to, label) { return '<button class="btn sm" data-a="go" data-v="' + to + '" style="align-self:flex-start">' + (Sim.lang === "ar" ? "→" : "←") + " " + (label || Sim.t("back")) + "</button>"; };
  Sim.phone = function (label, body, over) {
    return '<div class="pcol"><div class="plabel">' + label + '</div><div class="phone"><div class="screen">' + (over || "") + body + "</div></div></div>";
  };
  Sim.steps = function (done, n, key) {
    var first = 0, i, j, h = "";
    for (j = 1; j <= n; j++) { if (!done[j]) { first = j; break; } }
    for (i = 1; i <= n; i++) {
      h += '<li class="' + (done[i] ? "done" : (i === first ? "cur" : "")) + '"><span class="n">' + (done[i] ? "✓" : i) + "</span>" + Sim.t(key + i) + "</li>";
    }
    return '<ol class="steps">' + h + "</ol>";
  };
  Sim.ctl = function (extra) {
    return '<div class="ctl">' + (extra || "") + '<button class="btn amb" data-a="auto">' + Sim.t("autorun") + '</button><button class="btn" data-a="reset">' + Sim.t("reset") + "</button></div>";
  };
  Sim.head = function (h, sub) { return '<h2>' + Sim.t(h) + '</h2><p class="sub">' + Sim.t(sub) + "</p>"; };
  Sim.chip = function (txt, cls) { return '<span class="chip' + (cls ? " " + cls : "") + '">' + txt + "</span>"; };
  Sim.sleep = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  Sim.mapSvg = function (opts) { return Sim.M2.map(opts); };

  /* Lab and site both load the same modules. A module is {init(h) -> state, view(h) -> html, act(h, a, v, el), demo(h) -> [fn]} */
  Sim.mod = function (id, def) { Sim.M[id] = def; };

  function paint(h) {
    var keep = $$(".screen", h.root).map(function (e) { return e.scrollTop; });
    h.root.innerHTML = h.def.view(h);
    $$(".screen", h.root).forEach(function (e, i) { e.scrollTop = keep[i] || 0; });
  }
  Sim.refresh = paint;
  function play(h) {
    h.S = h.def.init(h); paint(h);
    var id = ++h.run, seq = h.def.demo(h), i;
    return (async function () {
      for (i = 0; i < seq.length; i++) {
        if (id !== h.run) return;
        seq[i](h); paint(h);
        await Sim.sleep(h.def.delay || 1300);
      }
    })();
  }
  Sim.play = play;
  function wire(h) {
    h.root.addEventListener("click", function (e) {
      var b = e.target.closest("[data-a]");
      if (!b || !h.root.contains(b)) return;
      var a = b.getAttribute("data-a"), v = b.getAttribute("data-v");
      if (a === "reset") { h.run++; h.S = h.def.init(h); paint(h); return; }
      if (a === "auto") { play(h); return; }
      h.def.act(h, a, v, b);
      paint(h);
    });
    h.root.addEventListener("input", function (e) {
      var el = e.target, k = el.getAttribute && el.getAttribute("data-bind");
      if (!k) return;
      h.S[k] = el.type === "checkbox" ? el.checked : el.value;
      if (h.def.onbind) { h.def.onbind(h, k, el); paint(h); }
    });
  }

  Sim.setLang = function (l) {
    Sim.lang = l === "en" ? "en" : "ar";
    var d = document.documentElement;
    d.lang = Sim.lang; d.dir = Sim.lang === "ar" ? "rtl" : "ltr";
    $$("[data-i]").forEach(function (el) { el.textContent = Sim.t(el.getAttribute("data-i")); });
    $$("[data-lang]").forEach(function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-lang") === Sim.lang); });
    $$("[data-href]").forEach(function (a) { a.setAttribute("href", a.getAttribute("data-href") + (Sim.keepUrl ? "?lang=" + Sim.lang : "")); });
    var tt = $("[data-title]"); if (tt) document.title = Sim.t(tt.getAttribute("data-title"));
    Sim.H.forEach(paint);
    Sim.onLang.forEach(function (f) { f(); });
    if (Sim.keepUrl) { try { var u = new URL(location.href); u.searchParams.set("lang", Sim.lang); history.replaceState(null, "", u.toString()); } catch (e) { /* ignore */ } }
  };

  Sim.start = function (defLang) {
    var l = defLang, m = /[?&]lang=(ar|en)/.exec(location.search || "");
    if (m) l = m[1];
    $$("[data-mod]").forEach(function (root) {
      var def = Sim.M[root.getAttribute("data-mod")];
      if (!def) return;
      var h = { root: root, def: def, run: 0, S: null };
      h.S = def.init(h);
      wire(h);
      Sim.H.push(h);
    });
    $$("[data-lang]").forEach(function (b) { b.addEventListener("click", function () { Sim.setLang(b.getAttribute("data-lang")); }); });
    $$("[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { Sim.tab(b.getAttribute("data-tab")); });
    });
    Sim.setLang(l);
  };
  Sim.tab = function (id) {
    $$("[data-tab]").forEach(function (x) { x.setAttribute("aria-selected", x.getAttribute("data-tab") === id); });
    $$(".pane").forEach(function (p) { p.classList.toggle("on", p.id === id); });
  };

  /* A small route map used by the school bus simulation. */
  Sim.M2 = {
    map: function (o) {
      var W = 300, H = 170, pts = o.stops, i, s = "", line = pts.map(function (p) { return p.x + "," + p.y; }).join(" ");
      s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="12" fill="#E8EFE6"/>';
      s += '<path d="M0 118 C80 100 120 150 210 120 S290 80 300 90" stroke="#D2DCD0" stroke-width="10" fill="none"/>';
      s += '<polyline points="' + line + '" fill="none" stroke="#0E6B50" stroke-width="3" stroke-dasharray="6 4" stroke-linecap="round" stroke-linejoin="round"/>';
      for (i = 0; i < pts.length; i++) {
        s += '<circle cx="' + pts[i].x + '" cy="' + pts[i].y + '" r="' + (pts[i].school ? 9 : 7) + '" fill="' + (pts[i].school ? "#0B3A2C" : (pts[i].done ? "#1F9D74" : "#fff")) + '" stroke="#0B3A2C" stroke-width="2"/>';
        s += '<text x="' + pts[i].x + '" y="' + (pts[i].y + 4) + '" text-anchor="middle" font-size="10" font-weight="700" fill="' + (pts[i].school || pts[i].done ? "#fff" : "#0B3A2C") + '">' + (pts[i].school ? "S" : (i + 1)) + "</text>";
      }
      if (o.pin) s += '<path d="M' + o.pin.x + " " + (o.pin.y + 4) + 'c-8-11-10-14-10-19a10 10 0 1 1 20 0c0 5-2 8-10 19z" fill="#F2A33A" stroke="#8F4A06" stroke-width="1.5"/><circle cx="' + o.pin.x + '" cy="' + (o.pin.y - 15) + '" r="3.5" fill="#fff"/>';
      if (o.bus) s += '<g transform="translate(' + (o.bus.x - 13) + "," + (o.bus.y - 9) + ')"><rect width="26" height="18" rx="5" fill="#F2A33A" stroke="#14231C" stroke-width="1.5"/><rect x="4" y="4" width="7" height="6" rx="1.5" fill="#fff"/><rect x="14" y="4" width="7" height="6" rx="1.5" fill="#fff"/><circle cx="7" cy="19" r="2.6" fill="#14231C"/><circle cx="19" cy="19" r="2.6" fill="#14231C"/></g>';
      return '<svg class="map" viewBox="0 0 ' + W + " " + H + '" width="100%" role="img" aria-label="' + Sim.esc(o.label || "") + '">' + s + "</svg>";
    }
  };

  /* QR drawing used by the Fushati and bus simulations: a deterministic pattern, never a valid code. */
  Sim.qr = function (seed) {
    var N = 21, c = 0, i, u = 7, cells = "";
    for (i = 0; i < seed.length; i++) c = (c * 31 + seed.charCodeAt(i)) >>> 0;
    function rnd() { c = (c * 1664525 + 1013904223) >>> 0; return c / 4294967296; }
    function fin(x, y) { return '<rect x="' + x * u + '" y="' + y * u + '" width="' + 7 * u + '" height="' + 7 * u + '" fill="#14231C"/><rect x="' + (x + 1) * u + '" y="' + (y + 1) * u + '" width="' + 5 * u + '" height="' + 5 * u + '" fill="#fff"/><rect x="' + (x + 2) * u + '" y="' + (y + 2) * u + '" width="' + 3 * u + '" height="' + 3 * u + '" fill="#14231C"/>'; }
    for (var y = 0; y < N; y++) for (var x = 0; x < N; x++) {
      if ((x < 8 && y < 8) || (x > N - 9 && y < 8) || (x < 8 && y > N - 9)) continue;
      if (rnd() > .52) cells += '<rect x="' + x * u + '" y="' + y * u + '" width="' + u + '" height="' + u + '" fill="#14231C"/>';
    }
    return '<svg class="qr" width="150" height="150" viewBox="0 0 ' + N * u + " " + N * u + '" role="img" aria-label="QR">' + cells + fin(0, 0) + fin(N - 7, 0) + fin(0, N - 7) + "</svg>";
  };

  Sim.D({
    autorun: ["Play full demo", "تشغيل العرض كاملًا"], reset: ["Reset", "إعادة ضبط"], back: ["Back", "رجوع"],
    sample_tag: ["Simulation", "محاكاة"],
    sample_banner: ["Sample data that stays in your browser. Nothing here is connected to the live Khotwa or Fushati system.", "بيانات تجريبية تبقى في متصفحك. لا شيء هنا مرتبط بنظام خطوة أو فسحتي الفعلي."]
  });
})(window);
