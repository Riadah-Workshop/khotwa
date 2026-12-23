(function () {
  "use strict";
  var Sim = window.Sim, t = Sim.t, nm = Sim.nm, sb = Sim.sb, esc = Sim.esc;
  Sim.D({
    bs_h: ["The school bus: parent, driver and transport manager", "الحافلة المدرسية: ولي الأمر والسائق ومدير النقل"],
    bs_sub: ["One morning trip on three phones. Set the bus up, pin a pick-up place, send an absence excuse, run the trip, and see why a trip cannot close with a child missing. Use the buttons under the phones to move the bus. Or press Play full demo.", "رحلة صباحية واحدة على ثلاثة هواتف. جهّز الحافلة وحدد مكان الصعود وأرسل عذر غياب وشغّل الرحلة، ثم شاهد لماذا لا تُغلق الرحلة وفيها طفل ناقص. استخدم الأزرار تحت الهواتف لتحريك الحافلة. أو اضغط تشغيل العرض كاملًا."],
    bt1: ["Manager sets up bus, route, riders, cards and sticker", "المدير يجهّز الحافلة والمسار والركاب والبطاقات والملصق"], bt2: ["Parent pins the pick-up place with consent", "ولي الأمر يحدد مكان الصعود بموافقة"], bt3: ["An absence excuse marks a child «not riding»", "عذر الغياب يجعل الطفل «لن يركب»"],
    bt4: ["Driver starts the trip", "السائق يبدأ الرحلة"], bt5: ["Parent sees the bus live while the child waits", "ولي الأمر يرى الحافلة مباشرة والطفل ينتظر"], bt6: ["Driver arrives; 3 minutes later missing scans are listed", "السائق يصل، وبعد 3 دقائق تُعرض المسوحات الناقصة"],
    bt7: ["Child scans the card: the parent is told", "الطفل يمسح بطاقته فيُبلَّغ ولي الأمر"], bt8: ["Card forgotten: added by hand with a reason", "نُسيت البطاقة: إدخال يدوي بسبب"], bt9: ["«All students counted» appears", "تظهر «تم حصر جميع الطلاب»"],
    bt10: ["At school the children leave: the parent is told", "عند المدرسة ينزل الأطفال فيُبلَّغ ولي الأمر"], bt11: ["Closing is refused without the rear sticker", "يُرفض الإغلاق بلا ملصق المؤخرة"], bt12: ["Sticker scanned: the trip closes", "مسح الملصق: تُغلق الرحلة"],
    bs_parent: ["Parent app", "تطبيق ولي الأمر"], bs_driver: ["Driver app", "تطبيق السائق"], bs_op: ["Transport manager app", "تطبيق مدير النقل"],
    bs_bus3: ["Bus 3 · Morning route", "الحافلة 3 · مسار الصباح"], bs_setup: ["Set up bus 3", "تجهيز الحافلة 3"], bs_su1: ["Add the bus and its crew", "إضافة الحافلة وطاقمها"], bs_su2: ["Add the route and 3 stops", "إضافة المسار و3 محطات"], bs_su3: ["Put 4 riders on stops", "وضع 4 ركاب على المحطات"], bs_su4: ["Print the cards and the rear sticker", "طباعة البطاقات وملصق المؤخرة"], bs_ready: ["Ready for the first trip", "جاهزة للرحلة الأولى"],
    bs_op_rule: ["The manager sets up and watches. He cannot start, scan or close a trip.", "المدير يجهّز ويراقب. لا يستطيع بدء رحلة ولا المسح ولا إغلاقها."], bs_today: ["Today", "اليوم"], bs_trip_none: ["Not started", "لم تبدأ"], bs_trip_run: ["Running", "قيد التشغيل"], bs_trip_closed: ["Closed", "مغلقة"], bs_alerts: ["Alerts (Student Affairs sees them too)", "التنبيهات (تظهر لشؤون الطلاب أيضًا)"], bs_no_alerts: ["No alerts.", "لا تنبيهات."],
    bs_notride: ["Not riding today", "لن يركبوا اليوم"], bs_notride_note: ["Names only, never the reason.", "الأسماء فقط ولا يظهر السبب."], bs_pins: ["Pick-up places saved", "أماكن صعود محفوظة"],
    bs_p2: ["Phase 2: best route with traffic and AI advice", "المرحلة الثانية: أفضل مسار مع الزحام ونصيحة الذكاء الاصطناعي"], bs_p2_n: ["Waits for the Google Maps and AI keys the owner adds in Coolify.", "بانتظار مفاتيح خرائط Google والذكاء الاصطناعي التي يضيفها المالك في Coolify."],
    al_left_on_bus: ["A child may be left on the bus", "قد يكون طفل متروكًا في الحافلة"], al_unaccounted: ["A child is not accounted for", "طفل غير محسوب"], al_no_rear_check: ["The rear sticker was not scanned", "لم يُمسح ملصق المؤخرة"],
    bp_kids: ["My children", "أبنائي"], bp_bus: ["School bus", "الحافلة المدرسية"], bp_waiting: ["Waiting at the stop", "في الانتظار عند المحطة"], bp_on: ["On the bus", "على الحافلة"], bp_off: ["Got off at school", "نزل عند المدرسة"], bp_skip: ["Not riding today", "لن يركب اليوم"], bp_idle: ["The trip has not started.", "لم تبدأ الرحلة بعد."], bp_live: ["Live", "مباشر"], bp_nolive: ["The live position shows only while the child waits or rides.", "يظهر الموقع المباشر فقط ما دام الطفل ينتظر أو على متن الحافلة."],
    bp_pin: ["My child's pick-up place", "مكان صعود ابني"], bp_pin_h: ["Choose the place on the map", "اختر المكان على الخريطة"], bp_consent: ["I agree to save my child's pick-up place and share it only with the transport manager and his bus's driver. I can delete it at any time.", "أوافق على حفظ موقع ركوب ابني ومشاركته مع مشغّل النقل المدرسي وسائق حافلته فقط، ويمكنني حذفه في أي وقت."], bp_save: ["Save the place", "حفظ المكان"], bp_del: ["Delete the place", "حذف المكان"], bp_saved: ["Place saved", "حُفظ المكان"], bp_need_consent: ["Tick the consent first.", "ضع علامة الموافقة أولًا."],
    bp_ex: ["Absence excuse for today", "عذر غياب لليوم"], bp_ex_done: ["Excuse sent: he will not be expected on the bus.", "أُرسل العذر: لن يُنتظر في الحافلة."], bp_inbox: ["Notices", "الإشعارات"], bp_push: ["Khotwa: you have a new notice", "خطوة: لديك إشعار جديد"], bp_push_n: ["The lock screen shows no name, bus, place or time.", "شاشة القفل لا تعرض اسمًا ولا حافلة ولا مكانًا ولا وقتًا."],
    n_on: ["boarded Bus 3 at stop", "صعد إلى الحافلة 3 من المحطة"], n_off: ["got off Bus 3 at school at", "نزل من الحافلة 3 عند المدرسة الساعة"], at: ["at", "الساعة"],
    bd_routes: ["Today's routes", "مسارات اليوم"], bd_start: ["Start the trip", "بدء الرحلة"], bd_stop: ["Stop", "المحطة"], bd_school: ["School", "المدرسة"], bd_arrive: ["We arrived", "وصلنا"], bd_arrived: ["Arrived", "وصلنا"], bd_scan: ["Scan card", "مسح بطاقة"], bd_hand: ["Add by hand", "إدخال يدوي"], bd_reasons: ["Reason", "السبب"], r_card_forgotten: ["Card forgotten", "نُسيت البطاقة"], r_card_damaged: ["Card damaged", "البطاقة تالفة"], r_device_down: ["Camera not working", "الكاميرا لا تعمل"],
    bd_counted: ["All students counted", "تم حصر جميع الطلاب"], bd_remind: ["Remind these children to scan", "نبّه هؤلاء الأطفال ليمسحوا بطاقاتهم"], bd_sticker: ["Scan the rear sticker", "مسح ملصق المؤخرة"], bd_sticker_ok: ["Sticker scanned", "مُسح الملصق"], bd_close: ["Close the trip", "إغلاق الرحلة"], bd_refused: ["The trip cannot close:", "لا يمكن إغلاق الرحلة:"], bd_closed: ["Trip closed. The live position was deleted.", "أُغلقت الرحلة. حُذف الموقع المباشر."], bd_notride: ["not riding", "لن يركب"], bd_wait: ["waiting", "ينتظر"], bd_on: ["on board", "على الحافلة"], bd_off: ["got off", "نزل"], bd_count: ["accounted for", "محسوب"], bd_hand_chip: ["by hand", "يدويًا"], bd_pin_h: ["Pick-up places of children not yet picked up", "أماكن صعود الأطفال الذين لم يُركَّبوا بعد"], bd_cantstart: ["Set the bus up first (manager phone).", "جهّز الحافلة أولًا (هاتف المدير)."],
    bc_drive: ["Move the bus to the next stop (10 s of live position)", "حرّك الحافلة إلى المحطة التالية (10 ثوانٍ من الموقع المباشر)"], bc_plus3: ["+3 minutes at the stop", "+3 دقائق عند المحطة"], bc_time: ["Clock", "الساعة"],
    bs_foot: ["Built in the real platform: signed QR cards, the 3-minute stop check, hand entry with a reason, the rear sticker, close refusal with an alert, live position every ~10 s while a trip is open, pick-up place with consent and absence lists. Phase 2 (routes with traffic, AI advice) waits for the owner's keys. Names, places and times here are samples.", "مبنية في المنصة الفعلية: بطاقات QR موقّعة، وفحص المحطة بعد 3 دقائق، والإدخال اليدوي بسبب، وملصق المؤخرة، ورفض الإغلاق مع تنبيه، والموقع المباشر كل نحو 10 ثوانٍ أثناء الرحلة، ومكان الصعود بموافقة، وقوائم الغياب. المرحلة الثانية (مسارات مع الزحام ونصيحة الذكاء الاصطناعي) بانتظار مفاتيح المالك. الأسماء والأماكن والأوقات هنا عينات."]
  });
  var STOPS = [{ x: 40, y: 122 }, { x: 112, y: 72 }, { x: 192, y: 108 }, { x: 266, y: 44, school: true }], START = { x: 12, y: 140 };
  var PINS = [{ x: 98, y: 92 }, { x: 128, y: 58 }, { x: 62, y: 104 }];
  var KIDS = { k1: { en: "Omar A.", ar: "عمر أ.", stop: 1 }, k2: { en: "Layan A.", ar: "لجين أ.", stop: 2 }, k3: { en: "Sara K.", ar: "سارة ك.", stop: 2 }, k4: { en: "Khalid M.", ar: "خالد م.", stop: 3 } };
  var ORDER = ["k1", "k2", "k3", "k4"];
  var S;
  function mk() {
    return { setup: 0, ps: "kids", ck: "k2", pin: null, pinTry: 0, consent: false, pinNote: null, ds: "routes", started: false, pos: 0, arrived: {}, dwell: {}, min: 420, hand: null, refusal: null, sticker: -1, changes: 0, closed: false, alerts: [], notices: [], push: false, excused: {}, toast: null,
      r: { k1: { st: "wait" }, k2: { st: "wait" }, k3: { st: "wait" }, k4: { st: "wait" } }, done: {} };
  }
  function tm() { var m = S.min; return ("0" + Math.floor(m / 60)).slice(-2) + ":" + ("0" + (m % 60)).slice(-2); }
  function counted() { return ORDER.filter(function (k) { return S.r[k].st !== "wait"; }).length; }
  function onBoard() { return ORDER.filter(function (k) { return S.r[k].st === "on"; }); }
  function notify(k, txt) { S.notices.unshift({ k: k, txt: txt, time: tm() }); S.push = true; }
  function bump() { S.changes++; }
  function alert1(a) { if (S.alerts.indexOf(a) < 0) S.alerts.push(a); }
  function name(k) { return nm(KIDS[k]); }
  var act = {
    su: function () { if (S.setup < 4) { S.setup++; if (S.setup === 4) S.done[1] = 1; } },
    pgo: function (v) { S.ps = v; },
    go: function (v) { S.ps = v; },
    kid: function (v) { S.ck = v; S.ps = "child"; },
    pinpick: function (v) { S.pinTry = Number(v); S.pinNote = null; },
    consent: function () { S.consent = !S.consent; S.pinNote = null; },
    pinsave: function () { if (!S.consent) { S.pinNote = t("bp_need_consent"); return; } S.pin = PINS[S.pinTry]; S.pinNote = t("bp_saved"); S.done[2] = 1; },
    pindel: function () { S.pin = null; S.consent = false; S.pinNote = null; },
    excuse: function () { S.excused[S.ck] = true; if (S.ck === "k1") S.done[3] = 1; if (S.started) { if (S.r[S.ck].st === "wait") { S.r[S.ck].st = "skip"; bump(); } } },
    dgo: function (v) { S.ds = v; },
    start: function () {
      if (S.setup < 4) { S.toast = t("bd_cantstart"); return; }
      S.started = true; S.pos = 0; S.ds = "trip"; ORDER.forEach(function (k) { if (S.excused[k]) S.r[k].st = "skip"; }); S.done[4] = 1; bump();
    },
    drive: function () { if (!S.started || S.closed || S.pos >= 4) return; S.pos++; S.min += 4; if (S.pos <= 3 && S.ck && KIDS[S.ck].stop >= S.pos && S.r[S.ck].st === "wait") S.done[5] = 1; },
    arrive: function () { if (S.pos >= 1 && !S.arrived[S.pos]) S.arrived[S.pos] = true; },
    plus3: function () { if (S.pos >= 1 && S.pos <= 3 && S.arrived[S.pos]) { S.min += 3; S.dwell[S.pos] = true; if (missingAt(S.pos).length) S.done[6] = 1; } },
    scan: function (v) {
      var r = S.r[v]; if (!S.started || S.closed) return;
      if (r.st === "wait") { r.st = "on"; r.by = "qr"; bump(); notify(v, name(v) + " " + t("n_on") + " " + KIDS[v].stop + " " + t("at") + " " + tm() + "."); if (v === "k2") S.done[7] = 1; }
      else if (r.st === "on" && S.pos === 4) { r.st = "off"; bump(); notify(v, name(v) + " " + t("n_off") + " " + tm() + "."); if (v === "k2") S.done[10] = 1; }
      checkCounted();
    },
    hand: function (v) { S.hand = S.hand === v ? null : v; },
    handok: function (v) {
      var p = v.split(":"), r = S.r[p[0]]; if (r.st !== "wait") return;
      r.st = "on"; r.by = "manual"; r.reason = p[1]; bump(); notify(p[0], name(p[0]) + " " + t("n_on") + " " + KIDS[p[0]].stop + " " + t("at") + " " + tm() + "."); S.hand = null; S.done[8] = 1; checkCounted();
    },
    sticker: function () { if (S.started && !S.closed) S.sticker = S.changes; },
    close: function () {
      if (!S.started || S.closed) return;
      var miss = [];
      if (onBoard().length) miss.push("left_on_bus");
      if (ORDER.some(function (k) { return S.r[k].st === "wait"; })) miss.push("unaccounted");
      if (S.sticker !== S.changes) miss.push("no_rear_check");
      if (miss.length) { S.refusal = miss; miss.forEach(alert1); if (miss.indexOf("no_rear_check") >= 0) S.done[11] = 1; return; }
      S.closed = true; S.refusal = null; S.alerts = []; S.done[12] = 1;
    }
  };
  function missingAt(p) { return ORDER.filter(function (k) { return KIDS[k].stop === p && S.r[k].st === "wait"; }); }
  function checkCounted() { if (S.started && !S.closed && counted() === 4 && ORDER.some(function (k) { return S.r[k].st === "on"; })) S.done[9] = 1; }
  function mapOpts(extra) {
    var pts = STOPS.map(function (p, i) { return { x: p.x, y: p.y, school: p.school, done: S.pos > i && S.started }; });
    var o = { stops: pts, label: t("bs_bus3") }; for (var k in extra) o[k] = extra[k]; return o;
  }
  function busPoint() { return S.pos === 0 ? START : STOPS[S.pos - 1]; }
  function pScreen() {
    var h = "", ps = S.ps, back = Sim.back("kids", t("bp_kids"));
    if (ps === "kids") {
      h = sb() + '<div class="pad"><h4>' + t("bp_kids") + "</h4>";
      ["k2", "k1"].forEach(function (k) { h += '<button class="btn" data-a="kid" data-v="' + k + '"><div class="row"><div class="kid"><b>' + name(k) + "</b><span>" + t("bp_bus") + " 3 · " + t("bd_stop") + " " + KIDS[k].stop + "</span></div>" + Sim.chip(stText(k), stCls(k)) + "</div></button>"; });
      h += '<h4 style="margin-top:8px">' + t("bp_inbox") + "</h4>";
      if (!S.notices.length) h += '<p class="hint">—</p>';
      S.notices.forEach(function (n) { h += '<div class="chk"><div><span>' + esc(n.txt) + "</span><small>" + n.time + "</small></div></div>"; });
      return h + "</div>";
    }
    if (ps === "child") {
      var k = S.ck, r = S.r[k], live = S.started && !S.closed && (r.st === "wait" || r.st === "on");
      h = sb() + '<div class="pad">' + back + '<div class="kid"><b>' + name(k) + "</b><span>" + t("bp_bus") + " 3</span></div>" + '<div class="row">' + Sim.chip(stText(k), stCls(k)) + (live ? Sim.chip("● " + t("bp_live"), "a") : "") + "</div>";
      if (live) h += Sim.mapSvg(mapOpts({ bus: busPoint(), pin: k === "k2" ? S.pin : null })); else h += '<p class="hint">' + (S.started ? t("bp_nolive") : t("bp_idle")) + "</p>";
      h += '<button class="btn" data-a="pgo" data-v="pin">' + t("bp_pin") + '</button><button class="btn" data-a="excuse"' + (S.excused[k] ? " disabled" : "") + ">" + t("bp_ex") + "</button>";
      if (S.excused[k]) h += '<p class="hint">' + t("bp_ex_done") + "</p>";
      return h + "</div>";
    }
    if (ps === "pin") {
      h = sb() + '<div class="pad">' + Sim.back("child", name(S.ck)) + "<h4>" + t("bp_pin_h") + "</h4>" + Sim.mapSvg(mapOpts({ pin: S.pin || PINS[S.pinTry] })) + '<div class="opts">';
      PINS.forEach(function (p, i) { h += '<button class="btn sm' + (S.pinTry === i ? " on" : "") + '" data-a="pinpick" data-v="' + i + '">' + "ABC".charAt(i) + "</button>"; });
      h += '</div><label class="chk" style="align-items:flex-start;gap:8px"><input type="checkbox" data-a="consent"' + (S.consent ? " checked" : "") + ' style="margin-top:3px"><span style="font-size:12.5px">' + t("bp_consent") + '</span></label><button class="btn pri" data-a="pinsave">' + t("bp_save") + "</button>";
      if (S.pin) h += '<button class="btn" data-a="pindel">' + t("bp_del") + "</button>";
      if (S.pinNote) h += '<div class="chip' + (S.pin ? "" : " b") + '" style="white-space:normal;border-radius:12px;padding:8px 12px">' + S.pinNote + "</div>";
      return h + "</div>";
    }
    return "";
  }
  function stText(k) { var s = S.r[k].st; return t(s === "skip" || S.excused[k] ? "bp_skip" : s === "on" ? "bp_on" : s === "off" ? "bp_off" : S.started ? "bp_waiting" : "bp_idle"); }
  function stCls(k) { var s = S.r[k].st; return s === "on" ? "" : s === "off" ? "" : (s === "skip" || S.excused[k]) ? "b" : "a"; }
  function dScreen() {
    var h = "", ds = S.ds;
    if (!S.started || ds === "routes") {
      h = sb() + '<div class="pad"><h4>' + t("bd_routes") + '</h4><button class="btn" data-a="start"><div class="row"><span>' + t("bs_bus3") + "</span>" + Sim.chip(t("bd_start"), "a") + "</div></button>";
      if (S.toast) h += '<div class="chip b" style="white-space:normal;border-radius:12px;padding:8px 12px">' + S.toast + "</div>";
      return h + "</div>";
    }
    var nextStop = S.pos < 4 ? (S.pos + 1 <= 3 ? t("bd_stop") + " " + (S.pos + 1) : t("bd_school")) : t("bd_school");
    h = sb() + '<div class="pad"><h4>' + t("bs_bus3") + '</h4><div class="row"><span class="hint">' + t("bc_time") + " " + tm() + "</span>" + Sim.chip(String(counted()) + "/4 " + t("bd_count"), counted() === 4 ? "" : "a") + "</div>";
    if (S.closed) return h + '<div class="chip" style="white-space:normal;border-radius:12px;padding:10px 12px">✓ ' + t("bd_closed") + "</div></div>";
    if (S.refusal) h += '<div class="chk no" style="flex-direction:column;align-items:flex-start"><b>' + t("bd_refused") + "</b>" + S.refusal.map(function (a) { return "<small>• " + t("al_" + a) + "</small>"; }).join("") + "</div>";
    if (S.started && counted() === 4 && ORDER.some(function (k) { return S.r[k].st === "on" || S.r[k].st === "skip"; })) h += '<div class="notice" style="margin:0">✓ ' + t("bd_counted") + "</div>";
    var atStop = S.pos >= 1 && S.pos <= 4 ? (S.pos <= 3 ? t("bd_stop") + " " + S.pos : t("bd_school")) : "—";
    h += '<div class="row"><span><b>' + atStop + '</b></span><button class="btn sm' + (S.pos >= 1 && S.arrived[S.pos] ? " on" : "") + '" data-a="arrive"' + (S.pos >= 1 ? "" : " disabled") + ">" + (S.pos >= 1 && S.arrived[S.pos] ? "✓ " + t("bd_arrived") : t("bd_arrive")) + "</button></div>";
    if (S.pos >= 1 && S.pos <= 3 && S.dwell[S.pos]) { var ms = missingAt(S.pos); if (ms.length) h += '<div class="chip a" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t("bd_remind") + ": " + ms.map(name).join("، ") + "</div>"; }
    ORDER.forEach(function (k) {
      var r = S.r[k], lab = r.st === "skip" ? t("bd_notride") : r.st === "on" ? t("bd_on") : r.st === "off" ? t("bd_off") : t("bd_wait");
      h += '<div class="chk" style="justify-content:space-between;flex-wrap:wrap"><div><b>' + name(k) + "</b><small>" + t("bd_stop") + " " + KIDS[k].stop + " · " + lab + (r.by === "manual" ? " · " + t("bd_hand_chip") : "") + "</small></div>";
      if (r.st === "wait" || (r.st === "on" && S.pos === 4)) h += '<span class="opts" style="gap:4px"><button class="btn sm" data-a="scan" data-v="' + k + '">' + t("bd_scan") + "</button>" + (r.st === "wait" ? '<button class="btn sm" data-a="hand" data-v="' + k + '">' + t("bd_hand") + "</button>" : "") + "</span>";
      if (S.hand === k) { h += '<div class="opts" style="width:100%;margin-top:6px">'; ["card_forgotten", "card_damaged", "device_down"].forEach(function (rs) { h += '<button class="btn sm" data-a="handok" data-v="' + k + ":" + rs + '">' + t("r_" + rs) + "</button>"; }); h += "</div>"; }
      h += "</div>";
    });
    var pend = ORDER.filter(function (k) { return S.r[k].st === "wait" && k === "k2" && S.pin; });
    if (pend.length) h += '<b style="font-size:13px">' + t("bd_pin_h") + "</b>" + Sim.mapSvg(mapOpts({ bus: busPoint(), pin: S.pin }));
    h += '<button class="btn' + (S.sticker === S.changes ? " on" : "") + '" data-a="sticker">' + (S.sticker === S.changes ? "✓ " + t("bd_sticker_ok") : t("bd_sticker")) + '</button><button class="btn pri" data-a="close">' + t("bd_close") + "</button>";
    return h + "</div>";
  }
  function oScreen() {
    var h = sb() + '<div class="pad">';
    if (S.setup < 4) {
      h += "<h4>" + t("bs_setup") + "</h4>";
      [1, 2, 3, 4].forEach(function (i) { var d = S.setup >= i, cur = S.setup === i - 1; h += '<button class="btn' + (d ? " on" : "") + '" data-a="su"' + (cur ? "" : " disabled") + '><div class="row"><span>' + t("bs_su" + i) + "</span>" + Sim.chip(d ? "✓" : "…", d ? "" : "a") + "</div></button>"; });
      return h + '<p class="hint">' + t("bs_op_rule") + "</p></div>";
    }
    h += "<h4>" + t("bs_today") + '</h4><div class="chk" style="justify-content:space-between"><div><b>' + t("bs_bus3") + "</b><small>" + (S.closed ? t("bs_trip_closed") : S.started ? t("bs_trip_run") + " · " + counted() + "/4" : t("bs_ready")) + "</small></div>" + Sim.chip(S.closed ? t("bs_trip_closed") : S.started ? t("bs_trip_run") : t("bs_trip_none"), S.closed ? "" : "a") + "</div>";
    if (S.started && !S.closed) h += Sim.mapSvg(mapOpts({ bus: busPoint() }));
    h += '<b style="font-size:14px">' + t("bs_alerts") + "</b>";
    if (!S.alerts.length) h += '<p class="hint">' + t("bs_no_alerts") + "</p>";
    S.alerts.forEach(function (a) { h += '<div class="chk no"><span class="dot">!</span><div><b>' + t("al_" + a) + "</b></div></div>"; });
    var nr = ORDER.filter(function (k) { return S.r[k].st === "skip" || S.excused[k]; });
    h += '<b style="font-size:14px">' + t("bs_notride") + "</b>";
    h += nr.length ? nr.map(function (k) { return '<div class="chk"><span>' + name(k) + "</span></div>"; }).join("") + '<p class="hint">' + t("bs_notride_note") + "</p>" : '<p class="hint">—</p>';
    h += '<div class="row"><span class="hint">' + t("bs_pins") + "</span>" + Sim.chip(S.pin ? "1" : "0") + '</div><button class="btn" disabled>' + t("bs_p2") + '</button><p class="hint">' + t("bs_p2_n") + '</p><p class="hint">' + t("bs_op_rule") + "</p>";
    return h + "</div>";
  }
  Sim.mod("bus", {
    init: function () { return mk(); },
    view: function (h) {
      S = h.S;
      var push = S.push ? '<div class="notice" data-a="clrpush" style="cursor:pointer"><b>' + t("bp_push") + "</b><small>" + t("bp_push_n") + "</small></div>" : "";
      var ctl = Sim.ctl('<button class="btn" data-a="drive"' + (S.started && !S.closed && S.pos < 4 ? "" : " disabled") + ">" + t("bc_drive") + '</button><button class="btn" data-a="plus3"' + (S.pos >= 1 && S.pos <= 3 && S.arrived[S.pos] ? "" : " disabled") + ">" + t("bc_plus3") + "</button>");
      return Sim.head("bs_h", "bs_sub") + Sim.steps(S.done, 12, "bt") + '<div class="phones">' + Sim.phone(t("bs_parent"), pScreen(), push) + Sim.phone(t("bs_driver"), dScreen()) + Sim.phone(t("bs_op"), oScreen()) + "</div>" + ctl + '<p class="note">' + t("bs_foot") + "</p>";
    },
    act: function (h, a, v) { S = h.S; if (a === "clrpush") { S.push = false; return; } if (act[a]) act[a](v); },
    demo: function () {
      var f = function (fn) { return function (h) { S = h.S; fn(); }; };
      return [f(function () { act.su(); }), f(function () { act.su(); }), f(function () { act.su(); }), f(function () { act.su(); }),
        f(function () { act.kid("k2"); act.pgo("pin"); }), f(function () { act.consent(); }), f(function () { act.pinsave(); }),
        f(function () { act.kid("k1"); act.excuse(); }), f(function () { act.kid("k2"); }),
        f(function () { act.start(); }), f(function () { act.drive(); }), f(function () { act.drive(); }), f(function () { act.arrive(); }), f(function () { act.plus3(); }),
        f(function () { act.scan("k2"); }), f(function () { act.hand("k3"); }), f(function () { act.handok("k3:card_forgotten"); }),
        f(function () { act.drive(); }), f(function () { act.arrive(); }), f(function () { act.scan("k4"); }),
        f(function () { act.drive(); }), f(function () { act.arrive(); }), f(function () { act.scan("k2"); act.scan("k3"); act.scan("k4"); }),
        f(function () { act.close(); }), f(function () { act.sticker(); }), f(function () { act.close(); })];
    }
  });
})();
