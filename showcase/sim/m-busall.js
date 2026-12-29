/* The whole school transport on one trip: school management, the transport company, the operations manager, the driver and the parent.
   Sample data only. Every rule shown here is one the platform has (docs/SCHOOL-BUS.md); nothing is shown that is not built. */
(function () {
  "use strict";
  var Sim = window.Sim, t = Sim.t, esc = Sim.esc, sb = Sim.sb, S = null, TM = null;
  var TODAY = "2026-12-29", DAY = 86400000;

  var KIDS = { k1: { n: ["Lina", "لينا"], stop: 1 }, k2: { n: ["Omar", "عمر"], stop: 2 }, k3: { n: ["Yazan", "يزن"], stop: 2 }, k4: { n: ["Sara", "سارة"], stop: 2 }, k5: { n: ["Hamad", "حمد"], stop: 0 } };
  var ORDER = ["k1", "k2", "k3", "k4"], MINE = { k2: 1, k4: 1 };
  var STOPS = [{ x: 62, y: 120 }, { x: 150, y: 90 }, { x: 262, y: 36, school: true }];
  var BUS = [[24, 142], [44, 131], [54, 124], [62, 120], [110, 103], [140, 94], [150, 90], [252, 46]];
  var PINS = [{ x: 146, y: 78 }, { x: 156, y: 100 }, { x: 134, y: 92 }];
  var J = [null, { k: "near", s: 1 }, { k: "door", s: 1 }, { k: "here", s: 1 }, { k: "near", s: 2 }, { k: "door", s: 2 }, { k: "here", s: 2 }, { k: "school" }];
  var TTL = { near: 1800, door: 300, here: 300 };
  var ROLES = ["school", "owner", "ops", "driver", "parent"];
  var MAKES = ["Toyota", "Hyundai", "Isuzu", "Mitsubishi", "Nissan", "Mercedes-Benz", "Ford"];
  var TYPES = { hiace: [12, 14, 15], coaster: [18, 22, 26, 30], large: [40, 45, 50, 55, 60] };
  var ACTIONS = ["fleet", "team", "papers", "alerts", "hand_entry", "stops"];
  var CAP_OPS = { fleet: 1, team: 1, papers: 1, alerts: 1, hand_entry: 1 }, CAP_DRV = { papers: 1, hand_entry: 1, stops: 1 };
  var KINDS = ["near", "door", "here", "boarded", "school", "stop", "wrong", "late", "breakdown", "off_school", "correction"];
  var HIST = [
    { off: 0, bus: 3, drv: "saad", run: "am", score: 90 }, { off: 1, bus: 3, drv: "saad", run: "pm", score: 86 }, { off: 1, bus: 5, drv: "fahd", run: "am", score: 94 },
    { off: 3, bus: 5, drv: "fahd", run: "pm", score: 92 }, { off: 6, bus: 3, drv: "saad", run: "am", score: 72 }, { off: 12, bus: 5, drv: "fahd", run: "am", score: 95 },
    { off: 25, bus: 3, drv: "saad", run: "pm", score: 88, old: true }, { off: 40, bus: 3, drv: "saad", run: "am", score: 91 }, { off: 80, bus: 5, drv: "fahd", run: "pm", score: 93 }
  ];
  var ROUTE = [[24, 142], [58, 122], [92, 130], [126, 98], [158, 106], [190, 72], [216, 86], [246, 54], [270, 42], [278, 26]];
  var N = 240, TRIP = null;

  function nm(k) { return KIDS[k].n[Sim.lang === "ar" ? 1 : 0]; }
  function p2(n) { return ("0" + n).slice(-2); }
  function clk(s) { return p2(Math.floor(s / 3600)) + ":" + p2(Math.floor((s % 3600) / 60)) + ":" + p2(s % 60); }
  function rep(s, o) { return s.replace(/\{(\w+)\}/g, function (m, k) { return o[k] === undefined ? m : o[k]; }); }
  function btn(a, v, label, cls, dis) { return '<button class="btn' + (cls ? " " + cls : "") + '" data-a="' + a + '"' + (v !== undefined && v !== null ? ' data-v="' + esc(v) + '"' : "") + (dis ? " disabled" : "") + ">" + label + "</button>"; }
  function opt(a, v, label, on, dis) { return btn(a, v, label, "sm" + (on ? " on" : ""), dis); }
  function hint(s) { return '<p class="hint">' + s + "</p>"; }
  function box(inner, cls) { return '<div class="ba-box' + (cls ? " " + cls : "") + '">' + inner + "</div>"; }
  function lbl(a, b) { return '<div class="row"><span>' + a + "</span>" + (b || "") + "</div>"; }
  function fmtDay(off) { var d = new Date(Date.parse(TODAY) - off * DAY); return d.getUTCFullYear() + "-" + p2(d.getUTCMonth() + 1) + "-" + p2(d.getUTCDate()); }
  function dayDiff(iso) { return Math.round((Date.parse(iso) - Date.parse(TODAY)) / DAY); }
  function addYear(iso) { return (Number(iso.slice(0, 4)) + 1) + iso.slice(4); }

  /* ---------------------------------------------------------------------------------------------------------------- state */
  function docs() { return { dl: { has: true, end: "2028-02-10", ask: false }, ip: { has: true, end: "2026-12-20", ask: false }, vr: { has: false, end: null, ask: false }, pi: { has: true, end: "2027-01-14", ask: false } }; }
  function mk() {
    stopRp();
    var s = {
      role: "parent", tab: "pa_today", who: "sa", phone: "open", pkid: "k2", pin: null, pinTry: 0, consent: false, pinNote: 0, cardVer: 1, flash: false, wake: null, excusedMsg: 0,
      trip: "idle", tick: 0, sec: 23400, arrived: {}, dwell: {}, late: 0, broke: false, offline: false, q: [], mode: "auto", sinned: false,
      kids: { k1: { st: "wait" }, k2: { st: "wait" }, k3: { st: "wait" }, k4: { st: "wait" } }, excused: {}, changes: 0, sticker: -1, refusal: null, toast: "", hand: null, ask: null, stranger: null,
      notes: [], log: [], alerts: [], aid: 0, resolving: null,
      moved: false, drvMoved: false, readBy: "phone", readers: [], barcode: false, limit: 80, fee: 150, place: 0, placeSet: false, caps: { ops: Object.assign({}, CAP_OPS), drv: Object.assign({}, CAP_DRV) },
      scope: { ops: "all", drv: "some" }, osch: "A", mv: "bus", mvDrv: true, mvNote: "", mvAsk: false, docs: docs(), buses: [{ k: "b3", m: "Toyota", ty: "coaster", seats: 22, plate: "ABC 1234" }], nb: { make: 0, type: "hiace", seats: 12 }, menu: false, crew: 1, ptoast: "",
      tk: "now", sel: 0, rp: { t: 0, on: false, sp: 4 }, f: { per: "7", bus: "all", drv: "all", run: "all", d1: 0, d2: 6 }, card: false, sa: { kid: "k2", trip: false }, adm: { placeA: true, placeB: false, entered: false }, madeDrv: 0
    };
    return s;
  }
  function tripOn() { return S.trip === "run"; }
  function rows() { return ORDER.concat(S.kids.k5 ? ["k5"] : []); }
  function can(who, a) { return !!S.caps[who][a]; }
  function toast(k, ok) { S.toast = k ? { k: k, ok: !!ok } : ""; }
  function counted() { return rows().filter(function (k) { return S.kids[k].st !== "wait"; }).length; }
  function away(k) { return !!S.excused[k]; }

  function lg(kind, o, to) { S.log.unshift({ at: S.sec, k: kind, o: o || {}, to: to || [] }); if (S.log.length > 60) S.log.pop(); }
  function note(kind, k, how, at) {
    if (!MINE[k]) return;
    var n = { k: kind, kid: k, at: at === undefined ? S.sec : at, how: how, held: S.phone === "off", pushed: S.phone !== "off" };
    S.notes.unshift(n);
    if (S.phone === "open") S.flash = true;
  }
  function raise(kind, k, o) {
    if (S.alerts.some(function (a) { return a.kind === kind && a.kid === k && !a.res; })) return;
    S.alerts.unshift({ id: ++S.aid, kind: kind, kid: k, at: S.sec, res: null });
    lg("alert", { tk: "al_" + kind, kid: k }, ["school", "ops"]);
  }

  /* One row changes on the bus (the server's side of it). */
  function effects(k, st, how, at, tick) {
    var prev = at;
    if (st === "on") {
      lg("boarded", { kid: k, how: how }, ["parent", "school", "ops"]);
      note("boarded", k, how, prev);
      if (!KIDS[k].stop) { raise("unexpected_rider", k); lg("wrong", { kid: k }, ["parent", "school", "ops"]); }
    } else if (st === "off") {
      if (tick >= 7) { lg("at_school", { kid: k }, ["parent", "school", "ops"]); note("school", k, how, prev); } else { raise("off_school", k); lg("off_early", { kid: k }, ["parent", "school", "ops"]); note("off_school", k, how, prev); }
    } else if (st === "skip") { lg("notride", { kid: k }, ["ops", "school"]); }
    else if (st === "void") { lg("takeback", { kid: k }, ["parent", "school", "ops"]); note("correction", k, how, prev); }
  }
  function rowChange(k, st, how) {
    var r = S.kids[k] || (S.kids[k] = { st: "wait" });
    S.changes++;
    if (st === "void") { r.st = "wait"; r.by = null; } else { r.st = st; r.by = how; }
    if (S.offline && st !== "skip") { S.q.push({ k: k, st: st, how: how, at: S.sec, tick: S.tick }); lg("queued", { kid: k }, ["driver"]); } else effects(k, st, how, S.sec, S.tick);
  }
  function flush() {
    if (!S.q.length) return;
    var n = S.q.length;
    S.q.forEach(function (e) { effects(e.k, e.st, e.how, e.at, e.tick); });
    S.q = []; lg("flushed", { x: n }, ["driver", "ops"]);
  }

  /* ---------------------------------------------------------------------------------------------------------------- the journey */
  function nextEv() { return S.tick < 7 ? J[S.tick + 1] : null; }
  function evLabel(e) { return e ? t("bajt" + (S.tick + 1)) : "—"; }
  function driveTo(i) {
    S.tick = i; S.sec += 90;
    var e = J[i];
    if (!e || S.broke) return;
    if (e.k === "school") { lg("near_school", {}, ["ops", "school"]); return; }
    var waiting = rows().filter(function (k) { return KIDS[k].stop === e.s && S.kids[k].st === "wait" && !away(k); });
    if (!waiting.length) return;
    waiting.forEach(function (k) { lg(e.k, { kid: k, s: e.s }, ["parent"]); note(e.k, k); });
  }

  var A = {
    role: function (v) { S.role = v; S.tab = tabsOf()[0]; S.toast = ""; S.card = false; S.menu = false; stopRp(); },
    who: function (v) { S.who = v; S.tab = tabsOf()[0]; stopRp(); },
    tab: function (v) { S.tab = v; S.toast = ""; S.menu = false; if (v !== "op_track" && v !== "sa_track" && v !== "mg_track") stopRp(); },
    clr: function () { S.flash = false; },
    drive: function () {
      if (!tripOn() || S.tick >= 7) return;
      driveTo(S.tick + 1);
    },
    dwell3: function () {
      var s = S.tick === 3 ? 1 : S.tick === 6 ? 2 : 0;
      if (!tripOn() || !s || !S.arrived[s] || S.dwell[s]) return;
      S.dwell[s] = true; S.sec += 180; lg("dwell", { s: s }, ["driver"]);
    },
    late: function () {
      if (!tripOn() || S.late >= 2 || S.broke) return;
      S.late++; S.sec += 600;
      rows().forEach(function (k) { if (MINE[k] && (S.kids[k].st === "wait") && !away(k)) note("late", k); });
      lg("late", { x: S.late }, ["parent"]);
    },
    /* the driver */
    signin: function () { S.sinned = true; S.drvMoved = false; lg("signin", {}, ["driver"]); },
    start: function () {
      if (S.trip !== "idle" || S.moved) return;
      S.trip = "run"; S.tick = 0; S.sec = 23400 + 90 * 0; S.refusal = null;
      ORDER.forEach(function (k) { if (S.excused[k] && S.kids[k].st === "wait") S.kids[k] = { st: "skip", by: "excuse" }; });
      lg("start", { x: ORDER.length }, ["ops", "school"]);
    },
    arrive: function () {
      var s = S.tick === 3 ? 1 : S.tick === 6 ? 2 : 0;
      if (!tripOn() || !s || S.arrived[s]) return;
      S.arrived[s] = true; lg("arrive", { s: s }, ["ops"]);
    },
    scan: function (k) {
      if (!tripOn()) return;
      if (S.readBy === "fixed") { toast("phone_scan_off"); return; }
      var r = S.kids[k];
      if (r.st === "wait") { if (S.mode === "out") { toast("ba_mode_out"); return; } rowChange(k, "on", "card"); }
      else if (r.st === "on") { if (S.mode === "in") { toast("ba_mode_in"); return; } rowChange(k, "off", "card"); }
      toast("");
    },
    reader: function (k) {
      if (!tripOn() || S.readBy !== "fixed") return;
      var r = S.kids[k];
      if (r.st === "wait") rowChange(k, "on", "card"); else if (r.st === "on") rowChange(k, "off", "card");
    },
    readertest: function () { if (S.readBy === "phone") toast("reader_scan_off"); else toast("ba_reader_ok", true); },
    mode: function (v) { S.mode = v; },
    addstop: function () { if (!can("drv", "stops")) { toast("cap_off"); return; } toast("ba_stop_added", true); },
    hand: function (k) { if (!can("drv", "hand_entry")) { toast("cap_off"); return; } S.hand = S.hand === k ? null : k; },
    handok: function (v) {
      var p = v.split(":");
      if (!can("drv", "hand_entry")) { toast("cap_off"); return; }
      S.hand = null; rowChange(p[0], "on", "hand"); lg("hand_reason", { kid: p[0], tk: "r_" + p[1] }, ["ops", "school"]);
    },
    notride: function (k) { if (!can("drv", "hand_entry")) { toast("cap_off"); return; } rowChange(k, "skip", "hand"); },
    takeback: function (k) { if (!can("drv", "hand_entry")) { toast("cap_off"); return; } rowChange(k, "void", "hand"); },
    stranger: function () {
      if (!tripOn() || S.kids.k5) return;
      S.kids.k5 = { st: "on", by: "card" }; S.stranger = { open: true }; S.changes++; effects("k5", "on", "card", S.sec, S.tick);
    },
    stranger_off: function () { if (!S.kids.k5) return; S.kids.k5 = { st: "off", by: "card", gone: true }; S.changes++; S.stranger = null; lg("wrong_off", { kid: "k5" }, ["ops", "school"]); },
    stranger_stay: function () { S.stranger = null; lg("wrong_stay", { kid: "k5" }, ["ops", "school"]); },
    breakdown: function () { if (tripOn() && !S.broke) S.ask = "breakdown"; },
    breakdown_no: function () { S.ask = null; },
    breakdown_ok: function () {
      S.ask = null; if (!tripOn() || S.broke) return;
      S.broke = true; raise("breakdown", null); lg("breakdown", {}, ["parent", "school", "ops"]);
      rows().forEach(function (k) { if (S.kids[k] && (S.kids[k].st === "wait" || S.kids[k].st === "on") && !away(k)) note("breakdown", k); });
    },
    offline: function () { if (!tripOn()) return; if (S.offline) { S.offline = false; flush(); } else S.offline = true; },
    sticker: function () { if (!tripOn()) return; S.sticker = S.changes; lg("sticker", {}, ["ops"]); },
    close: function () {
      if (!tripOn()) return;
      if (S.offline) { S.offline = false; flush(); }
      var bad = [];
      if (rows().some(function (k) { return S.kids[k].st === "on"; })) bad.push("left_on_bus");
      if (rows().some(function (k) { return S.kids[k].st === "wait"; })) bad.push("unaccounted");
      if (S.sticker !== S.changes) bad.push("no_rear_check");
      S.refusal = bad.length ? bad : null;
      if (bad.length) { bad.forEach(function (a) { raise(a, null); }); lg("close_no", {}, ["ops", "school"]); return; }
      S.trip = "closed"; lg("close_ok", { x: counted() }, ["ops", "school"]); S.sec += 60;
    },
    /* the parent */
    phone: function (v) { S.phone = v; S.wake = null; if (v !== "off") S.flash = false; },
    wake: function (v) {
      var m = Number(v), held = S.notes.filter(function (n) { return n.held; }), pick = null;
      held.forEach(function (n) { n.held = false; });
      if (held.length && (TTL[held[0].k] || 43200) >= m * 60) { pick = held[0]; pick.pushed = true; }
      S.wake = { m: m, k: pick ? pick.k : null, n: held.length }; S.phone = "closed";
    },
    kid: function (v) { S.pkid = v; },
    pinpick: function (v) { S.pinTry = Number(v); S.pinNote = 0; },
    consent: function () { S.consent = !S.consent; },
    pinsave: function () {
      if (!S.consent) { S.pinNote = 1; return; }
      S.pin = PINS[S.pinTry]; S.pinNote = 2; lg("pin", { kid: "k2" }, ["ops"]);
    },
    pindel: function () { S.pin = null; S.consent = false; S.pinNote = 3; },
    excuse: function () {
      var k = S.pkid; if (S.excused[k]) return;
      S.excused[k] = true; S.excusedMsg = 1;
      if (S.kids[k].st === "wait") { S.kids[k] = { st: "skip", by: "excuse" }; S.changes++; }
      lg("excuse", { kid: k }, ["ops", "school"]);
    },
    newcard: function () { S.cardVer++; lg("newcard", { kid: S.pkid }, ["ops"]); },
    /* the operations manager and the owner */
    resolve: function (v) {
      if (!can("ops", "alerts")) { toast("cap_off"); return; }
      S.resolving = S.resolving === v ? null : v;
    },
    resolve_ok: function (v) {
      var a = S.alerts.filter(function (x) { return String(x.id) === v.split(":")[0]; })[0];
      if (a) { a.res = v.split(":")[1]; lg("resolved", { tk: "al_" + a.kind }, ["school", "ops"]); }
      S.resolving = null;
    },
    sa_resolve: function (v) { S.resolving = S.resolving === v ? null : v; },
    ops_notride: function () { if (!can("ops", "hand_entry")) { toast("cap_off"); return; } if (tripOn() && S.kids.k3.st === "wait") rowChange("k3", "skip", "hand"); },
    ops_takeback: function () { if (!can("ops", "hand_entry")) { toast("cap_off"); return; } var last = rows().filter(function (k) { return S.kids[k].st !== "wait"; }).pop(); if (last && tripOn()) rowChange(last, "void", "hand"); },
    ops_breakdown: function () { A.breakdown(); },
    readby: function (v) { if (!can("ops", "fleet")) { toast("cap_off"); return; } S.readBy = v; toast(""); lg("readby", { tk: "ba_rb_" + v }, ["driver"]); },
    addreader: function (v) {
      if (!can("ops", "fleet")) { toast("cap_off"); return; }
      if (S.readBy !== "fixed") { toast("phone_mode"); return; }
      if (S.readers.length >= 3) { toast("ba_limit3"); return; }
      S.readers.push(v); S.ptoast = "key"; toast("");
    },
    barcode: function () { if (!can("ops", "fleet")) { toast("cap_off"); return; } S.barcode = !S.barcode; },
    menu: function () { S.menu = !S.menu; },
    gomove: function () { S.role = "owner"; S.tab = "ow_move"; S.mv = "bus"; S.mvNote = ""; S.mvAsk = false; S.menu = false; },
    card: function () { S.card = !S.card; },
    mkmake: function (v) { S.nb.make = Number(v); },
    mktype: function (v) { S.nb.type = v; S.nb.seats = TYPES[v][0]; },
    mkseats: function (v) { S.nb.seats = Number(v); },
    addbus: function () {
      if (!can("ops", "fleet")) { toast("cap_off"); return; }
      if (S.buses.length >= 5) return;
      S.buses.push({ k: "n" + S.buses.length, m: MAKES[S.nb.make], ty: S.nb.type, seats: S.nb.seats, plate: "XYZ " + (2000 + S.buses.length * 111) }); lg("addbus", {}, ["ops"]); toast("ba_bus_added", true);
    },
    mkdriver: function () { if (!can("ops", "team")) { toast("cap_off"); return; } S.madeDrv++; toast("ba_drv_made", true); lg("mkdrv", {}, ["ops"]); },
    ask: function (v) { if (!can("ops", "papers")) { toast("cap_off"); return; } var d = S.docs[v]; d.ask = !d.ask; lg(d.ask ? "ask" : "ask_no", { tk: "ba_d_" + v }, ["driver", "ops"]); },
    opsdoc: function (v) { if (!can("ops", "papers")) { toast("cap_off"); return; } var d = S.docs[v]; d.has = true; d.end = addYear(d.end || TODAY); d.ask = false; lg("opsdoc", { tk: "ba_d_" + v }, ["ops"]); },
    drvdoc: function (v) {
      var p = v.split(":"), d = S.docs[p[0]];
      if (!can("drv", "papers")) { toast("cap_off"); return; }
      var ended = d.has && dayDiff(d.end) < 0;
      if (d.has && !ended && !d.ask) { toast("doc_locked"); return; }
      if (ended && !d.ask && p[1] === "same") { toast("expiry_old"); return; }
      d.has = true; d.end = addYear(d.end && dayDiff(d.end) >= 0 ? d.end : TODAY); d.ask = false; toast("ba_doc_ok", true); lg("drvdoc", { tk: "ba_d_" + p[0] }, ["ops"]);
    },
    cap: function (v) {
      var p = v.split(":"); S.caps[p[0]][p[1]] = !S.caps[p[0]][p[1]]; lg("cap", { tk: "ba_ca_" + p[1], w: p[0], on: S.caps[p[0]][p[1]] ? 1 : 0 }, ["ops", "driver"]);
    },
    scope: function (v) { S.scope[v] = S.scope[v] === "all" ? "some" : "all"; },
    pwd: function () { toast("ba_pwd_ok", true); },
    osch: function (v) { S.osch = v; },
    mv: function (v) { S.mv = v; S.mvNote = ""; S.mvAsk = false; },
    mvdrv: function () { S.mvDrv = !S.mvDrv; },
    mvgo: function () {
      var bus = S.mv === "bus";
      if (tripOn()) { S.mvNote = "trip_open"; S.mvAsk = false; return; }
      if (!S.mvAsk) { S.mvAsk = true; S.mvNote = ""; return; }
      S.mvAsk = false;
      if (bus) { S.moved = !S.moved; S.mvNote = S.moved ? "bus_moved" : "bus_back"; lg(S.moved ? "mv_bus" : "mv_back", {}, ["ops", "owner"]); }
      else { S.drvMoved = true; S.sinned = false; S.mvNote = "drv_moved"; lg("mv_drv", {}, ["ops", "owner"]); }
    },
    fee: function () { }, place: function (v) { S.place = Number(v); S.placeSet = false; }, placesave: function () { S.placeSet = true; lg("place", {}, ["ops"]); },
    here: function () { S.place = 2; S.placeSet = true; lg("place", {}, ["ops"]); },
    /* tracking */
    tk: function (v) { S.tk = v; stopRp(); }, sel: function (v) { S.sel = Number(v); S.tk = "replay"; S.rp.t = 0; stopRp(); },
    f_per: function (v) { S.f.per = v; }, f_bus: function (v) { S.f.bus = v; }, f_drv: function (v) { S.f.drv = v; }, f_run: function (v) { S.f.run = v; },
    f_d1: function (v) { S.f.d1 = Number(v); if (S.f.d2 < S.f.d1) S.f.d2 = S.f.d1; }, f_d2: function (v) { S.f.d2 = Number(v); if (S.f.d1 > S.f.d2) S.f.d1 = S.f.d2; },
    rp_play: function (h) {
      if (S.rp.on) { stopRp(); return; }
      if (S.rp.t >= N - 1) S.rp.t = 0;
      S.rp.on = true;
      TM = setInterval(function () {
        if (!S || !S.rp.on) { stopRp(); return; }
        S.rp.t = Math.min(N - 1, S.rp.t + S.rp.sp * 0.25);
        if (S.rp.t >= N - 1) { stopRp(); Sim.refresh(h); return; }
        rpPaint();
      }, 250);
    },
    rp_sp: function (v) { S.rp.sp = Number(v); },
    rp_jump: function (v) { S.rp.t = Math.max(0, Math.min(N - 1, S.rp.t + Number(v))); },
    rp_start: function () { S.rp.t = 0; },
    /* the school */
    sa_kid: function (v) { S.sa.kid = v; },
    sa_trip: function () { S.sa.trip = !S.sa.trip; },
    adm_place: function (v) { S.adm["place" + v] = !S.adm["place" + v]; },
    adm_enter: function () { S.adm.entered = !S.adm.entered; }
  };

  function stopRp() { if (TM) { clearInterval(TM); TM = null; } if (S && S.rp) S.rp.on = false; }

  /* ---------------------------------------------------------------------------------------------------------------- the sample path (one point a second) */
  function path() {
    if (TRIP) return TRIP;
    var sp = [], i, v, d = [], tot = 0, pts = [];
    for (i = 0; i < N; i++) {
      v = i < 30 ? i * 2 : i < 80 ? 60 + (i % 7) : i < 90 ? 66 + (i - 80) * 3 : i < 110 ? 100 - (i % 3) : i < 120 ? 100 - (i - 109) * 3 : i < 148 ? 66 + (i % 5) : i === 148 ? 66 : i === 149 ? 62 : i === 150 ? 25 : i < 180 ? 28 + (i - 150) * 0.8 : i < 200 ? 52 - (i - 180) * 2 : i < 215 ? 0 : i < 235 ? Math.min(40, (i - 214) * 4) : Math.max(0, 40 - (i - 235) * 8);
      sp.push(Math.round(v));
    }
    for (i = 0; i < N; i++) { tot += sp[i]; d.push(tot); }
    for (i = 0; i < N; i++) pts.push(along(d[i] / tot));
    TRIP = { sp: sp, pts: pts, nosig: function (i) { return i >= 60 && i < 66; } };
    return TRIP;
  }
  function along(f) {
    var i, tot = 0, seg = [], d, want, x, y;
    for (i = 1; i < ROUTE.length; i++) { d = Math.sqrt(Math.pow(ROUTE[i][0] - ROUTE[i - 1][0], 2) + Math.pow(ROUTE[i][1] - ROUTE[i - 1][1], 2)); seg.push(d); tot += d; }
    want = Math.max(0, Math.min(1, f)) * tot;
    for (i = 0; i < seg.length; i++) {
      if (want <= seg[i] || i === seg.length - 1) { d = seg[i] ? Math.min(1, want / seg[i]) : 0; x = ROUTE[i][0] + (ROUTE[i + 1][0] - ROUTE[i][0]) * d; y = ROUTE[i][1] + (ROUTE[i + 1][1] - ROUTE[i][1]) * d; return { x: x, y: y, a: Math.atan2(ROUTE[i + 1][1] - ROUTE[i][1], ROUTE[i + 1][0] - ROUTE[i][0]) }; }
      want -= seg[i];
    }
    return { x: ROUTE[0][0], y: ROUTE[0][1], a: 0 };
  }
  /* The same rules as the platform (lib/bus-safety.ts) on the sample points. */
  function analyse() {
    var P = path(), sp = P.sp, ev = [], i, ep = null, cost = { over: 0, sudden: 0 }, c = 0, s = 0, over, sev, drop;
    function endEp(last) {
      if (!ep) return;
      over = ep.peak - S.limit; sev = over > 25 ? "severe" : over > 10 ? "moderate" : "minor";
      if (last > ep.i0 || over >= 25) { ev.push({ k: "over", i: ep.i0, i1: last, peak: ep.peak, sev: sev, cost: sev === "severe" ? 15 : sev === "moderate" ? 8 : 3 }); cost.over += ev[ev.length - 1].cost; c++; }
      ep = null;
    }
    for (i = 0; i < N; i++) {
      if (sp[i] > S.limit) { if (!ep) ep = { i0: i, peak: sp[i] }; else ep.peak = Math.max(ep.peak, sp[i]); if (i === N - 1) endEp(i); } else endEp(i - 1);
      if (i > 0) { drop = sp[i - 1] - sp[i]; if (Math.abs(drop) >= 35 && Math.abs(drop) / 3.6 / 1 >= 1.8) { ev.push({ k: "brake", i: i, from: sp[i - 1], to: sp[i], cost: 4 }); cost.sudden += 4; s++; } }
    }
    var score = Math.max(0, 100 - Math.min(50, cost.over) - Math.min(30, cost.sudden));
    return { ev: ev.sort(function (a, b) { return a.i - b.i; }), score: score, band: score >= 90 ? "excellent" : score >= 75 ? "good" : score >= 60 ? "watch" : "risk" };
  }
  function rpMap() {
    var P = path(), i = Math.floor(S.rp.t), j, s = "", pts = [], A2 = analyse(), p = P.pts[i], over = [];
    s += '<rect x="0" y="0" width="300" height="170" rx="12" fill="#E8EFE6"/><path d="M0 118 C80 100 120 150 210 120 S290 80 300 90" stroke="#D2DCD0" stroke-width="10" fill="none"/>';
    s += '<polyline points="' + ROUTE.map(function (r) { return r[0] + "," + r[1]; }).join(" ") + '" fill="none" stroke="#C8D5CB" stroke-width="3" stroke-dasharray="6 4" stroke-linecap="round"/>';
    for (j = 0; j <= i; j++) pts.push(P.pts[j].x.toFixed(1) + "," + P.pts[j].y.toFixed(1));
    s += '<polyline points="' + pts.join(" ") + '" fill="none" stroke="#0E6B50" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
    A2.ev.forEach(function (e) { if (e.i <= i) { var q = P.pts[e.i]; s += '<circle cx="' + q.x.toFixed(1) + '" cy="' + (q.y - 14).toFixed(1) + '" r="7" fill="' + (e.k === "over" ? "#C4452D" : "#F2A33A") + '" stroke="#fff" stroke-width="2"/>'; } });
    s += '<g transform="translate(' + (p.x - 13).toFixed(1) + "," + (p.y - 9).toFixed(1) + ')"><rect width="26" height="18" rx="5" fill="#F2A33A" stroke="#14231C" stroke-width="1.5"/><rect x="4" y="4" width="7" height="6" rx="1.5" fill="#fff"/><rect x="14" y="4" width="7" height="6" rx="1.5" fill="#fff"/></g>';
    return '<svg class="map" viewBox="0 0 300 170" width="100%" role="img" aria-label="' + esc(t("ba_map")) + '">' + s + "</svg>";
  }
  function rpOut() {
    var P = path(), i = Math.floor(S.rp.t), sp = P.sp[i], deg = Math.round(((P.pts[i].a * 180 / Math.PI) + 90 + 360) % 360), no = P.nosig(i);
    return '<div class="row"><b>' + clk(23400 + i) + '</b>' + Sim.chip(sp + " " + t("ba_kmh"), sp > S.limit ? "b" : "") + Sim.chip(deg + "°", "") + Sim.chip(no ? t("ba_nosig") : t("ba_sig"), no ? "a" : "") + "</div>";
  }
  function rpPaint() {
    var m = document.getElementById("ba-rpmap"), o = document.getElementById("ba-rpout"), sl = document.getElementById("ba-rpsl");
    if (m) m.innerHTML = rpMap(); if (o) o.innerHTML = rpOut(); if (sl) sl.value = String(Math.floor(S.rp.t));
  }

  /* ---------------------------------------------------------------------------------------------------------------- pieces */
  function mapOf(o) {
    var stops = STOPS.map(function (s, i) { return { x: s.x, y: s.y, school: s.school, done: i === 0 ? S.tick >= 3 : i === 1 ? S.tick >= 6 : S.trip === "closed" }; });
    return Sim.mapSvg({ stops: stops, bus: o.bus ? { x: BUS[S.tick][0], y: BUS[S.tick][1] } : null, pin: o.pin || null, label: t("ba_map") });
  }
  function toastView() {
    if (!S.toast) return "";
    return '<div class="chip ' + (S.toast.ok ? "" : "b") + '" style="white-space:normal;border-radius:12px;padding:8px 12px">' + (S.toast.ok ? "✓ " : "") + t(/^ba_/.test(S.toast.k) ? S.toast.k : "rf_" + S.toast.k) + "</div>";
  }
  function con(titleKey, body, right) {
    return '<div class="ba-con"><div class="ba-bar"><b>' + t(titleKey) + "</b><span>" + (right || t("ba_web")) + '</span></div><div class="ba-body">' + body + "</div></div>";
  }
  function tabsOf() {
    var r = S.role;
    if (r === "school") return S.who === "sa" ? ["sa_trips", "sa_alerts", "sa_child", "sa_accts", "sa_track"] : S.who === "mg" ? ["mg_report", "mg_track"] : ["ad_places", "ad_comp", "ad_accts"];
    if (r === "owner") return ["ow_company", "ow_people", "ow_move", "ow_fee"];
    if (r === "ops") return ["op_today", "op_fleet", "op_papers", "op_track"];
    if (r === "driver") return ["dr_trip", "dr_route", "dr_papers"];
    return ["pa_today", "pa_child", "pa_kinds"];
  }
  function state(k) {
    var st = S.kids[k] ? S.kids[k].st : "wait";
    if (S.trip === "idle") return st === "skip" ? "skip" : "idle";
    return st;
  }
  function kidChip(k) {
    var s = state(k), map = { idle: ["ba_cs_idle", "a"], wait: ["ba_cs_wait", "a"], on: ["ba_cs_on", ""], off: ["ba_cs_off", ""], skip: ["ba_cs_skip", "b"] };
    if (S.trip === "closed" && s === "wait") return Sim.chip(t("ba_cs_wait"), "b");
    return Sim.chip(t(map[s][0]), map[s][1]);
  }
  function docState(d) {
    if (!d.has) return ["missing", "b"];
    var n = dayDiff(d.end);
    return n < 0 ? ["ended", "b"] : n <= 30 ? ["soon", "a"] : ["valid", ""];
  }
  function docRow(k, who) {
    var d = S.docs[k], st = docState(d), h = '<div class="ba-box"><div class="row"><b>' + t("ba_d_" + k) + "</b>" + Sim.chip(t("ba_ds_" + st[0]), st[1]) + "</div>";
    h += '<span class="ba-s">' + (d.has ? t("ba_ends") + " " + d.end : t("ba_nofile")) + (d.ask ? " · " + t("ba_asked") : "") + "</span>";
    if (who === "drv") {
      if (!d.has || d.ask) h += btn("drvdoc", k + ":later", t("ba_scan_cam"), "sm");
      else if (st[0] === "ended") h += '<div class="opts">' + opt("drvdoc", k + ":later", t("ba_scan_later")) + opt("drvdoc", k + ":same", t("ba_scan_same")) + "</div>";
      else h += btn("drvdoc", k + ":later", t("ba_replace"), "sm");
    } else {
      h += '<div class="opts">' + opt("ask", k, d.ask ? t("ba_ask_off") : t("ba_ask_on")) + opt("opsdoc", k, t("ba_ops_replace")) + "</div>";
    }
    return h + "</div>";
  }

  /* ---------------------------------------------------------------------------------------------------------------- the parent */
  function ntText(n) {
    var s = rep(t("ba_nt_" + n.k), { n: nm(n.kid) });
    if (n.k === "boarded") s += " " + t(n.how === "hand" ? "ba_how_hand" : "ba_how_card");
    return s;
  }
  function lock() {
    var h = '<div class="ba-lock"><div class="tm">' + clk(S.sec).slice(0, 5) + '</div><div class="dt">' + t("ba_lock_d") + "</div>", list = S.notes.filter(function (n) { return n.pushed; }).slice(0, 4);
    if (S.wake) h += '<div class="ba-push"><b>' + t("ba_wake_h") + "</b>" + (S.wake.k ? rep(t("ba_wake_k"), { m: S.wake.m, n: t("ba_pu_" + S.wake.k) }) : rep(t("ba_wake_none"), { m: S.wake.m })) + "</div>";
    list.forEach(function (n) { h += '<div class="ba-push"><b>' + t("ba_app") + " · " + clk(n.at).slice(0, 5) + "</b>" + t("ba_pu_" + n.k) + (n.k === "door" || n.k === "here" || n.k === "breakdown" || n.k === "off_school" ? " ●" : "") + "</div>"; });
    if (!list.length && !S.wake) h += hint('<span style="color:#B9D3C8">' + t("ba_lock_none") + "</span>");
    return h + '<p class="hint" style="color:#B9D3C8;margin-top:auto">' + t("ba_lock_n") + "</p></div>";
  }
  function liveBlock(k) {
    var r = S.kids[k], h = "";
    if (S.trip !== "run" || !r || (r.st !== "wait" && r.st !== "on") || S.moved) return "";
    h += mapOf({ bus: true, pin: k === "k2" ? S.pin : null });
    if (S.broke) h += Sim.chip(t("ba_live_broke"), "b");
    else if (r.st === "on") h += Sim.chip(t("ba_live_on"), "");
    else if (S.tick === 5) h += Sim.chip(t("ba_live_door"), "a");
    else if (S.tick === 6) h += Sim.chip(t("ba_live_here"), "a");
    else if (S.tick === 4) h += Sim.chip(t("ba_live_near"), "a");
    else h += Sim.chip(rep(t("ba_live_eta"), { m: [14, 13, 12, 10, 4, 1, 0, 0][S.tick] + (S.late ? 10 : 0) }), S.late ? "b" : "");
    if (S.late && !S.broke) h += hint(t("ba_live_late"));
    return h;
  }
  function kidPick() {
    return '<div class="opts">' + ["k2", "k4"].map(function (k) { return opt("kid", k, nm(k), S.pkid === k); }).join("") + "</div>";
  }
  function parentApp() {
    var k = S.pkid, h = sb() + '<div class="pad">';
    if (S.flash && S.notes[0]) h += '<div class="notice" data-a="clr" style="cursor:pointer"><b>' + t("ba_pu_" + S.notes[0].k) + "</b><small>" + t("ba_tap") + "</small></div>";
    if (S.tab === "pa_today") {
      h += kidPick() + '<div class="kid"><b>' + nm(k) + "</b><span>" + t("ba_bus3") + "</span></div><div class=\"row\">" + kidChip(k) + (S.moved ? Sim.chip(t("ba_nobus"), "b") : "") + "</div>" + liveBlock(k);
      if (S.moved) h += hint(t("ba_moved_parent"));
      h += "<h4>" + t("ba_notes") + "</h4>";
      var list = S.notes.filter(function (n) { return n.kid === k; });
      if (!list.length) h += hint(t("ba_notes_none"));
      list.slice(0, 7).forEach(function (n) { h += '<div class="chk' + (n.k === "breakdown" || n.k === "off_school" ? " no" : "") + '"><div><b>' + ntText(n) + "</b><small>" + clk(n.at).slice(0, 5) + (n.k === "door" || n.k === "here" || n.k === "breakdown" ? " · " + t("ba_imp") : "") + "</small></div></div>"; });
    } else if (S.tab === "pa_child") {
      h += kidPick() + '<div class="kid"><b>' + nm(k) + "</b><span>" + t("ba_card_h") + "</span></div>" + Sim.qr("KB1-" + k + "-" + S.cardVer) + '<div class="row"><span class="hint">' + t("ba_card_n") + "</span>" + btn("newcard", null, t("ba_card_new"), "sm") + "</div>";
      h += "<h4>" + t("ba_pin_h") + "</h4>" + mapOf({ pin: S.pin || PINS[S.pinTry] }) + '<div class="opts">' + PINS.map(function (p, i) { return opt("pinpick", i, "ABC".charAt(i), S.pinTry === i); }).join("") + "</div>";
      h += '<label class="chk" style="align-items:flex-start;gap:8px"><input type="checkbox" data-a="consent"' + (S.consent ? " checked" : "") + ' style="margin-top:3px"><span style="font-size:12.5px">' + t("ba_consent") + "</span></label>" + btn("pinsave", null, t("ba_pin_save"), "pri") + (S.pin ? btn("pindel", null, t("ba_pin_del"), "") : "");
      if (S.pinNote) h += '<div class="chip' + (S.pinNote === 1 ? " b" : "") + '" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t("ba_pinn" + S.pinNote) + "</div>";
      h += "<h4>" + t("ba_ex_h") + "</h4>" + btn("excuse", null, S.excused[k] ? "✓ " + t("ba_ex_done") : t("ba_ex"), "", !!S.excused[k]) + hint(t("ba_ex_n"));
    } else {
      h += "<h4>" + t("ba_kinds_h") + "</h4>" + hint(t("ba_kinds_n"));
      KINDS.forEach(function (c) { h += '<div class="chk"><div><b>' + t("ba_kn_" + c) + "</b><small>" + t("ba_kw_" + c) + " · " + t("ba_ttl_" + (TTL[c] === 1800 ? "30" : TTL[c] ? "5" : "12")) + "</small></div></div>"; });
    }
    return h + "</div>";
  }
  function parentScreen() {
    var body = S.phone === "off" ? '<div class="ba-off">' + t("ba_off") + "</div>" : S.phone === "closed" ? lock() : parentApp();
    var c = '<div class="opts" style="justify-content:center">' + opt("phone", "open", t("ba_ph_open"), S.phone === "open") + opt("phone", "closed", t("ba_ph_closed"), S.phone === "closed") + opt("phone", "off", t("ba_ph_off"), S.phone === "off") + "</div>";
    if (S.phone === "off") c += '<div class="opts" style="justify-content:center">' + [3, 20, 120].map(function (m) { return opt("wake", m, rep(t("ba_ph_wake"), { m: m < 60 ? m + " " + t("ba_min") : "2 " + t("ba_hour") })); }).join("") + "</div>";
    return Sim.phone(t("ba_ph_parent"), body) + c + hint(t("ba_ph_n"));
  }

  /* ---------------------------------------------------------------------------------------------------------------- the driver */
  function rowActions(k) {
    var r = S.kids[k], h = '<span class="opts" style="gap:4px">';
    if (r.st === "wait") {
      h += btn("scan", k, t("bd_scan"), "sm", S.readBy === "fixed" && false) + btn("hand", k, t("ba_hand"), "sm") + btn("notride", k, t("ba_notride"), "sm");
    } else if (r.st === "on") h += btn("scan", k, t("ba_leave"), "sm") + btn("takeback", k, t("ba_takeback"), "sm");
    else h += btn("takeback", k, t("ba_takeback"), "sm");
    return h + "</span>";
  }
  function driverScreen() {
    var h = sb() + '<div class="pad">', tab = S.tab;
    if (!S.sinned) {
      h += '<h4>' + t("ba_login_h") + '</h4><div class="fld" dir="ltr" style="text-align:start">10• • • • • • • •</div><div class="fld" dir="ltr" style="text-align:start">• • • • • • • •</div>' + btn("signin", null, t("ba_signin"), "pri") + hint(t("ba_login_n"));
      if (S.drvMoved) h += '<div class="chip a" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t("ba_login_moved") + "</div>";
      return Sim.phone(t("ba_ph_driver"), h + "</div>");
    }
    if (tab === "dr_papers") {
      h += "<h4>" + t("ba_dp_h") + "</h4>" + hint(t("ba_dp_n")) + ["pi", "vr", "dl", "ip"].map(function (k) { return docRow(k, "drv"); }).join("") + toastView();
      return Sim.phone(t("ba_ph_driver"), h + "</div>");
    }
    if (tab === "dr_route") {
      h += "<h4>" + t("ba_route_h") + "</h4>" + mapOf({ bus: tripOn() });
      [1, 2].forEach(function (s) {
        var ks = rows().filter(function (k) { return KIDS[k].stop === s && !away(k); });
        h += '<div class="chk"><div><b>' + t("bd_stop") + " " + s + "</b><small>" + ks.map(nm).join("، ") + "</small></div></div>";
      });
      h += '<div class="chk"><div><b>' + t("bd_school") + "</b><small>—</small></div></div>" + btn("x", null, t("ba_openmaps"), "", true) + hint(t("ba_route_n")) + btn("addstop", null, t("ba_add_stop"), "sm") + toastView();
      return Sim.phone(t("ba_ph_driver"), h + "</div>");
    }
    if (S.moved || S.trip === "idle") {
      h += "<h4>" + t("bd_routes") + "</h4>";
      if (S.moved) h += '<div class="chip b" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t("ba_moved_drv") + "</div>";
      else h += btn("start", null, '<div class="row"><span>' + t("bs_bus3") + " · " + t("ba_morning") + "</span>" + Sim.chip(t("bd_start"), "a") + "</div>") + hint(t("ba_read_" + S.readBy)) + (S.excused.k2 || S.excused.k4 ? hint(t("ba_plan_away")) : "");
      return Sim.phone(t("ba_ph_driver"), h + "</div>");
    }
    h += '<h4>' + t("bs_bus3") + '</h4><div class="row"><span class="hint">' + clk(S.sec) + "</span>" + Sim.chip(counted() + "/" + rows().length + " " + t("bd_count"), counted() === rows().length ? "" : "a") + (S.offline ? Sim.chip(t("ba_offline"), "b") : "") + "</div>";
    if (S.trip === "closed") return Sim.phone(t("ba_ph_driver"), h + '<div class="chip" style="white-space:normal;border-radius:12px;padding:10px 12px">✓ ' + t("bd_closed") + "</div></div>");
    if (S.readBy === "phone") h += '<div class="opts">' + [["auto", "ba_m_auto"], ["in", "ba_m_in"], ["out", "ba_m_out"]].map(function (m) { return opt("mode", m[0], t(m[1]), S.mode === m[0]); }).join("") + "</div>";
    else h += hint(t("ba_fixed_drv"));
    if (S.ask === "breakdown") h += '<div class="ba-box warn"><b>' + t("ba_bk_ask") + '</b><div class="opts">' + opt("breakdown_ok", null, t("ba_yes")) + opt("breakdown_no", null, t("ba_no")) + "</div></div>";
    if (S.stranger) h += '<div class="ba-box bad"><b>' + t("ba_wrong_h") + '</b><span class="ba-s">' + nm("k5") + " · " + t("ba_wrong_n") + '</span><div class="opts">' + opt("stranger_off", null, t("ba_wrong_off")) + opt("stranger_stay", null, t("ba_wrong_stay")) + "</div></div>";
    if (S.refusal) h += '<div class="chk no" style="flex-direction:column;align-items:flex-start"><b>' + t("bd_refused") + "</b>" + S.refusal.map(function (a) { return "<small>• " + t("al_" + a) + "</small>"; }).join("") + "</div>";
    if (S.q.length) h += hint(rep(t("ba_queue"), { n: S.q.length }));
    var all = rows().every(function (k) { return S.kids[k].st !== "wait"; });
    if (all) h += '<div class="notice" style="margin:0">✓ ' + t("bd_counted") + "</div>";
    var s = S.tick === 3 ? 1 : S.tick === 6 ? 2 : 0;
    h += '<div class="row"><span><b>' + (s ? t("bd_stop") + " " + s : S.tick === 7 ? t("bd_school") : "—") + "</b></span>" + btn("arrive", null, s && S.arrived[s] ? "✓ " + t("bd_arrived") : t("bd_arrive"), "sm" + (s && S.arrived[s] ? " on" : ""), !s) + "</div>";
    if (s && S.dwell[s]) { var miss = rows().filter(function (k) { return KIDS[k].stop === s && S.kids[k].st === "wait"; }); if (miss.length) h += '<div class="chip a" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t("bd_remind") + ": " + miss.map(nm).join("، ") + "</div>"; }
    rows().forEach(function (k) {
      var r = S.kids[k], lab = r.st === "skip" ? t("bd_notride") : r.st === "on" ? t("bd_on") : r.st === "off" ? t("bd_off") : t("bd_wait");
      if (k === "k5" && r.gone) return;
      h += '<div class="chk" style="justify-content:space-between;flex-wrap:wrap"><div><b>' + nm(k) + "</b><small>" + (KIDS[k].stop ? t("bd_stop") + " " + KIDS[k].stop : t("ba_notonroute")) + " · " + lab + (r.by === "hand" ? " · " + t("bd_hand_chip") : "") + "</small></div>" + (S.trip === "run" && r.by !== "excuse" ? rowActions(k) : "") + "</div>";
      if (S.hand === k) { h += '<div class="opts" style="width:100%">'; ["card_forgotten", "card_damaged", "device_down", "other"].forEach(function (rs) { h += btn("handok", k + ":" + rs, t("r_" + rs), "sm"); }); h += "</div>"; }
    });
    h += '<div class="opts">' + btn("stranger", null, t("ba_try_wrong"), "sm", !!S.kids.k5) + btn("breakdown", null, t("ba_breakdown"), "sm", S.broke) + btn("offline", null, S.offline ? t("ba_online") : t("ba_go_off"), "sm") + btn("readertest", null, t("ba_try_reader"), "sm") + "</div>";
    h += btn("sticker", null, S.sticker === S.changes ? "✓ " + t("bd_sticker_ok") : t("bd_sticker"), S.sticker === S.changes ? "on" : "") + btn("close", null, t("bd_close"), "pri") + toastView();
    return Sim.phone(t("ba_ph_driver"), h + "</div>");
  }
  function readerPanel() {
    if (S.readBy !== "fixed" || S.role !== "driver" || S.tab !== "dr_trip" || !tripOn()) return "";
    var h = '<div class="ba-box" style="width:100%"><b>' + t("ba_rd_h") + "</b>";
    if (!S.readers.length) return h + hint(t("ba_rd_none")) + "</div>";
    h += hint(t("ba_rd_n")) + '<div class="opts">' + rows().filter(function (k) { return S.kids[k].st !== "skip" && !(S.kids[k].gone); }).map(function (k) { return opt("reader", k, nm(k)); }).join("") + "</div></div>";
    return h;
  }

  /* ---------------------------------------------------------------------------------------------------------------- tracking */
  function trackView(ro) {
    var h = '<div class="opts">' + [["now", "ba_tk_now"], ["hist", "ba_tk_hist"], ["replay", "ba_tk_replay"]].map(function (x) { return opt("tk", x[0], t(x[1]), S.tk === x[0]); }).join("") + "</div>";
    if (ro) h += Sim.chip(t("ba_readonly"), "a");
    var P = path(), A2 = analyse();
    if (S.tk === "now") {
      if (!tripOn() || S.moved) return h + hint(t("ba_tk_no_trip"));
      return h + mapOf({ bus: true }) + lbl(t("bs_bus3") + " · " + t("ba_morning"), Sim.chip((S.tick ? 40 + S.tick * 3 : 0) + " " + t("ba_kmh"), "")) + hint(t("ba_tk_now_n"));
    }
    if (S.tk === "hist") {
      h += '<div class="ba-two">';
      h += box("<label>" + t("ba_f_per") + '</label><div class="opts">' + [["0", "ba_p0"], ["1", "ba_p1"], ["7", "ba_p7"], ["30", "ba_p30"], ["92", "ba_p92"], ["date", "ba_pd"], ["range", "ba_pr"]].map(function (x) { return opt("f_per", x[0], t(x[1]), S.f.per === x[0]); }).join("") + "</div>" + (S.f.per === "date" || S.f.per === "range" ? dayPick() : ""));
      h += box("<label>" + t("ba_f_bus") + '</label><div class="opts">' + opt("f_bus", "all", t("ba_all"), S.f.bus === "all") + opt("f_bus", "3", t("ba_bus") + " 3", S.f.bus === "3") + opt("f_bus", "5", t("ba_bus") + " 5", S.f.bus === "5") + "</div><label>" + t("ba_f_drv") + '</label><div class="opts">' + opt("f_drv", "all", t("ba_all"), S.f.drv === "all") + opt("f_drv", "saad", t("ba_saad"), S.f.drv === "saad") + opt("f_drv", "fahd", t("ba_fahd"), S.f.drv === "fahd") + "</div><label>" + t("ba_f_run") + '</label><div class="opts">' + opt("f_run", "all", t("ba_all"), S.f.run === "all") + opt("f_run", "am", t("ba_morning"), S.f.run === "am") + opt("f_run", "pm", t("ba_afternoon"), S.f.run === "pm") + "</div>");
      h += "</div>";
      var list = HIST.filter(histOk);
      if (!list.length) h += hint(t("ba_hist_none"));
      list.forEach(function (x) {
        var i = HIST.indexOf(x), b = x.score >= 90 ? "" : x.score >= 75 ? "" : "a";
        h += '<button class="btn" data-a="sel" data-v="' + i + '" style="width:100%"><div class="row"><span><b>' + fmtDay(x.off) + "</b> · " + t("ba_bus") + " " + x.bus + " · " + t("ba_" + x.drv) + " · " + t(x.run === "am" ? "ba_morning" : "ba_afternoon") + "</span><span>" + Sim.chip(x.score + " · " + t("bd_" + (x.score >= 90 ? "excellent" : x.score >= 75 ? "good" : "watch")), b) + (x.old ? Sim.chip(t("ba_thin"), "a") : Sim.chip(t("ba_fine"), "")) + "</span></div></button>";
      });
      return h + hint(t("ba_kept"));
    }
    var x = HIST[S.sel] || HIST[0];
    h += lbl("<b>" + fmtDay(x.off) + "</b> · " + t("ba_bus") + " " + x.bus + " · " + t("ba_" + x.drv), Sim.chip(A2.score + " · " + t("bd_" + A2.band), A2.band === "excellent" || A2.band === "good" ? "" : "a"));
    if (x.old) h += hint(t("ba_thin_n"));
    h += '<div id="ba-rpmap">' + rpMap() + '</div><div id="ba-rpout">' + rpOut() + '</div><div class="ba-sl"><input id="ba-rpsl" type="range" min="0" max="' + (N - 1) + '" value="' + Math.floor(S.rp.t) + '" data-sl="rp" aria-label="' + esc(t("ba_rp_sl")) + '"></div>';
    h += '<div class="opts">' + btn("rp_play", null, S.rp.on ? "❚❚ " + t("ba_pause") : "▶ " + t("ba_play"), "sm") + btn("rp_start", null, "⏮ " + t("ba_from_start"), "sm") + btn("rp_jump", "-10", "−10 " + t("ba_s"), "sm") + btn("rp_jump", "10", "+10 " + t("ba_s"), "sm") + "</div>";
    h += '<div class="opts">' + [1, 2, 4, 8, 16, 32, 60].map(function (v) { return opt("rp_sp", v, v + "×", S.rp.sp === v); }).join("") + "</div>";
    h += "<h4>" + t("ba_finds") + "</h4>";
    if (!A2.ev.length) h += hint(t("ba_none"));
    A2.ev.forEach(function (e) { h += '<div class="chk no"><span class="dot">!</span><div><b>' + (e.k === "over" ? rep(t("ev_over"), { p: e.peak, s: (e.i1 - e.i + 1) + " " + t("tk_sec") }) + " · " + t("sv_" + e.sev) : rep(t("ev_brake"), { a: e.from, b: e.to, s: "1 " + t("tk_sec") })) + "</b><small>" + clk(23400 + e.i) + " · " + rep(t("tk_cost"), { n: e.cost }) + "</small></div></div>"; });
    h += hint(t("ba_rules")) + '<ul class="how"><li>' + t("tk_r1") + "</li><li>" + t("tk_r2") + "</li><li>" + t("tk_r3") + "</li></ul>" + hint(t("ba_score_priv"));
    return h;
  }
  function dayPick() {
    var h = "", i;
    function sel(a, cur) { var s = '<select class="fld" data-chg="' + a + '" aria-label="' + esc(t(a === "f_d1" ? "ba_from" : "ba_to")) + '">'; for (i = 0; i <= 12; i++) s += '<option value="' + i + '"' + (cur === i ? " selected" : "") + ">" + fmtDay(i) + "</option>"; return s + "</select>"; }
    h += "<label>" + t(S.f.per === "date" ? "ba_pd" : "ba_from") + "</label>" + sel("f_d1", S.f.d1);
    if (S.f.per === "range") h += "<label>" + t("ba_to") + "</label>" + sel("f_d2", S.f.d2);
    return h;
  }
  function histOk(x) {
    var p = S.f.per;
    if (p === "0" && x.off !== 0) return false;
    if (p === "1" && x.off !== 1) return false;
    if ((p === "7" || p === "30" || p === "92") && x.off > Number(p)) return false;
    if (p === "date" && x.off !== S.f.d1) return false;
    if (p === "range" && (x.off < S.f.d1 || x.off > S.f.d2)) return false;
    if (S.f.bus !== "all" && String(x.bus) !== S.f.bus) return false;
    if (S.f.drv !== "all" && x.drv !== S.f.drv) return false;
    if (S.f.run !== "all" && x.run !== S.f.run) return false;
    return true;
  }

  /* ---------------------------------------------------------------------------------------------------------------- the operations manager */
  function alertList(who) {
    var h = "", open = S.alerts;
    if (!open.length) return hint(t("bs_no_alerts"));
    open.forEach(function (a) {
      h += '<div class="ba-box' + (a.res ? "" : " bad") + '"><div class="row"><b>' + t("al_" + a.kind) + (a.kid ? " · " + nm(a.kid) : "") + "</b><span class=\"ba-s\">" + clk(a.at).slice(0, 5) + "</span></div>";
      if (a.res) h += '<span class="ba-s">✓ ' + t("ba_res_" + a.res) + "</span>";
      else {
        h += btn(who === "ops" ? "resolve" : "sa_resolve", a.id, t("ba_resolve"), "sm");
        if (String(S.resolving) === String(a.id)) h += '<div class="opts">' + ["called", "checked", "false"].map(function (n) { return opt("resolve_ok", a.id + ":" + n, t("ba_res_" + n)); }).join("") + "</div>";
      }
      h += "</div>";
    });
    return h;
  }
  function busMenu() {
    var items = [["edit", "ba_mn_edit"], ["crew", "ba_mn_crew"], ["routes", "ba_mn_routes"], ["papers", "ba_mn_papers"], ["readers", "ba_mn_readers"], ["cards", "ba_mn_cards"], ["move", "ba_mn_move"]];
    return '<div class="ba-menu">' + items.map(function (i) {
      var inner = "<b>" + t(i[1]) + "</b><small>" + t(i[1] + "_s") + "</small>", a = i[0] === "papers" ? 'data-a="tab" data-v="op_papers"' : i[0] === "cards" ? 'data-a="card"' : i[0] === "move" ? 'data-a="gomove"' : "";
      return a ? "<button type=\"button\" " + a + ">" + inner + "</button>" : '<div style="padding:8px 12px;border-bottom:1px solid var(--line);display:flex;flex-direction:column">' + inner + "</div>";
    }).join("") + "</div>";
  }
  function opsView() {
    var tab = S.tab, h = "";
    if (tab === "op_today") {
      if (S.moved) h += box("<b>" + t("ba_moved_ops") + "</b>", "warn");
      else {
        h += lbl("<b>" + t("bs_bus3") + "</b> <span class=\"ba-s\">" + t("ba_morning") + "</span>", Sim.chip(S.trip === "closed" ? t("bs_trip_closed") : S.trip === "run" ? t("bs_trip_run") + " · " + counted() + "/" + rows().length : t("bs_ready"), S.trip === "run" ? "a" : ""));
        if (tripOn()) h += mapOf({ bus: true });
        h += '<div class="opts">' + btn("ops_notride", null, t("ba_ops_nr") + " " + nm("k3"), "sm", !tripOn()) + btn("ops_takeback", null, t("ba_takeback"), "sm", !tripOn()) + btn("ops_breakdown", null, t("ba_breakdown"), "sm", !tripOn() || S.broke) + "</div>" + toastView();
      }
      h += "<h4>" + t("bs_alerts") + "</h4>" + alertList("ops");
      h += "<h4>" + t("bs_notride") + "</h4>";
      var nr = rows().filter(function (k) { return S.kids[k] && S.kids[k].st === "skip" || S.excused[k]; });
      h += nr.length ? nr.map(function (k) { return '<div class="chk"><span>' + nm(k) + "</span>" + Sim.chip(t(S.excused[k] ? "ba_by_excuse" : "ba_by_hand"), "a") + "</div>"; }).join("") : hint("—");
      h += "<h4>" + t("ba_plan_h") + "</h4>" + box(planView()) + '<button class="btn" disabled>' + t("bs_p2") + "</button>" + hint(t("bs_p2_n"));
    } else if (tab === "op_fleet") {
      h += "<h4>" + t("ba_fleet_h") + "</h4>";
      S.buses.forEach(function (b, i) {
        h += '<div class="ba-box"><div class="row"><b>' + (t("ba_bus") + " " + (i === 0 ? 3 : i + 5)) + " · " + b.m + " " + t("ba_ty_" + b.ty) + " · " + b.seats + " " + t("ba_seats") + '</b><span>' + (i === 0 ? '<button class="btn sm" data-a="menu" aria-label="' + esc(t("ba_menu")) + '">⋮</button>' : "") + "</span></div><span class=\"ba-s\">" + b.plate + (i === 0 && S.moved ? " · " + t("ba_moved_to") : "") + "</span>" + (i === 0 && S.menu ? busMenu() : "") + "</div>";
      });
      h += box("<b>" + t("ba_add_h") + '</b><label>' + t("ba_make") + '</label><div class="opts">' + MAKES.map(function (m, i) { return opt("mkmake", i, m, S.nb.make === i); }).join("") + "</div><label>" + t("ba_type") + '</label><div class="opts">' + Object.keys(TYPES).map(function (ty) { return opt("mktype", ty, t("ba_ty_" + ty), S.nb.type === ty); }).join("") + "</div><label>" + t("ba_seats") + '</label><div class="opts">' + TYPES[S.nb.type].map(function (n) { return opt("mkseats", n, n, S.nb.seats === n); }).join("") + "</div>" + hint(t("ba_add_n")) + btn("addbus", null, t("ba_add"), "pri", S.buses.length >= 5));
      h += box("<b>" + t("ba_read_h") + '</b><div class="opts">' + opt("readby", "phone", t("ba_rb_phone"), S.readBy === "phone") + opt("readby", "fixed", t("ba_rb_fixed"), S.readBy === "fixed") + "</div>" + hint(t("ba_read_n")) + (S.readBy === "fixed" ? '<label>' + t("ba_rdr_h") + '</label><div class="opts">' + ["entry", "exit", "toggle"].map(function (m) { return opt("addreader", m, "+ " + t("ba_rdm_" + m)); }).join("") + "</div>" + S.readers.map(function (m, i) { return '<div class="chk"><span>' + t("ba_rdr") + " " + (i + 1) + " · " + t("ba_rdm_" + m) + "</span></div>"; }).join("") + (S.ptoast ? hint(t("ba_key_once")) : "") : "") + toastView());
      h += box("<b>" + t("ba_lim_h") + '</b><div class="ba-sl"><input type="range" min="30" max="120" step="5" value="' + S.limit + '" data-sl="limit" aria-label="' + esc(t("ba_lim_h")) + '"><span class="val" id="ba-lim">' + S.limit + " " + t("ba_kmh") + "</span></div>" + hint(t("tk_limit_note")));
      h += box("<b>" + t("ba_cards_h") + '</b><div class="opts">' + opt("card", null, t("ba_card_print"), S.card) + opt("barcode", null, (S.barcode ? "✓ " : "") + t("ba_barcode"), S.barcode) + "</div>" + (S.card ? '<div class="ba-two"><div class="sheet">' + Sim.qr("KB1-k2-" + S.cardVer) + "<div>" + nm("k2") + '</div></div><div class="sheet">' + Sim.qr("BUS3-REAR") + "<div>" + t("ba_sticker_h") + "</div></div></div>" + hint(t("ba_sticker_n")) : "") + hint(S.barcode ? t("ba_barcode_on") : t("ba_barcode_off")));
      h += box("<b>" + t("ba_crew_h") + '</b><div class="chk"><span>' + t("ba_saad") + " · " + t("ba_role_driver") + "</span></div>" + (S.madeDrv ? '<div class="chk"><span>' + t("ba_khaled") + " · " + t("ba_role_driver") + "</span></div>" : "") + '<div class="chk"><span>' + t("ba_mona") + " · " + t("ba_role_escort") + "</span></div>" + btn("mkdriver", null, t("ba_mk_drv"), "sm") + hint(t("ba_mk_n")) + toastView());
    } else if (tab === "op_papers") {
      h += "<h4>" + t("ba_pap_h") + "</h4>" + hint(t("ba_pap_n")) + '<div class="ba-two">' + ["vr", "pi", "dl", "ip"].map(function (k) { return docRow(k, "ops"); }).join("") + "</div>" + toastView();
    } else h += trackView(false);
    return con("ba_c_ops", h, t("ba_who_ops"));
  }
  function planView() {
    var h = "", a = rows().filter(function (k) { return KIDS[k].stop === 1 && k !== "k5"; }), b = rows().filter(function (k) { return KIDS[k].stop === 2 && k !== "k5" && !away(k); });
    h += '<div class="chk"><span><b>' + t("bd_stop") + " 1</b> · " + a.map(nm).join("، ") + "</span></div><div class=\"chk\"><span><b>" + t("bd_stop") + " 2</b> · " + b.map(nm).join("، ") + "</span>" + Sim.chip(t("ba_merged"), "") + "</div>";
    h += '<div class="chk"><span><b>' + t("bd_school") + "</b></span></div>" + (S.excused.k4 ? '<div class="chk"><span>' + t("ba_away") + " · " + nm("k4") + "</span></div>" : "") + hint(t("ba_plan_n"));
    return h;
  }

  /* ---------------------------------------------------------------------------------------------------------------- the owner */
  function ownerView() {
    var tab = S.tab, h = "";
    if (tab === "ow_company") {
      h += "<h4>" + t("ba_co_name") + "</h4>" + hint(t("ba_co_n")) + '<div class="opts">' + opt("osch", "A", t("ba_sch_a"), S.osch === "A") + opt("osch", "B", t("ba_sch_b"), S.osch === "B") + "</div>";
      var here = S.osch === "A" ? !S.moved : S.moved;
      h += box("<b>" + (S.osch === "A" ? t("ba_sch_a") : t("ba_sch_b")) + "</b>" + (here ? '<div class="chk"><span>' + t("ba_bus") + " 3</span></div>" : "") + (S.osch === "B" ? '<div class="chk"><span>' + t("ba_bus") + " 5</span></div>" : "") + (S.osch === "A" && S.moved ? hint(t("ba_none_here")) : "") + hint(t("ba_co_records")));
      h += hint(t("ba_co_login"));
    } else if (tab === "ow_people") {
      h += "<h4>" + t("ba_pp_h") + "</h4>" + box('<div class="row"><b>' + t("ba_nora") + " · " + t("ba_role_ops") + "</b>" + btn("scope", "ops", t(S.scope.ops === "all" ? "ba_sc_all" : "ba_sc_some"), "sm") + "</div>" + hint(t("ba_sc_n")) + btn("pwd", null, t("ba_new_invite"), "sm"));
      h += box('<div class="row"><b>' + t("ba_saad") + " · " + t("ba_role_driver") + "</b>" + btn("scope", "drv", t(S.scope.drv === "all" ? "ba_sc_all" : "ba_sc_some"), "sm") + "</div>" + hint(t("ba_sc_d")) + btn("pwd", null, t("ba_new_pwd"), "sm"));
      h += "<h4>" + t("ba_cap_h") + "</h4>" + hint(t("ba_cap_n")) + '<table class="ba-tbl"><thead><tr><th>' + t("ba_cap_a") + "</th><th>" + t("ba_role_ops") + "</th><th>" + t("ba_role_driver") + "</th></tr></thead><tbody>";
      ACTIONS.forEach(function (a) {
        h += "<tr><td><b>" + t("ba_ca_" + a) + '</b><br><span class="ba-s">' + t("ba_ca_" + a + "_s") + "</span></td><td>" + (a in CAP_OPS ? capBtn("ops", a) : "—") + "</td><td>" + (a in CAP_DRV ? capBtn("drv", a) : "—") + "</td></tr>";
      });
      h += "</tbody></table>" + hint(t("ba_cap_ref")) + toastView();
    } else if (tab === "ow_move") {
      h += "<h4>" + t("ba_mv_h") + "</h4>" + hint(t("ba_mv_n")) + '<div class="opts">' + opt("mv", "bus", t("ba_bus") + " 3", S.mv === "bus") + opt("mv", "drv", t("ba_saad"), S.mv === "drv") + "</div>";
      h += box("<b>" + (S.mv === "bus" ? (S.moved ? t("ba_sch_b") + " → " + t("ba_sch_a") : t("ba_sch_a") + " → " + t("ba_sch_b")) : t("ba_sch_a") + " → " + t("ba_sch_b")) + "</b><ul class=\"how\">" + [1, 2, 3, 4].map(function (i) { return "<li>" + t((S.mv === "bus" ? "ba_mvb" : "ba_mvd") + i) + "</li>"; }).join("") + "</ul>" + (S.mv === "bus" ? '<label class="chk"><input type="checkbox" data-a="mvdrv"' + (S.mvDrv ? " checked" : "") + "><span>" + t("ba_mv_with") + "</span></label>" : "") + (S.mvAsk ? '<div class="chip a" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t("ba_mv_ask") + "</div>" : "") + btn("mvgo", null, S.mvAsk ? t("ba_mv_confirm") : (S.mv === "bus" && S.moved ? t("ba_mv_back") : t("ba_mv_go")), "pri") + (S.mvNote ? '<div class="chip' + (/^(cap_off|trip_open)$/.test(S.mvNote) ? " b" : "") + '" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t(/^(cap_off|trip_open)$/.test(S.mvNote) ? "rf_" + S.mvNote : "ba_mvn_" + S.mvNote) + "</div>" : ""));
      h += hint(t("ba_mv_rules"));
    } else {
      h += "<h4>" + t("ba_fee_h") + "</h4>" + box('<div class="ba-sl"><input type="range" min="0" max="500" step="10" value="' + S.fee + '" data-sl="fee" aria-label="' + esc(t("ba_fee_h")) + '"><span class="val" id="ba-fee">' + Sim.sar(S.fee, 0) + "</span></div><div id=\"ba-feetot\">" + feeTot() + "</div>" + hint(t("ba_fee_n")));
      h += "<h4>" + t("ba_place_h") + "</h4>" + Sim.mapSvg({ stops: [{ x: 262, y: 36, school: true }], pin: PINS[S.place] ? { x: 200 + S.place * 20, y: 60 + S.place * 10 } : null, label: t("ba_map") }) + '<div class="opts">' + [0, 1, 2].map(function (i) { return opt("place", i, "ABC".charAt(i), S.place === i); }).join("") + btn("here", null, t("ba_here"), "sm") + btn("placesave", null, t("ba_place_save"), "sm") + "</div>" + (S.placeSet ? Sim.chip("✓ " + t("ba_place_set"), "") : "") + hint(t("ba_place_n"));
    }
    return con("ba_c_owner", h, t("ba_who_owner"));
  }
  function capBtn(who, a) {
    var on = S.caps[who][a];
    return '<button class="btn sm' + (on ? " on" : "") + '" data-a="cap" data-v="' + who + ":" + a + '" aria-pressed="' + on + '">' + (on ? t("ba_on") : t("ba_offsw")) + "</button>";
  }
  function feeTot() { return hint(rep(t("ba_fee_tot"), { n: ORDER.length, s: Sim.sar(S.fee * ORDER.length, 0) })); }

  /* ---------------------------------------------------------------------------------------------------------------- the school */
  function schoolView() {
    var tab = S.tab, h = "";
    if (S.who === "sa") {
      if (tab === "sa_trips") {
        h += "<h4>" + t("ba_sa_trips") + "</h4>" + btn("sa_trip", null, '<div class="row"><span>' + t("bs_bus3") + " · " + t("ba_morning") + "</span>" + Sim.chip(S.trip === "closed" ? t("bs_trip_closed") : S.trip === "run" ? t("bs_trip_run") : t("bs_ready"), S.trip === "run" ? "a" : "") + "</div>") + btn("x", null, '<div class="row"><span>' + t("ba_bus") + " 5 · " + t("ba_morning") + "</span>" + Sim.chip(t("bs_ready"), "") + "</div>", "", true);
        if (S.sa.trip) {
          h += box("<b>" + t("ba_evid_h") + "</b>" + hint(t("ba_evid_n")) + (S.log.length ? S.log.slice().reverse().slice(0, 12).map(function (e) { return '<div class="chk"><div><b>' + evText(e) + "</b><small>" + clk(e.at) + "</small></div></div>"; }).join("") : hint("—")));
        }
      } else if (tab === "sa_alerts") h += "<h4>" + t("bs_alerts") + "</h4>" + alertList("sa") + hint(t("ba_alerts_n"));
      else if (tab === "sa_child") {
        var k = S.sa.kid;
        h += '<div class="opts">' + ORDER.map(function (x) { return opt("sa_kid", x, nm(x), S.sa.kid === x); }).join("") + "</div>" + box("<b>" + nm(k) + "</b>" + lbl(t("ba_cs"), kidChip(k)) + rowEvents(k)) + hint(t("ba_child_n"));
      } else if (tab === "sa_accts") h += "<h4>" + t("ba_accts_h") + "</h4>" + acctList() + hint(t("ba_accts_n"));
      else h += trackView(true);
      return con("ba_c_sa", h, t("ba_who_sa"));
    }
    if (S.who === "mg") {
      if (tab === "mg_report") {
        h += '<div class="kpis"><div class="kpi"><b>' + (S.moved ? 0 : 1) + '</b><span>' + t("ba_k_buses") + '</span></div><div class="kpi"><b>' + (S.trip === "idle" ? 0 : 1) + "</b><span>" + t("ba_k_trips") + '</span></div><div class="kpi"><b>' + counted() + "/" + rows().length + "</b><span>" + t("ba_k_riders") + '</span></div><div class="kpi a"><b>' + S.alerts.filter(function (a) { return !a.res; }).length + "</b><span>" + t("ba_k_alerts") + "</span></div></div>" + hint(t("ba_mg_n")) + Sim.chip(t("ba_readonly"), "a");
        h += '<div class="chk"><span>' + t("ba_sch_a") + "</span>" + Sim.chip(t("ba_only_his"), "") + "</div>";
      } else h += trackView(true);
      return con("ba_c_mg", h, t("ba_who_mg"));
    }
    if (tab === "ad_places") {
      h += "<h4>" + t("ba_ad_places") + "</h4>" + hint(t("ba_ad_places_n"));
      ["A", "B"].forEach(function (x) {
        var set = S.adm["place" + x];
        h += '<div class="ba-box' + (set ? "" : " warn") + '"><div class="row"><b>' + t(x === "A" ? "ba_sch_a" : "ba_sch_b") + "</b>" + Sim.chip(set ? t("ba_set") : t("ba_notset"), set ? "" : "a") + "</div>" + btn("adm_place", x, set ? t("ba_edit_place") : t("ba_set_place"), "sm") + "</div>";
      });
      if (!S.adm.placeA || !S.adm.placeB) h += hint(t("ba_ad_warn"));
    } else if (tab === "ad_comp") {
      h += "<h4>" + t("ba_ad_comp") + "</h4>" + box("<b>" + t("ba_co_name") + "</b><span class=\"ba-s\">" + t("ba_sch_a") + " · " + t("ba_sch_b") + "</span>") + hint(t("ba_ad_comp_n"));
    } else {
      h += "<h4>" + t("ba_accts_h") + "</h4>" + acctList() + btn("adm_enter", null, S.adm.entered ? "✓ " + t("ba_ad_entered") : t("ba_ad_enter"), "sm") + hint(t("ba_ad_n"));
    }
    return con("ba_c_ad", h, t("ba_who_ad"));
  }
  function acctList() {
    return [["ba_nora", "ba_role_ops"], ["ba_saad", "ba_role_driver"], ["ba_mona", "ba_role_escort"]].map(function (a) { return '<div class="chk" style="justify-content:space-between"><span>' + t(a[0]) + " · " + t(a[1]) + "</span>" + Sim.chip(t("ba_active"), "") + "</div>"; }).join("");
  }
  function rowEvents(k) {
    var ev = S.log.filter(function (e) { return e.o && e.o.kid === k; }).reverse();
    if (!ev.length) return hint(t("ba_child_none"));
    return ev.map(function (e) { return '<div class="chk"><div><b>' + evText(e) + "</b><small>" + clk(e.at) + "</small></div></div>"; }).join("");
  }
  function evText(e) {
    var o = e.o || {};
    return rep(t("ba_ev_" + e.k), { n: o.kid ? nm(o.kid) : "", s: o.s || "", x: o.x === undefined ? "" : o.x, tk: o.tk ? t(o.tk) : "", how: o.how ? t(o.how === "hand" ? "ba_how_hand" : "ba_how_card") : "", w: o.w ? t("ba_role_" + (o.w === "ops" ? "ops" : "driver")) : "", on: o.on ? t("ba_on") : t("ba_offsw") });
  }

  /* ---------------------------------------------------------------------------------------------------------------- the page */
  function logView() {
    var h = '<aside class="ba-log"><h3>' + t("ba_log_h") + '</h3><p class="hint">' + t("ba_log_n") + "</p>";
    if (!S.log.length) h += hint("—");
    S.log.slice(0, 14).forEach(function (e) { h += '<div class="ba-ev"><b>' + clk(e.at) + "</b><span>" + evText(e) + '</span><span class="ba-to">' + e.to.map(function (r) { return Sim.chip(t("ba_rs_" + r), ""); }).join("") + "</span></div>"; });
    return h + "</aside>";
  }
  function screen() {
    if (S.role === "parent") return parentScreen();
    if (S.role === "driver") return driverScreen() + readerPanel();
    if (S.role === "ops") return opsView();
    if (S.role === "owner") return ownerView();
    return schoolView();
  }
  function wireOnce(h) {
    if (h.baWired) return;
    h.baWired = true;
    h.root.addEventListener("input", function (e) {
      var el = e.target, k = el.getAttribute && el.getAttribute("data-sl");
      if (!k) return;
      var v = Number(el.value), o;
      if (k === "rp") { S.rp.t = v; var m = document.getElementById("ba-rpmap"), q = document.getElementById("ba-rpout"); if (m) m.innerHTML = rpMap(); if (q) q.innerHTML = rpOut(); }
      else if (k === "limit") { S.limit = v; o = document.getElementById("ba-lim"); if (o) o.textContent = v + " " + t("ba_kmh"); lg("limit", { x: v }, ["driver"]); }
      else if (k === "fee") { S.fee = v; o = document.getElementById("ba-fee"); if (o) o.textContent = Sim.sar(v, 0); o = document.getElementById("ba-feetot"); if (o) o.innerHTML = feeTot(); }
    });
    h.root.addEventListener("change", function (e) {
      var el = e.target, a = el.getAttribute && el.getAttribute("data-chg");
      if (a && A[a]) { A[a](el.value); Sim.refresh(h); }
    });
  }

  Sim.mod("busall", {
    delay: 1500,
    init: function (h) { var s = mk(); S = s; if (h) wireOnce(h); return s; },
    view: function (h) {
      S = h.S; wireOnce(h);
      var next = nextEv(), jdone = {}, i;
      for (i = 1; i <= 7; i++) jdone[i] = S.tick >= i && S.trip !== "idle";
      var roles = '<div class="scr" role="group" aria-label="' + esc(t("ba_roles")) + '">' + ROLES.map(function (r) { return '<button type="button" data-a="role" data-v="' + r + '" aria-pressed="' + (S.role === r) + '">' + t("ba_r_" + r) + "</button>"; }).join("") + "</div>";
      var who = S.role === "school" ? '<div class="scr" role="group">' + ["sa", "mg", "ad"].map(function (w) { return '<button type="button" data-a="who" data-v="' + w + '" aria-pressed="' + (S.who === w) + '">' + t("ba_w_" + w) + "</button>"; }).join("") + "</div>" : "";
      var tabs = '<nav class="ba-ct" role="tablist" aria-label="' + esc(t("ba_tabs")) + '">' + tabsOf().map(function (x) { return '<button type="button" role="tab" data-a="tab" data-v="' + x + '" aria-selected="' + (S.tab === x) + '">' + t("ba_t_" + x) + "</button>"; }).join("") + "</nav>";
      var s2 = S.tick === 3 ? 1 : S.tick === 6 ? 2 : 0;
      var ctl = Sim.ctl(btn("drive", null, "▶ " + (tripOn() && next ? evLabel(next) : t("ba_drive_idle")), "", !tripOn() || S.tick >= 7) + btn("dwell3", null, t("bc_plus3"), "", !(tripOn() && s2 && S.arrived[s2] && !S.dwell[s2])) + btn("late", null, t("ba_late"), "", !tripOn() || S.late >= 2 || S.broke));
      return Sim.head("ba_h", "ba_sub") + (S.trip === "idle" ? hint(t("ba_start_hint")) : "") + Sim.steps(jdone, 7, "bajt") + roles + '<p class="sub" style="margin:0 0 8px">' + t("ba_rd_" + S.role) + "</p>" + who + tabs + ctl + '<div class="ba-grid"><div class="ba-main">' + screen() + "</div>" + logView() + '</div><p class="note">' + t("ba_foot") + "</p>";
    },
    act: function (h, a, v) {
      S = h.S;
      if (a === "rp_play") { A.rp_play(h); return; }
      if (A[a]) A[a](v);
    },
    demo: function () {
      var f = function (fn) { return function (h) { S = h.S; fn(); }; };
      var go = function (role, tab) { return f(function () { A.role(role); if (tab) A.tab(tab); }); };
      return [
        go("owner", "ow_company"), go("owner", "ow_people"), f(function () { A.cap("ops:alerts"); }), f(function () { A.cap("ops:alerts"); }), go("owner", "ow_fee"), f(function () { A.placesave(); }),
        go("ops", "op_fleet"), f(function () { A.readby("fixed"); }), f(function () { A.readby("phone"); }), go("ops", "op_papers"), f(function () { A.ask("pi"); }),
        go("parent", "pa_child"), f(function () { A.pinpick(1); }), f(function () { A.consent(); }), f(function () { A.pinsave(); }), f(function () { A.kid("k4"); A.excuse(); }), f(function () { A.kid("k2"); }),
        go("driver", "dr_trip"), f(function () { A.signin(); }), f(function () { A.start(); }), go("parent", "pa_today"), f(function () { A.drive(); }), f(function () { A.drive(); }), f(function () { A.drive(); }),
        go("driver", "dr_trip"), f(function () { A.arrive(); A.scan("k1"); }), f(function () { A.drive(); }), f(function () { A.drive(); }), f(function () { A.late(); }), f(function () { A.drive(); }),
        f(function () { A.arrive(); }), f(function () { A.dwell3(); }), f(function () { A.scan("k2"); }), f(function () { A.hand("k3"); }), f(function () { A.handok("k3:card_forgotten"); }),
        f(function () { A.stranger(); }), f(function () { A.stranger_off(); }), go("parent", "pa_today"), f(function () { A.phone("closed"); }), go("driver", "dr_trip"), f(function () { A.drive(); }),
        f(function () { A.scan("k1"); A.scan("k2"); A.scan("k3"); }), f(function () { A.close(); }), f(function () { A.sticker(); }), f(function () { A.close(); }),
        go("school", "sa_trips"), f(function () { A.sa_trip(); }), go("ops", "op_track"), f(function () { A.tk("replay"); }), function (h) { S = h.S; A.rp_sp(60); A.rp_play(h); }, go("owner", "ow_move"), f(function () { A.mvgo(); }), f(function () { A.mvgo(); })
      ];
    }
  });
})();
