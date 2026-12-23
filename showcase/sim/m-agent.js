(function () {
  "use strict";
  var Sim = window.Sim, t = Sim.t, nm = Sim.nm, sb = Sim.sb, esc = Sim.esc, sar = Sim.sar;
  Sim.D({
    ag_h: ["A Student Affairs agent's day", "يوم وكيل شؤون الطلاب"],
    ag_sub: ["Work the agent phone and the parent phone of one student, Faisal R., through twelve steps: the round, the smart alert, the absence excuse, leave, a complaint and an activity approval. Or press Play full demo.", "اعمل على هاتف الوكيل وهاتف ولي أمر طالب واحد هو فيصل ر. عبر اثنتي عشرة خطوة: الجولة والتنبيه الذكي وعذر الغياب والاستئذان والشكوى وموافقة نشاط. أو اضغط تشغيل العرض كاملًا."],
    as1: ["Agent opens the class round from today's desk", "الوكيل يفتح جولة الفصل من «وش عندي اليوم؟»"], as2: ["Marks present, absent and late, then closes the round", "يرصد الحاضر والغائب والمتأخر ثم يغلق الجولة"],
    as3: ["The system flags a third absence in a row", "النظام ينبّه إلى الغياب الثالث على التوالي"], as4: ["Agent opens the WhatsApp notice and logs «I sent it»", "الوكيل يفتح رسالة واتساب ويسجّل «أرسلتها»"],
    as5: ["Parent sends an absence excuse", "ولي الأمر يرسل عذر غياب"], as6: ["Agent reads it: «Reviewed». Attendance is unchanged", "الوكيل يقرؤه فيصير «تمت المراجعة» والحضور لا يتغير"],
    as7: ["Parent asks to leave early, between 08:00 and 12:30", "ولي الأمر يطلب استئذانًا بين 08:00 و12:30"], as8: ["Agent answers; approval does not mark attendance", "الوكيل يرد، والموافقة لا تسجّل حضورًا"],
    as9: ["Parent sends a complaint", "ولي الأمر يرسل شكوى"], as10: ["Agent investigates and replies; the ticket is closed", "الوكيل يحقق ويرد وتُغلق التذكرة"],
    as11: ["Agent sends an activity with its price", "الوكيل يرسل نشاطًا بسعره"], as12: ["Parent approves or declines with a reason", "ولي الأمر يوافق أو يعتذر بسبب"],
    ag_agent: ["Student Affairs agent app", "تطبيق وكيل شؤون الطلاب"], ag_parent: ["Parent app", "تطبيق ولي الأمر"],
    ag_desk: ["What do I have today?", "وش عندي اليوم؟"], ag_round: ["Class round · 5-B", "جولة الفصل · 5/ب"], ag_alerts: ["Repeated absence", "الغياب المتكرر"], ag_excuses: ["Absence excuses", "أعذار الغياب"], ag_leaves: ["Leave requests", "طلبات الاستئذان"], ag_cases: ["Complaints", "الشكاوى"], ag_trips: ["Activity approvals", "موافقات الأنشطة"],
    ag_p: ["Present", "حاضر"], ag_a: ["Absent", "غائب"], ag_l: ["Late", "متأخر"], ag_close: ["Close the round", "إغلاق الجولة"], ag_mark_all: ["Mark every student first.", "ارصد كل الطلاب أولًا."], ag_closed: ["Round closed", "أُغلقت الجولة"],
    ag_alert_txt: ["absent 3 school days in a row", "غائب 3 أيام دراسية متتالية"], ag_alert_rule: ["A follow-up opens at 3 school days in a row, or 10 in total.", "تفتح المتابعة عند 3 أيام دراسية متتالية أو 10 أيام متراكمة."], ag_no_alert: ["No repeated absence today.", "لا غياب متكرر اليوم."],
    ag_wa: ["WhatsApp notice", "رسالة واتساب"], ag_wa_open: ["Open WhatsApp", "فتح واتساب"], ag_wa_sent: ["I sent it", "أرسلتها"], ag_wa_note: ["WhatsApp opens with the text ready; the agent sends it himself. «I sent it» records the contact.", "يفتح واتساب والنص جاهز، والوكيل يرسله بنفسه. «أرسلتها» تسجّل التواصل."], ag_logged: ["Contact logged", "سُجّل التواصل"],
    ag_wa_msg: ["Parent of Faisal R., peace be upon you. Al-Noor School. The student has been absent 3 days; the last absence was today. Please contact the school.", "ولي أمر الطالب فيصل ر.، السلام عليكم. مدرسة النور. بلغ غياب الطالب 3 أيام، وآخر غياب اليوم. نأمل التواصل مع المدرسة."],
    ag_today: ["Today", "اليوم"], ag_past: ["Past", "السابقة"], ag_none: ["Nothing here.", "لا شيء هنا."], ag_review: ["Under review", "قيد المراجعة"], ag_reviewed: ["Reviewed", "تمت المراجعة"], ag_ex_note: ["Opening it marks it «Reviewed». There is no accept or decline, and the attendance record does not change.", "فتحه يجعله «تمت المراجعة». لا قبول ولا رفض، وسجل الحضور لا يتغير."], ag_att: ["Attendance today", "الحضور اليوم"],
    ag_approve: ["Approve", "موافقة"], ag_decline: ["Decline", "عدم الموافقة"], ag_lv_note: ["Approval does not mark attendance or an exit by itself.", "الموافقة لا تسجّل حضورًا ولا خروجًا بحد ذاتها."], ag_leave_at: ["Leaving at", "وقت الخروج"],
    ag_investigate: ["Start investigating", "بدء التحقيق"], ag_note: ["Add a private note", "إضافة ملاحظة خاصة"], ag_note_done: ["Private note saved: the parent never sees it.", "حُفظت ملاحظة خاصة: لا يراها ولي الأمر."], ag_reply: ["Send reply", "إرسال الرد"], ag_close_t: ["Close the ticket", "إغلاق التذكرة"], ag_reply_txt: ["We spoke to the students and the class teacher, and the matter is handled. Please tell us if it happens again.", "تحدثنا مع الطلاب ومعلم الفصل وعولجت المسألة. أخبرونا إن تكرر."],
    ag_trip_t: ["Science museum trip", "رحلة إلى متحف العلوم"], ag_price: ["Price", "السعر"], ag_send_trip: ["Send to parents", "إرسال إلى أولياء الأمور"], ag_answers: ["Answers", "الإجابات"], ag_waiting_ans: ["Waiting for the parent", "بانتظار ولي الأمر"], ag_remind: ["The platform reminds parents once a day.", "تذكّر المنصة أولياء الأمور مرة في اليوم."],
    pa_child: ["Faisal R. · Grade 5-B · Al-Noor School", "فيصل ر. · الصف الخامس / ب · مدرسة النور"], pa_notice: ["Message from the school", "رسالة من المدرسة"],
    pa_excuse: ["Submit an absence excuse", "تقديم عذر غياب"], pa_leave: ["Leave request", "طلب استئذان"], pa_complaint: ["Complaint", "شكوى"], pa_acts: ["Activities", "الأنشطة"],
    pa_kind: ["Kind of absence", "نوع الغياب"], k_hospital: ["Hospital or clinic appointment", "موعد في المستشفى أو العيادة"], k_sick: ["Sick leave", "إجازة مرضية"], k_travel: ["Travel", "سفر"], k_family: ["Family matter", "ظرف عائلي"], k_other: ["Another reason", "سبب آخر"],
    pa_dates: ["Start and end date", "تاريخ البداية والنهاية"], pa_today_d: ["Wed 23 Dec 2026 · 14/07/1448 هـ", "الأربعاء 23 ديسمبر 2026 · 1448/07/14 هـ"], pa_attach: ["Attach the report (PDF or JPG, up to 2 MB)", "إرفاق التقرير (PDF أو JPG حتى 2 ميغابايت)"], pa_file: ["report.pdf · 0.4 MB", "report.pdf · 0.4 ميغابايت"], pa_save: ["Save", "حفظ"], pa_sent_ex: ["Under review", "قيد المراجعة"],
    pa_time: ["Leaving time", "وقت الخروج"], pa_time_bad: ["The leaving time must be between 08:00 and 12:30.", "وقت الخروج يجب أن يكون بين 08:00 و12:30."], pa_send: ["Send", "إرسال"], pa_lv_reason: ["Dentist appointment", "موعد عند طبيب الأسنان"], pa_wait: ["Waiting for a reply", "بانتظار الرد"], pa_approved: ["Approved", "تمت الموافقة"], pa_declined: ["Declined", "لم تتم الموافقة"],
    pa_ck: ["What happened?", "ماذا حدث؟"], c_hit: ["Was hit", "اعتداء بالضرب"], c_verbal: ["Bad words or verbal abuse", "ألفاظ سيئة أو إساءة لفظية"], c_bullying: ["Bullying or repeated harassment", "تنمر أو مضايقة متكررة"], c_property: ["Belongings taken or damaged", "أخذ أو إتلاف أغراضه"], c_safety: ["A safety worry", "قلق على السلامة"], c_other: ["Another complaint", "شكوى أخرى"],
    pa_details: ["Details (at least 10 characters)", "التفاصيل (10 أحرف على الأقل)"], pa_details_txt: ["Another student keeps taking his lunch box at break.", "طالب آخر يأخذ علبة غدائه كل فسحة."], cs_open: ["Waiting for the school", "بانتظار المدرسة"], cs_investigating: ["Being investigated", "قيد التحقيق"], cs_answered: ["Answered", "تم الرد"], cs_closed: ["Closed", "مغلقة"],
    pa_approve: ["Approve", "أوافق"], pa_decline: ["Decline", "أعتذر"], pa_reason: ["Reason for declining", "سبب الاعتذار"], pa_reason_txt: ["We are travelling that day.", "سنكون مسافرين ذلك اليوم."], pa_you_approved: ["You approved", "وافقت"], pa_you_declined: ["You declined", "اعتذرت"], pa_none: ["Nothing yet.", "لا شيء بعد."],
    ag_note_foot: ["Built in the real platform: the round, the repeated-absence follow-up, the WhatsApp notice, absence excuses (six steps like Madrasati), leave requests, complaints and activity approvals. Names, dates and texts here are samples.", "مبنية في المنصة الفعلية: الجولة، ومتابعة الغياب المتكرر، ورسالة واتساب، وأعذار الغياب (ست خطوات كما في «مدرستي»)، والاستئذان، والشكاوى، وموافقات الأنشطة. الأسماء والتواريخ والنصوص هنا عينات."]
  });
  var KINDS = ["hospital", "sick", "travel", "family", "other"], CKINDS = ["hit", "verbal", "bullying", "property", "safety", "other"];
  var S;
  function mk() {
    var n = function (en, ar) { return { en: en, ar: ar }; };
    return { as: "desk", ps: "home", done: {}, closed: false, wa: false, waOpened: false, logged: false, notice: false,
      roster: [{ id: "r1", n: n("Faisal R.", "فيصل ر."), prev: 2, m: null }, { id: "r2", n: n("Layan A.", "لجين أ."), prev: 0, m: null }, { id: "r3", n: n("Omar A.", "عمر أ."), prev: 1, m: null }, { id: "r4", n: n("Sara K.", "سارة ك."), prev: 0, m: null }, { id: "r5", n: n("Khalid M.", "خالد م."), prev: 0, m: null }, { id: "r6", n: n("Noura S.", "نورة س."), prev: 0, m: null }],
      ex: { kind: "sick", file: false, reason: "" }, excuse: null, exOpen: false,
      lvTime: "10:30", lvErr: false, leave: null, lvOpen: false,
      ck: "property", cdetails: "", comp: null, cOpen: false, cnote: false,
      trip: null, tripPrice: 25, tripAns: null, declineOpen: false };
  }
  function absent() { return S.roster.filter(function (r) { return r.m === "a"; }); }
  function alerts() { return S.closed ? S.roster.filter(function (r) { return r.m === "a" && r.prev + 1 >= 3; }) : []; }
  var act = {
    go: function (v) { S.as = v; if (v === "round") S.done[1] = 1; },
    mark: function (v) { var p = v.split(":"), r = S.roster.filter(function (x) { return x.id === p[0]; })[0]; if (!S.closed) r.m = p[1]; },
    close: function () {
      if (!S.roster.every(function (r) { return r.m; })) return;
      S.closed = true; S.done[2] = 1; if (alerts().length) S.done[3] = 1; S.as = alerts().length ? "alerts" : "desk";
    },
    wa: function () { S.as = "wa"; },
    waopen: function () { S.waOpened = true; },
    wasent: function () { if (!S.waOpened) return; S.logged = true; S.notice = true; S.done[4] = 1; S.as = "alerts"; },
    exopen: function () { S.excuse.status = "rev"; S.exOpen = true; S.done[6] = 1; },
    exclose: function () { S.exOpen = false; },
    lvyes: function () { S.leave.status = "ok"; S.done[8] = 1; },
    lvno: function () { S.leave.status = "no"; S.done[8] = 1; },
    cinv: function () { S.comp.status = "investigating"; },
    cnote: function () { S.cnote = true; },
    creply: function () { if (S.comp.status === "open") S.comp.status = "investigating"; S.comp.reply = true; S.comp.status = "answered"; },
    cclose: function () { if (S.comp.status === "answered") { S.comp.status = "closed"; S.done[10] = 1; } },
    tprice: function (v) { if (!S.trip) S.tripPrice = Math.max(0, Math.min(5000, S.tripPrice + Number(v))); },
    tsend: function () { S.trip = { price: S.tripPrice }; S.done[11] = 1; },
    /* parent side */
    pgo: function (v) { S.ps = v; },
    exkind: function (v) { S.ex.kind = v; }, exfile: function () { S.ex.file = !S.ex.file; },
    exsave: function () { S.excuse = { kind: S.ex.kind, file: S.ex.file, status: "wait" }; S.done[5] = 1; S.ps = "home"; },
    lvtime: function (v) { S.lvTime = v; S.lvErr = false; },
    lvsend: function () { var p = S.lvTime.split(":"), m = Number(p[0]) * 60 + Number(p[1]); if (m < 480 || m >= 750) { S.lvErr = true; return; } S.leave = { time: S.lvTime, status: "wait" }; S.done[7] = 1; S.ps = "home"; },
    ckind: function (v) { S.ck = v; },
    csend: function () { if (String(S.cdetails || "").length < 10) S.cdetails = nm({ en: Sim.I.pa_details_txt[0], ar: Sim.I.pa_details_txt[1] }); S.comp = { kind: S.ck, status: "open", reply: false }; S.done[9] = 1; S.ps = "home"; },
    tyes: function () { S.tripAns = { yes: true }; S.done[12] = 1; },
    tno: function () { S.declineOpen = true; },
    tno2: function () { S.tripAns = { yes: false }; S.declineOpen = false; S.done[12] = 1; }
  };
  var badge = function (n) { return n ? Sim.chip(String(n), "a") : ""; };
  function aScreen() {
    var as = S.as, h = "", back = Sim.back("desk"), cnt;
    if (as === "desk") {
      var exN = S.excuse && S.excuse.status === "wait" ? 1 : 0, lvN = S.leave && S.leave.status === "wait" ? 1 : 0, cN = S.comp && S.comp.status !== "closed" ? 1 : 0, aN = alerts().length - (S.logged ? 1 : 0);
      var row = function (k, label, n) { return '<button class="btn" data-a="go" data-v="' + k + '"><div class="row"><span>' + label + "</span>" + badge(n) + "</div></button>"; };
      return sb() + '<div class="pad"><h4>' + t("ag_desk") + '</h4><div class="card" style="padding:12px"><span class="hint">' + t("ag_att") + '</span><div class="big">' + (S.closed ? absent().length + " " + t("ag_a") : "—") + "</div></div>"
        + row("round", t("ag_round"), S.closed ? 0 : 1) + row("alerts", t("ag_alerts"), Math.max(0, aN)) + row("excuses", t("ag_excuses"), exN) + row("leaves", t("ag_leaves"), lvN) + row("cases", t("ag_cases"), cN) + row("trips", t("ag_trips"), S.trip && !S.tripAns ? 1 : 0) + "</div>";
    }
    if (as === "round") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("ag_round") + "</h4>";
      S.roster.forEach(function (r) {
        h += '<div class="chk" style="justify-content:space-between;flex-wrap:wrap"><span><b>' + nm(r.n) + "</b></span><span class=\"opts\" style=\"gap:4px\">";
        [["p", "✓"], ["a", "✕"], ["l", "⏰"]].forEach(function (b) { h += '<button class="btn sm' + (r.m === b[0] ? " on" : "") + '" data-a="mark" data-v="' + r.id + ":" + b[0] + '" aria-label="' + t("ag_" + b[0]) + '"' + (S.closed ? " disabled" : "") + ">" + b[1] + "</button>"; });
        h += "</span></div>";
      });
      h += '<p class="hint">✓ ' + t("ag_p") + " · ✕ " + t("ag_a") + " · ⏰ " + t("ag_l") + "</p>";
      if (S.closed) h += Sim.chip("✓ " + t("ag_closed")); else h += '<button class="btn pri" data-a="close"' + (S.roster.every(function (r) { return r.m; }) ? "" : " disabled") + ">" + t("ag_close") + "</button>" + (S.roster.every(function (r) { return r.m; }) ? "" : '<p class="hint">' + t("ag_mark_all") + "</p>");
      return h + "</div>";
    }
    if (as === "alerts") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("ag_alerts") + '</h4><p class="hint">' + t("ag_alert_rule") + "</p>";
      var al = alerts();
      if (!al.length) h += '<p class="hint">' + t("ag_no_alert") + "</p>";
      al.forEach(function (r) { h += '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><div class="chk no" style="border:0;padding:0;background:none"><span class="dot">!</span><div><b>' + nm(r.n) + "</b><small>" + t("ag_alert_txt") + '</small></div></div><button class="btn amb" data-a="wa">' + t("ag_wa") + "</button>" + (S.logged ? Sim.chip("✓ " + t("ag_logged")) : "") + "</div>"; });
      return h + "</div>";
    }
    if (as === "wa") {
      return sb() + '<div class="pad">' + Sim.back("alerts") + "<h4>" + t("ag_wa") + '</h4><div class="sheet" style="text-align:start">' + t("ag_wa_msg") + '</div><p class="hint">' + t("ag_wa_note") + '</p><button class="btn' + (S.waOpened ? " on" : " amb") + '" data-a="waopen">' + (S.waOpened ? "✓ " : "") + t("ag_wa_open") + '</button><button class="btn pri" data-a="wasent"' + (S.waOpened ? "" : " disabled") + ">" + t("ag_wa_sent") + "</button></div>";
    }
    if (as === "excuses") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("ag_excuses") + '</h4><div class="opts"><span class="chip">' + t("ag_today") + '</span><span class="chip a">' + t("ag_past") + " 0</span></div>";
      if (!S.excuse) return h + '<p class="hint">' + t("ag_none") + "</p></div>";
      if (!S.exOpen) return h + '<button class="btn" data-a="exopen"><div class="row"><span><b>' + nm({ en: "Faisal R.", ar: "فيصل ر." }) + "</b><br><small class=\"hint\">" + t("k_" + S.excuse.kind) + '</small></span>' + Sim.chip(t(S.excuse.status === "wait" ? "ag_review" : "ag_reviewed"), S.excuse.status === "wait" ? "a" : "") + "</div></button></div>";
      return h + '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:6px"><b>' + nm({ en: "Faisal R.", ar: "فيصل ر." }) + "</b><span>" + t("k_" + S.excuse.kind) + "</span><span class=\"hint\">" + t("pa_today_d") + "</span>" + (S.excuse.file ? Sim.chip("📎 " + t("pa_file")) : "") + Sim.chip("✓ " + t("ag_reviewed")) + '</div><div class="chk"><span class="dot" style="background:var(--bad)">!</span><div><b>' + t("ag_att") + "</b><small>" + t("ag_a") + "</small></div></div><p class=\"hint\">" + t("ag_ex_note") + "</p></div>";
    }
    if (as === "leaves") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("ag_leaves") + "</h4>";
      if (!S.leave) return h + '<p class="hint">' + t("ag_none") + "</p></div>";
      h += '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:6px"><b>' + nm({ en: "Faisal R.", ar: "فيصل ر." }) + "</b><span>" + t("pa_lv_reason") + "</span><span class=\"hint\">" + t("ag_leave_at") + " " + S.leave.time + "</span>";
      if (S.leave.status === "wait") h += '<div class="row"><button class="btn pri" data-a="lvyes" style="flex:1">' + t("ag_approve") + '</button><button class="btn" data-a="lvno" style="flex:1">' + t("ag_decline") + "</button></div>";
      else h += Sim.chip(S.leave.status === "ok" ? t("pa_approved") : t("pa_declined"), S.leave.status === "ok" ? "" : "b") + '<p class="hint">' + t("ag_lv_note") + "</p>";
      return h + "</div></div>";
    }
    if (as === "cases") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("ag_cases") + "</h4>";
      if (!S.comp) return h + '<p class="hint">' + t("ag_none") + "</p></div>";
      var c = S.comp;
      h += '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><div class="row"><b>' + nm({ en: "Faisal R.", ar: "فيصل ر." }) + "</b>" + Sim.chip(t("cs_" + c.status), c.status === "closed" ? "" : "a") + "</div><span>" + t("c_" + c.kind) + '</span><span class="hint">' + esc(S.cdetails || nm({ en: Sim.I.pa_details_txt[0], ar: Sim.I.pa_details_txt[1] })) + "</span>";
      if (c.status === "open") h += '<button class="btn" data-a="cinv">' + t("ag_investigate") + "</button>";
      if (c.status === "investigating") h += '<button class="btn" data-a="cnote"' + (S.cnote ? " disabled" : "") + ">" + t("ag_note") + "</button>" + (S.cnote ? '<p class="hint">' + t("ag_note_done") + "</p>" : "") + '<div class="sheet" style="text-align:start">' + t("ag_reply_txt") + '</div><button class="btn pri" data-a="creply">' + t("ag_reply") + "</button>";
      if (c.status === "answered") h += '<button class="btn pri" data-a="cclose">' + t("ag_close_t") + "</button>";
      return h + "</div></div>";
    }
    if (as === "trips") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("ag_trips") + '</h4><div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><b>' + t("ag_trip_t") + "</b><label>" + t("ag_price") + '</label><div class="row"><button class="btn sm" data-a="tprice" data-v="-5" aria-label="-">−</button><span class="big" style="font-size:24px">' + sar(S.trip ? S.trip.price : S.tripPrice, 0) + '</span><button class="btn sm" data-a="tprice" data-v="5" aria-label="+">+</button></div>';
      if (!S.trip) h += '<button class="btn pri" data-a="tsend">' + t("ag_send_trip") + "</button>";
      else h += '<p class="hint">' + t("ag_remind") + "</p>";
      h += "</div>";
      if (S.trip) { h += "<b style=\"font-size:14px\">" + t("ag_answers") + "</b><div class=\"chk\" style=\"justify-content:space-between\"><span>" + nm({ en: "Faisal R.", ar: "فيصل ر." }) + "</span>" + (S.tripAns ? Sim.chip(S.tripAns.yes ? t("pa_approved") : t("pa_declined") + " · " + t("pa_reason_txt"), S.tripAns.yes ? "" : "b") : Sim.chip(t("ag_waiting_ans"), "a")) + "</div>"; }
      return h + "</div>";
    }
    return "";
  }
  function pScreen() {
    var ps = S.ps, h = "", back = Sim.back("home");
    var status = function (label, chip) { return '<div class="chk" style="justify-content:space-between"><span>' + label + "</span>" + chip + "</div>"; };
    if (ps === "home") {
      h = sb() + '<div class="pad"><div class="kid"><b>' + nm({ en: "Faisal R.", ar: "فيصل ر." }) + "</b><span>" + t("pa_child") + "</span></div>";
      if (S.notice) h += '<div class="notice"><b>' + t("pa_notice") + "</b><br>" + t("ag_wa_msg") + "</div>";
      h += '<button class="btn" data-a="pgo" data-v="excuse">' + t("pa_excuse") + '</button><button class="btn" data-a="pgo" data-v="leave">' + t("pa_leave") + '</button><button class="btn" data-a="pgo" data-v="comp">' + t("pa_complaint") + '</button><button class="btn" data-a="pgo" data-v="acts"><div class="row"><span>' + t("pa_acts") + "</span>" + (S.trip && !S.tripAns ? Sim.chip("1", "a") : "") + "</div></button>";
      if (S.excuse) h += status(t("pa_excuse"), Sim.chip(t(S.excuse.status === "wait" ? "pa_sent_ex" : "ag_reviewed"), S.excuse.status === "wait" ? "a" : ""));
      if (S.leave) h += status(t("pa_leave") + " · " + S.leave.time, Sim.chip(t(S.leave.status === "wait" ? "pa_wait" : S.leave.status === "ok" ? "pa_approved" : "pa_declined"), S.leave.status === "wait" ? "a" : (S.leave.status === "ok" ? "" : "b")));
      if (S.comp) h += status(t("pa_complaint"), Sim.chip(t("cs_" + S.comp.status), S.comp.status === "closed" ? "" : "a"));
      return h + "</div>";
    }
    if (ps === "excuse") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("pa_excuse") + "</h4><label>" + t("pa_kind") + "</label>";
      KINDS.forEach(function (k) { h += '<button class="tog ' + (S.ex.kind === k ? "on" : "off") + '" data-a="exkind" data-v="' + k + '"><span>' + t("k_" + k) + '</span><span class="chip' + (S.ex.kind === k ? "" : " b") + '">' + (S.ex.kind === k ? "✓" : "") + "</span></button>"; });
      h += "<label>" + t("pa_dates") + '</label><div class="fld">' + t("pa_today_d") + "</div>";
      h += '<button class="btn' + (S.ex.file ? " on" : "") + '" data-a="exfile">' + (S.ex.file ? "📎 " + t("pa_file") : t("pa_attach")) + '</button><button class="btn pri" data-a="exsave">' + t("pa_save") + "</button>";
      return h + "</div>";
    }
    if (ps === "leave") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("pa_leave") + "</h4><label>" + t("pa_time") + '</label><div class="opts">';
      ["07:30", "10:30", "12:45"].forEach(function (x) { h += '<button class="btn' + (S.lvTime === x ? " on" : "") + '" data-a="lvtime" data-v="' + x + '">' + x + "</button>"; });
      h += '</div><div class="fld">' + t("pa_lv_reason") + "</div>";
      if (S.lvErr) h += '<div class="chip b" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t("pa_time_bad") + "</div>";
      return h + '<button class="btn pri" data-a="lvsend">' + t("pa_send") + "</button></div>";
    }
    if (ps === "comp") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("pa_complaint") + "</h4><label>" + t("pa_ck") + "</label>";
      CKINDS.forEach(function (k) { h += '<button class="tog ' + (S.ck === k ? "on" : "off") + '" data-a="ckind" data-v="' + k + '"><span>' + t("c_" + k) + '</span><span class="chip' + (S.ck === k ? "" : " b") + '">' + (S.ck === k ? "✓" : "") + "</span></button>"; });
      return h + "<label>" + t("pa_details") + '</label><textarea class="fld" rows="3" data-bind="cdetails">' + esc(S.cdetails || t("pa_details_txt")) + '</textarea><button class="btn pri" data-a="csend">' + t("pa_send") + "</button></div>";
    }
    if (ps === "acts") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("pa_acts") + "</h4>";
      if (!S.trip) return h + '<p class="hint">' + t("pa_none") + "</p></div>";
      h += '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><b>' + t("ag_trip_t") + "</b><span>" + sar(S.trip.price, 0) + "</span>";
      if (S.tripAns) h += Sim.chip(t(S.tripAns.yes ? "pa_you_approved" : "pa_you_declined"), S.tripAns.yes ? "" : "b");
      else if (S.declineOpen) h += "<label>" + t("pa_reason") + '</label><div class="fld">' + t("pa_reason_txt") + '</div><button class="btn" data-a="tno2">' + t("pa_decline") + "</button>";
      else h += '<div class="row"><button class="btn pri" data-a="tyes" style="flex:1">' + t("pa_approve") + '</button><button class="btn" data-a="tno" style="flex:1">' + t("pa_decline") + "</button></div>";
      return h + "</div></div>";
    }
    return "";
  }
  Sim.mod("agent", {
    init: function () { return mk(); },
    view: function (h) {
      S = h.S;
      return Sim.head("ag_h", "ag_sub") + Sim.steps(S.done, 12, "as") + '<div class="phones">' + Sim.phone(t("ag_agent"), aScreen()) + Sim.phone(t("ag_parent"), pScreen()) + "</div>" + Sim.ctl() + '<p class="note">' + t("ag_note_foot") + "</p>";
    },
    act: function (h, a, v) { S = h.S; if (act[a]) act[a](v); },
    demo: function () {
      var f = function (fn) { return function (h) { S = h.S; fn(); }; };
      var mk2 = function (id, m) { return f(function () { act.mark(id + ":" + m); }); };
      return [f(function () { act.go("round"); }), mk2("r1", "a"), mk2("r2", "p"), mk2("r3", "p"), mk2("r4", "l"), mk2("r5", "p"), mk2("r6", "p"), f(function () { act.close(); }), f(function () { act.wa(); }), f(function () { act.waopen(); }), f(function () { act.wasent(); }),
        f(function () { act.pgo("excuse"); }), f(function () { act.exfile(); }), f(function () { act.exsave(); }), f(function () { act.go("excuses"); }), f(function () { act.exopen(); }),
        f(function () { act.pgo("leave"); }), f(function () { act.lvtime("10:30"); act.lvsend(); }), f(function () { act.go("leaves"); }), f(function () { act.lvyes(); }),
        f(function () { act.pgo("comp"); }), f(function () { act.csend(); }), f(function () { act.go("cases"); }), f(function () { act.cinv(); }), f(function () { act.cnote(); }), f(function () { act.creply(); }), f(function () { act.cclose(); }),
        f(function () { act.go("trips"); }), f(function () { act.tsend(); }), f(function () { act.pgo("acts"); }), f(function () { act.tyes(); })];
    }
  });
})();
