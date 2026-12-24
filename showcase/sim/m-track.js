(function () {
  "use strict";
  var Sim = window.Sim, t = Sim.t, esc = Sim.esc, sb = Sim.sb;
  Sim.D({
    tk_h: ["Live tracking and safe driving: driver, transport manager and school", "التتبع المباشر والقيادة الآمنة: السائق ومدير النقل والمدرسة"],
    tk_sub: ["One trip, from the first position to the saved score. Drive the bus with the buttons under the phones, break the rules on purpose, and watch what the transport manager and the school see. Then replay the trip. Or press Play full demo.", "رحلة واحدة من أول موقع إلى الدرجة المحفوظة. سيّر الحافلة بالأزرار تحت الهواتف وخالف القواعد عمدًا، وشاهد ما يراه مدير النقل والمدرسة. ثم أعد تشغيل الرحلة. أو اضغط تشغيل العرض كاملًا."],
    tt1: ["Driver starts the trip: the phone sends a position about every 10 seconds", "السائق يبدأ الرحلة فيرسل هاتفه موقعًا كل 10 ثوانٍ تقريبًا"],
    tt2: ["The transport manager sees the bus, its driver and its speed live", "مدير النقل يرى الحافلة وسائقها وسرعتها مباشرة"],
    tt3: ["The bus goes over the limit: an episode is counted with its size", "الحافلة تتجاوز الحد: تُحتسب حالة بحجمها"],
    tt4: ["A very sudden slow-down is flagged, for a person to look at", "تباطؤ مفاجئ جدًا يُعلَّم ليراجعه إنسان"],
    tt5: ["A long stop away from every stop is counted; a stop at a stop is not", "توقف طويل بعيدًا عن المحطات يُحتسب، وعند المحطة لا يُحتسب"],
    tt6: ["The trip closes: the score is saved and the live position deleted", "تُغلق الرحلة: تُحفظ الدرجة ويُحذف الموقع المباشر"],
    tt7: ["History: replay the trip on the map with its findings", "السجل: إعادة تشغيل الرحلة على الخريطة مع ملاحظاتها"],
    tt8: ["The school manager sees only the buses of his own school", "مدير المدرسة يرى حافلات مدرسته فقط"],
    tt9: ["The system administrator sees every school and who needs attention", "مدير النظام يرى كل المدارس ومن يحتاج متابعة"],
    tk_driver: ["Driver app", "تطبيق السائق"], tk_op: ["Transport manager", "مدير النقل"], tk_viewer: ["School and administrator", "المدرسة والإدارة"],
    tk_bus3: ["Bus 3 · Morning route", "الحافلة 3 · مسار الصباح"], tk_bus5: ["Bus 5 · Morning route", "الحافلة 5 · مسار الصباح"], tk_bus7: ["Bus 7 · Morning route", "الحافلة 7 · مسار الصباح"],
    tk_saad: ["Saad A.", "سعد ع."], tk_fahd: ["Fahd M.", "فهد م."], tk_khaled: ["Khaled S.", "خالد س."],
    tk_school_a: ["Al-Noor School", "مدرسة النور"], tk_school_b: ["Al-Amal School", "مدرسة الأمل"],
    tk_kmh: ["km/h", "كم/س"], tk_limit: ["Limit", "الحد"], tk_sent: ["positions sent", "موقعًا أُرسل"],
    tk_start: ["Start the trip", "بدء الرحلة"], tk_close: ["Close the trip", "إغلاق الرحلة"], tk_idle: ["The trip has not started.", "لم تبدأ الرحلة بعد."],
    tk_closed_n: ["Trip closed. The live position was deleted.", "أُغلقت الرحلة وحُذف الموقع المباشر."], tk_self: ["The driver sees his own speed. The score is for the transport manager and the school.", "يرى السائق سرعته فقط. الدرجة لمدير النقل والمدرسة."],
    tc_drive: ["Drive normally", "سير عادي"], tc_speed: ["Speed up", "زيادة السرعة"], tc_brake: ["Brake hard", "فرملة قوية"], tc_stop: ["Stop 5 min", "توقف 5 دقائق"],
    tk_tab_live: ["Now", "الآن"], tk_tab_hist: ["History", "السجل"], tk_tab_drv: ["Drivers", "السائقون"],
    tk_driver_l: ["Driver", "السائق"], tk_so_far: ["Score so far", "الدرجة حتى الآن"], tk_findings: ["Findings", "الملاحظات"], tk_none: ["Nothing flagged.", "لا ملاحظات."],
    tk_no_trip: ["No bus on the road now.", "لا حافلة على الطريق الآن."], tk_set_limit: ["Speed limit of your school", "حد السرعة لمدرستك"], tk_limit_note: ["Set by the transport manager between 30 and 120. It applies to later trips.", "يحدده مدير النقل بين 30 و120 ويسري على الرحلات اللاحقة."],
    ev_over: ["Over the limit up to {p} km/h for {s}", "فوق الحد حتى {p} كم/س لمدة {s}"], ev_brake: ["Sudden slow-down {a} → {b} km/h in {s}", "تباطؤ مفاجئ من {a} إلى {b} كم/س خلال {s}"],
    ev_stop_bad: ["Long stop of {m} away from every stop", "توقف طويل {m} بعيدًا عن كل محطة"], ev_stop_ok: ["Stop {n}: {m}, expected", "المحطة {n}: توقف {m} متوقع"],
    sv_minor: ["minor", "بسيطة"], sv_moderate: ["moderate", "متوسطة"], sv_severe: ["severe", "شديدة"], tk_free: ["not counted", "لا يُحتسب"], tk_cost: ["−{n} points", "−{n} نقطة"],
    tk_min: ["min", "د"], tk_sec: ["s", "ث"],
    tk_hist_h: ["Trips", "الرحلات"], tk_today: ["Today", "اليوم"], tk_yday: ["Yesterday", "أمس"], tk_replay: ["Replay", "إعادة التشغيل"], tk_running: ["Running", "قيد التشغيل"],
    tk_rp_time: ["Time", "الوقت"], tk_rp_speed: ["Speed", "السرعة"], tk_kept: ["The path is kept 30 days. The score is kept 180 days.", "يُحفظ المسار 30 يومًا وتُحفظ الدرجة 180 يومًا."],
    tk_no_score: ["Not enough data for a score: fewer than 6 positions or under 2 minutes.", "لا تكفي البيانات للدرجة: أقل من 6 مواقع أو دقيقتين."], tk_sample: ["Sample trip", "رحلة تجريبية"],
    tk_drv_h: ["Drivers · last 7 days", "السائقون · آخر 7 أيام"], tk_trips: ["trips", "رحلات"], tk_avg: ["average", "المتوسط"], tk_attn: ["Needs attention (below 75)", "يحتاج متابعة (أقل من 75)"],
    bd_excellent: ["Excellent", "ممتاز"], bd_good: ["Good", "جيد"], bd_watch: ["Needs follow-up", "يحتاج متابعة"], bd_risk: ["At risk", "خطر"], bd_unknown: ["Not enough data", "لا تكفي البيانات"],
    tk_who_mgr: ["School manager", "مدير المدرسة"], tk_who_adm: ["System administrator", "مدير النظام"],
    tk_mgr_note: ["Only the buses of your school. The Student Affairs agent sees the same board.", "حافلات مدرستك فقط. ووكيل شؤون الطلاب يرى اللوحة نفسها."], tk_mgr_ro: ["Read only: he cannot change the limit or start a trip.", "للقراءة فقط: لا يغيّر الحد ولا يبدأ رحلة."],
    tk_not_run: ["Not running", "لا تعمل الآن"], tk_adm_h: ["All schools", "كل المدارس"], tk_buses: ["buses", "حافلات"], tk_on_road: ["on the road", "على الطريق"],
    tk_web: ["Web console · Bus tracking tab", "لوحة الويب · تبويب تتبع الباصات"], tk_adm_note: ["The administrator opens any school and sees what its transport manager sees.", "يفتح المدير أي مدرسة فيرى ما يراه مدير نقلها."],
    tk_rules: ["What costs points", "ما الذي يخصم نقاطًا"],
    tk_r1: ["Over the limit: −3 up to 10 km/h over, −8 up to 25 over, −15 beyond", "فوق الحد: −3 حتى 10 كم/س فوقه، −8 حتى 25، −15 فيما فوق ذلك"],
    tk_r2: ["Sudden change of speed (35 km/h or more at 1.8 m/s² or more): −4 each", "تغيّر مفاجئ في السرعة (35 كم/س فأكثر بمعدل 1.8 م/ث² فأكثر): −4 لكل مرة"],
    tk_r3: ["Long stop (5 minutes or more) away from every stop: −5. At a stop: free.", "توقف طويل (5 دقائق فأكثر) بعيدًا عن المحطات: −5، وعند المحطة: بلا خصم."],
    tk_foot: ["Sample data. The score is 100 minus what each finding costs. A sudden slow-down is a flag for a person to look at, never proof: the phone sends a position about every 10 seconds and its motion sensor is not used.", "بيانات تجريبية. الدرجة هي 100 ناقص ما تكلفه كل ملاحظة. التباطؤ المفاجئ علامة ليراجعها إنسان وليس دليلًا: يرسل الهاتف موقعًا كل 10 ثوانٍ تقريبًا ولا يُستخدم حسّاس الحركة."]
  });

  var STEP = 11, MOVES = 13, STOPS = [4, 9, 12], LIMIT = 80, BASE = 7 * 3600 + 10 * 60, MAXTICKS = 24;
  var ROUTE = [[24, 142], [58, 122], [92, 130], [126, 98], [158, 106], [190, 72], [216, 86], [246, 54], [270, 42], [278, 26]];
  var S;

  function mk() { return { started: false, closed: false, ticks: [], tab: "live", rp: 0, who: "mgr", done: {} }; }
  function rep(s, o) { return s.replace(/\{(\w+)\}/g, function (m, k) { return o[k] === undefined ? m : o[k]; }); }
  function clockOf(sec) { var s = BASE + sec, h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60; return ("0" + h).slice(-2) + ":" + ("0" + m).slice(-2) + ":" + ("0" + r).slice(-2); }
  function span(sec) { var m = Math.floor(sec / 60), r = sec % 60; return (m ? m + " " + t("tk_min") + " " : "") + (r || !m ? r + " " + t("tk_sec") : ""); }
  function along(f) {
    var i, tot = 0, seg = [], d, want, x, y;
    for (i = 1; i < ROUTE.length; i++) { d = Math.sqrt(Math.pow(ROUTE[i][0] - ROUTE[i - 1][0], 2) + Math.pow(ROUTE[i][1] - ROUTE[i - 1][1], 2)); seg.push(d); tot += d; }
    want = Math.max(0, Math.min(1, f)) * tot;
    for (i = 0; i < seg.length; i++) {
      if (want <= seg[i] || i === seg.length - 1) { d = seg[i] ? Math.min(1, want / seg[i]) : 0; x = ROUTE[i][0] + (ROUTE[i + 1][0] - ROUTE[i][0]) * d; y = ROUTE[i][1] + (ROUTE[i + 1][1] - ROUTE[i][1]) * d; return { x: x, y: y }; }
      want -= seg[i];
    }
    return { x: ROUTE[0][0], y: ROUTE[0][1] };
  }
  function movedTo(ticks, i) { var n = 0, k; for (k = 0; k <= i && k < ticks.length; k++) if (ticks[k].sp > 3) n++; return n; }
  function posAt(ticks, i) { return along(movedTo(ticks, i) / MOVES); }
  function timesOf(ticks) { var at = [0], i; for (i = 1; i < ticks.length; i++) at.push(at[i - 1] + (ticks[i].dur || STEP)); return at; }

  /* The same rules as the platform (lib/bus-safety.ts), on the sample ticks. */
  function analyse(ticks) {
    var at = timesOf(ticks), ev = [], i, j, peak, over, sev, drop, dt, m, n, ep = null, cost = { over: 0, sudden: 0, stops: 0 }, c = { over: 0, sudden: 0, bad: 0 }, score = null;
    function endEp(last) {
      if (!ep) return;
      over = ep.peak - LIMIT; sev = over > 25 ? "severe" : over > 10 ? "moderate" : "minor";
      if (last > ep.i0 || over >= 25) { ev.push({ k: "over", i: ep.i0, i1: last, peak: ep.peak, sev: sev, sec: (last - ep.i0) * STEP, at: at[ep.i0], cost: sev === "severe" ? 15 : sev === "moderate" ? 8 : 3 }); c.over++; cost.over += ev[ev.length - 1].cost; }
      ep = null;
    }
    for (i = 0; i < ticks.length; i++) {
      if (ticks[i].sp > LIMIT) { if (!ep) ep = { i0: i, peak: ticks[i].sp }; else ep.peak = Math.max(ep.peak, ticks[i].sp); if (i === ticks.length - 1) endEp(i); }
      else { endEp(i - 1); }
      if (i > 0) {
        drop = ticks[i - 1].sp - ticks[i].sp; dt = at[i] - at[i - 1];
        if (!ticks[i].stop && dt <= 20 && Math.abs(drop) >= 35 && Math.abs(drop) / 3.6 / dt >= 1.8) { ev.push({ k: "brake", i: i, from: ticks[i - 1].sp, to: ticks[i].sp, sec: dt, at: at[i], cost: 4 }); c.sudden++; cost.sudden += 4; }
      }
      if (ticks[i].stop) {
        m = movedTo(ticks, i); n = STOPS.indexOf(m);
        if (n >= 0) ev.push({ k: "stopok", i: i, n: n + 1, sec: ticks[i].dur, at: at[i], cost: 0 });
        else { ev.push({ k: "stopbad", i: i, sec: ticks[i].dur, at: at[i], cost: 5 }); c.bad++; cost.stops += 5; }
      }
    }
    ev.sort(function (a, b) { return a.i - b.i; });
    for (j = 0; j < ev.length; j++) ev[j].j = j;
    var tracked = ticks.length ? at[ticks.length - 1] : 0;
    if (ticks.length >= 6 && tracked >= 120) score = Math.max(0, 100 - Math.min(50, cost.over) - Math.min(30, cost.sudden) - Math.min(15, cost.stops));
    peak = 0; for (i = 0; i < ticks.length; i++) peak = Math.max(peak, ticks[i].sp);
    return { ev: ev, at: at, score: score, band: bandOf(score), tracked: tracked, max: peak, count: c };
  }
  function bandOf(s) { return s === null ? "unknown" : s >= 90 ? "excellent" : s >= 75 ? "good" : s >= 60 ? "watch" : "risk"; }
  function chip(txt, cls) { return '<span class="chip' + (cls ? " " + cls : "") + '" style="white-space:nowrap;flex:none">' + txt + "</span>"; }
  function badge(score, band) { return chip((score === null ? "" : score + " · ") + t("bd_" + band), band === "excellent" || band === "good" ? "" : band === "watch" ? "a" : band === "unknown" ? "a" : "b"); }

  function evText(e) {
    if (e.k === "over") return rep(t("ev_over"), { p: e.peak, s: span(e.sec) }) + " · " + t("sv_" + e.sev);
    if (e.k === "brake") return rep(t("ev_brake"), { a: e.from, b: e.to, s: span(e.sec) });
    if (e.k === "stopbad") return rep(t("ev_stop_bad"), { m: span(e.sec) });
    return rep(t("ev_stop_ok"), { n: e.n, m: span(e.sec) });
  }
  function evRow(e, active, jump) {
    var bad = e.k !== "stopok", h = '<div class="chk' + (bad ? " no" : "") + '"' + (jump ? ' data-a="jump" data-v="' + e.i + '" style="cursor:pointer' + (active ? ";outline:2px solid #F2A33A" : "") + '"' : "") + '><span class="dot">' + (bad ? "!" : "✓") + "</span><div><b>" + esc(evText(e)) + "</b><small>" + clockOf(e.at) + " · " + (e.cost ? rep(t("tk_cost"), { n: e.cost }) : t("tk_free")) + "</small></div></div>";
    return h;
  }

  function mapSvg(S, o) {
    var W = 300, H = 170, s = "", i, f, p, last = o.upto, A = o.A, q, done = movedTo(S.ticks, last) / MOVES, pts = [], bp;
    s += '<rect x="0" y="0" width="' + W + '" height="' + H + '" rx="12" fill="#E8EFE6"/><path d="M0 118 C80 100 120 150 210 120 S290 80 300 90" stroke="#D2DCD0" stroke-width="10" fill="none"/>';
    s += '<polyline points="' + ROUTE.map(function (r) { return r[0] + "," + r[1]; }).join(" ") + '" fill="none" stroke="#9DB5A8" stroke-width="3" stroke-dasharray="6 4" stroke-linecap="round" stroke-linejoin="round"/>';
    for (i = 0; i <= 40; i++) { f = (i / 40) * done; q = along(f); pts.push(q.x.toFixed(1) + "," + q.y.toFixed(1)); }
    if (S.ticks.length) s += '<polyline points="' + pts.join(" ") + '" fill="none" stroke="#0E6B50" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>';
    STOPS.forEach(function (m, k) { p = along(m / MOVES); s += '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="7" fill="#fff" stroke="#0B3A2C" stroke-width="2"/><text x="' + p.x.toFixed(1) + '" y="' + (p.y + 3.5).toFixed(1) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#0B3A2C">' + (k + 1) + "</text>"; });
    p = along(1); s += '<circle cx="' + p.x + '" cy="' + p.y + '" r="9" fill="#0B3A2C" stroke="#0B3A2C" stroke-width="2"/><text x="' + p.x + '" y="' + (p.y + 4) + '" text-anchor="middle" font-size="10" font-weight="700" fill="#fff">S</text>';
    if (o.marks) A.ev.forEach(function (e) {
      if (e.k === "stopok" || e.i > last) return;
      var at = posAt(S.ticks, e.i), col = e.k === "stopbad" ? "#F2A33A" : "#C4452D";
      s += '<g><circle cx="' + at.x.toFixed(1) + '" cy="' + (at.y - 16).toFixed(1) + '" r="8" fill="' + col + '" stroke="#fff" stroke-width="2"/><text x="' + at.x.toFixed(1) + '" y="' + (at.y - 12.5).toFixed(1) + '" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">!</text></g>';
    });
    if (S.ticks.length && o.bus) { bp = posAt(S.ticks, last); s += '<g transform="translate(' + (bp.x - 13).toFixed(1) + "," + (bp.y - 9).toFixed(1) + ')"><rect width="26" height="18" rx="5" fill="#F2A33A" stroke="#14231C" stroke-width="1.5"/><rect x="4" y="4" width="7" height="6" rx="1.5" fill="#fff"/><rect x="14" y="4" width="7" height="6" rx="1.5" fill="#fff"/></g>'; }
    return '<svg class="map" viewBox="0 0 ' + W + " " + H + '" width="100%" role="img" aria-label="' + esc(t("tk_bus3")) + '">' + s + "</svg>";
  }

  var SAMPLE = [
    { when: "tk_yday", bus: "tk_bus3", who: "tk_saad", score: 90 },
    { when: "tk_yday", bus: "tk_bus5", who: "tk_fahd", score: 94 }
  ];
  function drivers(A) {
    var list = [{ k: "tk_saad", n: 2, sum: 90 + 86 }, { k: "tk_fahd", n: 6, sum: 94 * 6 }, { k: "tk_khaled", n: 5, sum: 58 * 5 }];
    if (S.closed && A.score !== null) { list[0].n++; list[0].sum += A.score; }
    return list.map(function (d) { return { k: d.k, n: d.n, avg: Math.round(d.sum / d.n) }; }).sort(function (a, b) { return b.avg - a.avg; });
  }

  function tabs(cur) {
    return '<div class="opts" style="margin:4px 0 8px">' + ["live", "hist", "drv"].map(function (k) { return '<button class="btn sm' + (cur === k ? " on" : "") + '" data-a="tab" data-v="' + k + '">' + t("tk_tab_" + k) + "</button>"; }).join("") + "</div>";
  }
  function dScreen(A) {
    var sp = S.ticks.length ? S.ticks[S.ticks.length - 1].sp : 0, over = sp > LIMIT, h = sb() + '<div class="pad"><h4>' + t("tk_bus3") + "</h4>";
    if (!S.started) return h + '<p class="hint">' + t("tk_idle") + '</p><button class="btn pri" data-a="start">' + t("tk_start") + '</button><p class="hint">' + t("tk_self") + "</p></div>";
    h += '<div class="row" style="align-items:center"><div><b style="font-size:34px;line-height:1;' + (over ? "color:#C4452D" : "") + '">' + (S.closed ? "0" : sp) + "</b> <small>" + t("tk_kmh") + "</small></div>" + chip(t("tk_limit") + " " + LIMIT, over && !S.closed ? "b" : "") + "</div>";
    h += '<div class="row"><span class="hint">' + S.ticks.length + " " + t("tk_sent") + "</span>" + chip(S.closed ? "✓" : "●", S.closed ? "" : "a") + "</div>";
    if (S.closed) return h + '<p class="hint">' + t("tk_closed_n") + "</p></div>";
    return h + '<button class="btn pri" data-a="close">' + t("tk_close") + '</button><p class="hint">' + t("tk_self") + "</p></div>";
  }
  function liveCard(A) {
    var sp = S.ticks.length ? S.ticks[S.ticks.length - 1].sp : 0, h = chip(sp + " " + t("tk_kmh"), sp > LIMIT ? "b" : "");
    var run = S.started && !S.closed;
    return '<div class="chk" style="justify-content:space-between"><div><b>' + t("tk_bus3") + "</b><small>" + t("tk_driver_l") + ": " + t("tk_saad") + " · " + (run ? S.ticks.length + " " + t("tk_sent") : t("tk_not_run")) + "</small></div>" + (run ? h : chip(t("tk_not_run"), "a")) + "</div>";
  }
  function liveBody(A, forOp) {
    var h = "", run = S.started && !S.closed, sc;
    if (run) {
      h += liveCard(A) + mapSvg(S, { upto: S.ticks.length - 1, A: A, marks: true, bus: true });
      sc = A.score === null ? 100 - Math.min(50, A.ev.reduce(function (n, e) { return n + (e.k === "over" ? e.cost : 0); }, 0)) - Math.min(30, A.ev.reduce(function (n, e) { return n + (e.k === "brake" ? e.cost : 0); }, 0)) - Math.min(15, A.ev.reduce(function (n, e) { return n + (e.k === "stopbad" ? e.cost : 0); }, 0)) : A.score;
      h += '<div class="row"><span class="hint">' + t("tk_so_far") + "</span>" + badge(sc, bandOf(sc)) + "</div>";
      h += "<b style=\"font-size:13px\">" + t("tk_findings") + "</b>";
      h += A.ev.length ? A.ev.map(function (e) { return evRow(e, false, false); }).join("") : '<p class="hint">' + t("tk_none") + "</p>";
    } else h += '<p class="hint">' + (S.closed ? t("tk_closed_n") : t("tk_no_trip")) + "</p>";
    if (forOp) h += '<div class="row"><span class="hint">' + t("tk_set_limit") + "</span>" + chip(String(LIMIT) + " " + t("tk_kmh")) + '</div><p class="hint">' + t("tk_limit_note") + "</p>";
    return h;
  }
  function histBody(A) {
    var h = '<b style="font-size:13px">' + t("tk_hist_h") + "</b>";
    if (S.started) h += '<div class="chk" style="justify-content:space-between"><div><b>' + t("tk_today") + " · " + t("tk_bus3") + "</b><small>" + t("tk_saad") + "</small></div>" + (S.closed ? badge(A.score, A.band) : chip(t("tk_running"), "a")) + "</div>";
    SAMPLE.forEach(function (r) { h += '<div class="chk" style="justify-content:space-between"><div><b>' + t(r.when) + " · " + t(r.bus) + "</b><small>" + t(r.who) + " · " + t("tk_sample") + "</small></div>" + badge(r.score, bandOf(r.score)) + "</div>"; });
    if (S.closed) {
      if (A.score === null) h += '<p class="hint">' + t("tk_no_score") + "</p>";
      h += '<button class="btn amb" data-a="rp" data-v="open">' + t("tk_replay") + "</button>";
      if (S.replay) {
        h += mapSvg(S, { upto: S.rp, A: A, marks: true, bus: true });
        h += '<div class="opts"><button class="btn sm" data-a="rp" data-v="-1">' + (Sim.lang === "ar" ? "▶" : "◀") + '</button><button class="btn sm" data-a="rp" data-v="+1">' + (Sim.lang === "ar" ? "◀" : "▶") + '</button><button class="btn sm" data-a="rp" data-v="end">' + "⏭" + "</button></div>";
        h += '<div class="row"><span class="hint">' + t("tk_rp_time") + " " + clockOf(A.at[S.rp]) + "</span>" + chip(t("tk_rp_speed") + " " + S.ticks[S.rp].sp + " " + t("tk_kmh")) + "</div>";
        h += A.ev.map(function (x) { return evRow(x, x.i === S.rp, true); }).join("");
        h += '<p class="hint">' + t("tk_kept") + "</p>";
      }
    }
    return h;
  }
  function drvBody(A) {
    var h = '<b style="font-size:13px">' + t("tk_drv_h") + "</b>";
    drivers(A).forEach(function (d) { h += '<div class="chk" style="justify-content:space-between"><div><b>' + t(d.k) + "</b><small>" + d.n + " " + t("tk_trips") + " · " + t("tk_avg") + " " + d.avg + "</small></div>" + badge(d.avg, bandOf(d.avg)) + "</div>"; });
    return h;
  }
  function oScreen(A) { return sb() + '<div class="pad"><h4>' + t("tk_school_a") + "</h4>" + tabs(S.tab) + (S.tab === "live" ? liveBody(A, true) : S.tab === "hist" ? histBody(A) : drvBody(A)) + "</div>"; }
  function vScreen(A) {
    var h = sb() + '<div class="pad"><div class="opts" style="margin:0 0 8px"><button class="btn sm' + (S.who === "mgr" ? " on" : "") + '" data-a="who" data-v="mgr">' + t("tk_who_mgr") + '</button><button class="btn sm' + (S.who === "adm" ? " on" : "") + '" data-a="who" data-v="adm">' + t("tk_who_adm") + "</button></div>";
    var run = S.started && !S.closed, sc, rows, att;
    if (S.who === "mgr") {
      h += "<h4>" + t("tk_school_a") + '</h4><p class="hint">' + t("tk_mgr_note") + "</p>" + liveCard(A);
      if (S.closed) h += '<div class="row"><span class="hint">' + t("tk_today") + "</span>" + badge(A.score, A.band) + "</div>";
      if (run) h += mapSvg(S, { upto: S.ticks.length - 1, A: A, marks: false, bus: true });
      h += '<div class="chk" style="justify-content:space-between"><div><b>' + t("tk_bus5") + "</b><small>" + t("tk_fahd") + "</small></div>" + chip(t("tk_not_run"), "a") + "</div>";
      h += '<p class="hint">' + t("tk_mgr_ro") + "</p>";
    } else {
      h += "<h4>" + t("tk_adm_h") + '</h4><p class="hint">' + t("tk_web") + "</p>";
      h += '<div class="chk" style="justify-content:space-between"><div><b>' + t("tk_school_a") + "</b><small>2 " + t("tk_buses") + " · " + (run ? 1 : 0) + " " + t("tk_on_road") + "</small></div>" + (S.closed ? badge(A.score, A.band) : chip("—", "a")) + "</div>";
      h += '<div class="chk" style="justify-content:space-between"><div><b>' + t("tk_school_b") + "</b><small>1 " + t("tk_buses") + " · 1 " + t("tk_on_road") + "</small></div>" + badge(58, "risk") + "</div>";
      att = drivers(A).filter(function (d) { return d.avg < 75; });
      h += '<b style="font-size:13px">' + t("tk_attn") + "</b>";
      h += att.length ? att.map(function (d) { return '<div class="chk no"><span class="dot">!</span><div><b>' + t(d.k) + "</b><small>" + t(d.k === "tk_khaled" ? "tk_school_b" : "tk_school_a") + " · " + t("tk_avg") + " " + d.avg + "</small></div></div>"; }).join("") : '<p class="hint">' + t("tk_none") + "</p>";
      h += '<p class="hint">' + t("tk_adm_note") + "</p>";
    }
    return h + "</div>";
  }

  function add(sp, extra) { var o = { sp: sp, dur: STEP }, k; if (extra) for (k in extra) o[k] = extra[k]; S.ticks.push(o); }
  function room() { return S.started && !S.closed && S.ticks.length < MAXTICKS; }
  var act = {
    start: function () { if (S.started) return; S.started = true; add(0); S.done[1] = S.done[2] = true; },
    drive: function () { if (!room() || movedTo(S.ticks, S.ticks.length - 1) >= MOVES) return; var prev = S.ticks[S.ticks.length - 1].sp; add(prev > 80 ? 66 : [60, 64, 68][S.ticks.length % 3]); },
    speed: function () { if (!room() || S.ticks.length + 2 > MAXTICKS) return; add(92); add(96); },
    brake: function () { if (!room()) return; add(4); },
    stop: function () { if (!room()) return; add(0, { dur: 330, stop: true }); },
    close: function () { if (!S.started || S.closed) return; S.closed = true; S.done[6] = S.done[8] = true; },
    tab: function (v) { S.tab = v; },
    who: function (v) { S.who = v; if (v === "adm") S.done[9] = true; },
    rp: function (v) {
      var n = S.ticks.length - 1;
      if (v === "open") { S.replay = true; S.rp = 0; S.done[7] = true; return; }
      if (v === "end") S.rp = n; else S.rp = Math.max(0, Math.min(n, S.rp + (v === "+1" ? 1 : -1)));
    },
    jump: function (v) { S.rp = Math.max(0, Math.min(S.ticks.length - 1, Number(v) || 0)); }
  };
  function refresh(A) {
    if (A.ev.some(function (e) { return e.k === "over"; })) S.done[3] = true;
    if (A.ev.some(function (e) { return e.k === "brake"; })) S.done[4] = true;
    if (A.ev.some(function (e) { return e.k === "stopbad" || e.k === "stopok"; })) S.done[5] = true;
  }

  Sim.mod("track", {
    init: function () { return mk(); },
    view: function (h) {
      S = h.S;
      var A = analyse(S.ticks), n = S.ticks.length ? S.ticks[S.ticks.length - 1].sp : 0;
      refresh(A);
      var mv = movedTo(S.ticks, S.ticks.length - 1), can = room(), brakeOk = can && n >= 75;
      var ctl = Sim.ctl('<button class="btn" data-a="drive"' + (can && mv < MOVES ? "" : " disabled") + ">" + t("tc_drive") + '</button><button class="btn" data-a="speed"' + (can && S.ticks.length + 2 <= MAXTICKS ? "" : " disabled") + ">" + t("tc_speed") + '</button><button class="btn" data-a="brake"' + (brakeOk ? "" : " disabled") + ">" + t("tc_brake") + '</button><button class="btn" data-a="stop"' + (can ? "" : " disabled") + ">" + t("tc_stop") + "</button>");
      var rules = '<div class="card" style="margin-top:14px"><h3>' + t("tk_rules") + '</h3><ol class="how"><li>' + t("tk_r1") + "</li><li>" + t("tk_r2") + "</li><li>" + t("tk_r3") + "</li></ol></div>";
      return Sim.head("tk_h", "tk_sub") + Sim.steps(S.done, 9, "tt") + '<div class="phones">' + Sim.phone(t("tk_driver"), dScreen(A)) + Sim.phone(t("tk_op"), oScreen(A)) + Sim.phone(t("tk_viewer"), vScreen(A)) + "</div>" + ctl + rules + '<p class="note">' + t("tk_foot") + "</p>";
    },
    act: function (h, a, v) { S = h.S; if (act[a]) act[a](v); },
    demo: function () {
      var f = function (fn) { return function (h) { S = h.S; fn(); }; };
      return [f(act.start), f(act.drive), f(act.drive), f(act.drive), f(act.drive), f(act.stop), f(act.drive), f(act.speed), f(act.brake), f(act.stop),
        f(act.drive), f(act.drive), f(act.drive), f(act.drive), f(act.drive), f(function () { act.tab("hist"); }), f(act.close), f(function () { act.rp("open"); act.jump(9); }),
        f(function () { act.tab("drv"); }), f(function () { act.who("adm"); }), f(function () { act.who("mgr"); })];
    }
  });
})();
