(function () {
  "use strict";
  var Sim = window.Sim, t = Sim.t, sar = Sim.sar, nm = Sim.nm, sb = Sim.sb;
  Sim.D({
sim_h:["From a parent’s top-up to a cafeteria sale","من شحن ولي الأمر إلى عملية بيع في المقصف"],
sim_sub:["Use the parent phone for steps 1 to 5, then the cafeteria phone for steps 6 to 10. Step 11 appears on the parent phone. Or press Play full demo.","استخدم هاتف ولي الأمر للخطوات 1 إلى 5، ثم هاتف المقصف للخطوات 6 إلى 10. تظهر الخطوة 11 على هاتف ولي الأمر. أو اضغط تشغيل العرض كاملًا."],
parent_app:["Parent app","تطبيق ولي الأمر"],cafe_app:["Cafeteria agent app","تطبيق موظف المقصف"],
s1:["Parent signs in","ولي الأمر يسجّل الدخول"],s2:["Selects the child","يختار الطالب"],s3:["Adds balance","يضيف رصيدًا"],s4:["Generates the QR card","ينشئ بطاقة QR الدائمة"],s5:["Sets allowed items and limit","يحدد الأصناف المسموحة والحد"],s6:["Agent scans the QR","الموظف يمسح الرمز"],s7:["System verifies the student","النظام يتحقق من الطالب"],s8:["Agent selects items","الموظف يختار الأصناف"],s9:["System totals the purchase","النظام يحسب الإجمالي"],s10:["Balance is deducted","يُخصم المبلغ من الرصيد"],s11:["Parent sees the update","ولي الأمر يرى التحديث"],
p_login:["Sign in","تسجيل الدخول"],mobile:["Mobile number","رقم الجوال"],password:["Password","كلمة المرور"],signin:["Sign in","دخول"],p_login_h:["Tap Sign in to start. Sample account.","اضغط دخول للبدء. حساب تجريبي."],
my_kids:["My children","أبنائي"],bal:["Balance","الرصيد"],add_bal:["Add balance","إضافة رصيد"],qr_card:["QR card","بطاقة QR"],rules:["Allowed items and daily limit","الأصناف المسموحة والحد اليومي"],hist:["Purchases","المشتريات"],back:["Back","رجوع"],setup:["Setup","الإعداد"],
topup_amt:["Amount (SAR)","المبلغ (ر.س)"],method:["Payment method","طريقة الدفع"],m_bank:["Bank transfer with receipt","تحويل بنكي مع إيصال"],m_online:["Online payment (mada, Apple Pay, STC Pay)","دفع إلكتروني (مدى، أبل باي، STC Pay)"],ready:["Ready to activate","جاهز للتفعيل"],topup_btn:["Add to balance","إضافة إلى الرصيد"],
topup_note:["Live platform: a bank transfer is approved by the cafeteria; online payment credits automatically once activated. Here the balance is credited at once.","المنصة الفعلية: يعتمد المقصف التحويل البنكي، ويُضاف الدفع الإلكتروني تلقائيًا بعد تفعيله. هنا يُضاف الرصيد فورًا."],
gen_card:["Generate permanent QR card","إنشاء بطاقة QR الدائمة"],print_card:["Print card","طباعة البطاقة"],card_ready:["Card ready. The student shows it at the cafeteria.","البطاقة جاهزة. يعرضها الطالب عند المقصف."],card_sample:["Sample code, not valid","رمز تجريبي غير صالح"],print_prev:["Print preview (simulated)","معاينة الطباعة (محاكاة)"],
rules_h:["Permitted items","الأصناف المسموحة"],limit:["Daily spending limit","الحد اليومي للإنفاق"],save:["Save","حفظ"],saved:["Saved","تم الحفظ"],
no_tx:["No purchases yet.","لا توجد مشتريات بعد."],topup_tx:["Top-up","إضافة رصيد"],buy_tx:["Purchase","شراء"],
notice_t:["Purchase at school cafeteria","عملية شراء في مقصف المدرسة"],notice_note:["Live platform: push alert, ready to activate.","المنصة الفعلية: تنبيه فوري، جاهز للتفعيل."],
scan:["Scan student QR","مسح رمز الطالب"],scan_h:["Point the phone at the student’s card. Here, tap the button.","وجّه الهاتف نحو بطاقة الطالب. هنا اضغط الزر."],no_card:["No QR card yet. Generate it in the parent app first.","لا توجد بطاقة بعد. أنشئها أولًا من تطبيق ولي الأمر."],
verify_h:["Verification","التحقق"],v_id:["Identity","الهوية"],v_att:["Attendance today","الحضور اليوم"],v_bal:["Balance","الرصيد"],v_perm:["Purchase permissions","صلاحيات الشراء"],present:["Present","حاضر"],absent:["Absent","غائب"],items_ok:["items allowed","أصناف مسموحة"],left:["left today","متبقٍ اليوم"],cont:["Continue to items","متابعة لاختيار الأصناف"],blocked:["Purchase blocked","تم إيقاف العملية"],new_sale:["New sale","عملية جديدة"],
menu_h:["Select items","اختيار الأصناف"],not_allowed:["Not allowed","غير مسموح"],blocked_item:["The parent has not allowed this item.","ولي الأمر لم يسمح بهذا الصنف."],total:["Total","الإجمالي"],charge:["Charge","خصم"],err_bal:["Insufficient balance.","الرصيد غير كافٍ."],err_lim:["Daily limit reached.","تم بلوغ الحد اليومي."],receipt_h:["Paid","تم الدفع"],new_bal:["New balance","الرصيد الجديد"],empty_cart:["Tap items to add them.","اضغط على الأصناف لإضافتها."],
absent_chk:["Mark the student absent today","اعتبار الطالب غائبًا اليوم"],autorun:["Play full demo","تشغيل العرض كاملًا"],reset:["Reset","إعادة ضبط"],
live_note:["Built in the real platform: sign-in, child selection, QR card, allowed items, daily limit, scan, verification, deduction and the parent view. Ready to activate: online payment and push alerts.","مبنية في المنصة الفعلية: تسجيل الدخول واختيار الطالب وبطاقة QR والأصناف المسموحة والحد اليومي والمسح والتحقق والخصم وعرض ولي الأمر. جاهزان للتفعيل: الدفع الإلكتروني والتنبيهات الفورية."]
  });
  var MENU = [
    { id: "sw", p: 6, a: 1, n: { en: "Cheese sandwich", ar: "ساندويتش جبن" } }, { id: "ju", p: 4, a: 1, n: { en: "Fresh juice", ar: "عصير طازج" } },
    { id: "wa", p: 1, a: 1, n: { en: "Water", ar: "ماء" } }, { id: "da", p: 3, a: 1, n: { en: "Date bar", ar: "قطعة تمر" } },
    { id: "sa", p: 7, a: 1, n: { en: "Salad cup", ar: "كوب سلطة" } }, { id: "co", p: 3, a: 1, n: { en: "Cookie", ar: "كوكيز" } },
    { id: "so", p: 4, a: 0, n: { en: "Soft drink", ar: "مشروب غازي" } }, { id: "ch", p: 3, a: 0, n: { en: "Chips", ar: "رقائق بطاطس" } }];
  var KIDS = [
    { id: "c1", b: 20, n: { en: "Layan A.", ar: "لجين أ." }, g: { en: "Grade 5-B", ar: "الصف الخامس / ب" }, s: { en: "Al-Noor School", ar: "مدرسة النور" } },
    { id: "c2", b: 35.5, n: { en: "Omar A.", ar: "عمر أ." }, g: { en: "Grade 2-A", ar: "الصف الثاني / أ" }, s: { en: "Al-Noor School", ar: "مدرسة النور" } },
    { id: "c3", b: 0, n: { en: "Sara A.", ar: "سارة أ." }, g: { en: "Grade 8-C", ar: "الصف الثامن / ج" }, s: { en: "Horizon School", ar: "مدرسة الأفق" } }];
  function menuItem(id) { return MENU.filter(function (m) { return m.id === id; })[0]; }
  function kid(id) { return KIDS.filter(function (k) { return k.id === id; })[0]; }
  var S;
  function mk() {
    var s = { logged: false, kid: null, ps: "login", cs: "idle", cart: {}, ver: null, toast: null, err: null, notice: null, receipt: null, printing: false, saved: false, topMethod: "bank", amt: 50, absent: false, done: {}, D: {} };
    KIDS.forEach(function (k) { var al = {}; MENU.forEach(function (m) { al[m.id] = !!m.a; }); s.D[k.id] = { bal: k.b, limit: 15, spent: 0, card: false, tops: 0, al: al, tx: [] }; });
    return s;
  }
  function cur() { return S.kid ? S.D[S.kid] : null; }
  function cartTotal() { var s = 0; for (var id in S.cart) { s += menuItem(id).p * S.cart[id]; } return s; }
  function allowedCount(d) { var n = 0; for (var k in d.al) { if (d.al[k]) n++; } return n; }
  function toast(h, m) { S.toast = m; setTimeout(function () { if (h.S && h.S.toast === m) { h.S.toast = null; Sim.refresh(h); } }, 2200); }
  var act = {
    login: function () { S.logged = true; S.done[1] = 1; S.ps = "list"; },
    pick: function (id) { S.kid = id; S.done[2] = 1; S.ps = "hub"; S.cs = "idle"; S.ver = null; S.cart = {}; S.err = null; },
    go: function (s) { S.ps = s; S.printing = false; S.saved = false; },
    topup: function (a) { a = Math.max(1, Math.min(5000, Number(a) || 0)); var d = cur(); d.bal = +(d.bal + a).toFixed(2); d.tops++; d.tx.unshift({ type: "top", amt: a, time: Sim.clock() }); S.done[3] = 1; S.ps = "hub"; },
    gen: function () { cur().card = true; S.done[4] = 1; },
    print: function () { S.printing = !S.printing; },
    tog: function (id) { var d = cur(); d.al[id] = !d.al[id]; S.saved = false; },
    lim: function (v) { var d = cur(); d.limit = Math.max(0, Math.min(100, d.limit + Number(v))); S.saved = false; },
    limset: function (v) { cur().limit = Number(v); S.saved = false; },
    save: function () { S.done[5] = 1; S.saved = true; },
    amt: function (v) { S.amt = Number(v); },
    meth: function (v) { S.topMethod = v; },
    scan: function (h) {
      var d = cur(); if (!d || !d.card) { toast(h, t("no_card")); return; }
      var k = kid(S.kid), abs = S.absent, n = allowedCount(d);
      S.done[6] = 1;
      S.ver = { checks: [
        { l: "v_id", ok: true, v: nm(k.n) + " · " + nm(k.g) },
        { l: "v_att", ok: !abs, v: abs ? t("absent") : t("present") },
        { l: "v_bal", ok: d.bal > 0, v: sar(d.bal) },
        { l: "v_perm", ok: d.card && n > 0, v: n + " " + t("items_ok") + " · " + sar(Math.max(0, d.limit - d.spent)) + " " + t("left") }] };
      S.ver.ok = S.ver.checks.every(function (c) { return c.ok; }); S.cs = "verify"; S.cart = {}; S.err = null; if (S.ver.ok) S.done[7] = 1;
    },
    proceed: function () { S.cs = "menu"; },
    add: function (id, h) { var d = cur(); if (!d.al[id]) { toast(h, t("blocked_item")); return; } S.cart[id] = (S.cart[id] || 0) + 1; S.done[8] = 1; S.done[9] = 1; S.err = null; },
    rem: function (id) { if (S.cart[id]) { S.cart[id]--; if (!S.cart[id]) delete S.cart[id]; } },
    charge: function () {
      var d = cur(), tot = cartTotal(); if (!tot) return;
      if (tot > d.bal) { S.err = t("err_bal"); return; }
      if (d.spent + tot > d.limit) { S.err = t("err_lim") + " " + sar(Math.max(0, d.limit - d.spent)) + " " + t("left"); return; }
      d.bal = +(d.bal - tot).toFixed(2); d.spent = +(d.spent + tot).toFixed(2);
      var items = Object.keys(S.cart).map(function (id) { return { id: id, q: S.cart[id] }; });
      d.tx.unshift({ type: "buy", amt: tot, items: items, time: Sim.clock() });
      S.receipt = { total: tot, bal: d.bal, items: items }; S.cart = {}; S.cs = "receipt"; S.err = null; S.done[10] = 1; S.done[11] = 1; S.notice = { amt: tot, bal: d.bal };
    },
    newsale: function () { S.cs = "idle"; S.ver = null; S.receipt = null; S.cart = {}; S.err = null; },
    back: function () { S.cs = "idle"; S.ver = null; }
  };
  function pScreen() {
    var k = S.kid ? kid(S.kid) : null, d = cur(), h = "", ps = S.ps, ar = Sim.lang === "ar";
    if (ps === "login") return sb() + '<div class="pad"><h4>' + t("p_login") + '</h4><label>' + t("mobile") + '</label><div class="fld">05X XXX XXXX</div><label>' + t("password") + '</label><div class="fld">••••••••••••</div><button class="btn pri" data-a="login">' + t("signin") + '</button><p class="hint">' + t("p_login_h") + "</p></div>";
    if (ps === "list") {
      h = sb() + '<div class="pad"><h4>' + t("my_kids") + "</h4>";
      KIDS.forEach(function (c) { h += '<button class="btn" data-a="pick" data-v="' + c.id + '"><div class="row"><div class="kid"><b>' + nm(c.n) + "</b><span>" + nm(c.g) + " · " + nm(c.s) + '</span></div><span class="chip">' + sar(S.D[c.id].bal) + "</span></div></button>"; });
      return h + "</div>";
    }
    var back = Sim.back("hub");
    if (ps === "hub") {
      var ck = function (ok, txt) { return '<div class="row"><span>' + txt + '</span><span class="chip' + (ok ? "" : " a") + '">' + (ok ? "✓" : "…") + "</span></div>"; };
      return sb() + '<div class="pad">' + Sim.back("list", t("my_kids")) + '<div class="kid"><b>' + nm(k.n) + "</b><span>" + nm(k.g) + " · " + nm(k.s) + "</span></div>"
        + '<div class="card" style="padding:12px"><span class="hint">' + t("bal") + '</span><div class="big">' + sar(d.bal) + "</div></div>"
        + '<button class="btn" data-a="go" data-v="topup">' + t("add_bal") + '</button><button class="btn" data-a="go" data-v="card">' + t("qr_card") + '</button><button class="btn" data-a="go" data-v="rules">' + t("rules") + '</button><button class="btn" data-a="go" data-v="hist">' + t("hist") + "</button>"
        + '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:6px"><b>' + t("setup") + "</b>" + ck(d.tops > 0, t("add_bal")) + ck(d.card, t("qr_card")) + ck(!!S.done[5], t("rules")) + "</div></div>";
    }
    if (ps === "topup") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("add_bal") + "</h4><label>" + t("topup_amt") + '</label><div class="opts">';
      [20, 50, 100, 200].forEach(function (a) { h += '<button class="btn' + (S.amt === a ? " on" : "") + '" data-a="amt" data-v="' + a + '">' + a + "</button>"; });
      h += '</div><div class="field" style="margin:0"><input type="number" data-bind="amt" min="1" max="5000" value="' + (S.amt || 50) + '"></div><label>' + t("method") + '</label><div class="opts"><button class="btn' + (S.topMethod === "bank" ? " on" : "") + '" data-a="meth" data-v="bank">' + t("m_bank") + '</button><button class="btn' + (S.topMethod === "online" ? " on" : "") + '" data-a="meth" data-v="online">' + t("m_online") + ' <span class="chip a">' + t("ready") + "</span></button></div>"
        + '<button class="btn pri" data-a="topup">' + t("topup_btn") + '</button><p class="hint">' + t("topup_note") + "</p></div>";
      return h;
    }
    if (ps === "card") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("qr_card") + "</h4>";
      if (!d.card) h += '<button class="btn amb" data-a="gen">' + t("gen_card") + "</button>";
      else {
        h += '<p class="hint">' + t("card_ready") + "</p>" + Sim.qr(S.kid) + '<p class="hint" style="text-align:center">' + nm(k.n) + " · " + nm(k.g) + "<br>" + t("card_sample") + '</p><button class="btn pri" data-a="print">' + t("print_card") + "</button>";
        if (S.printing) h += '<div class="sheet"><b>' + t("print_prev") + "</b><br>" + nm(k.s) + " · " + nm(k.n) + "<br>" + nm(k.g) + "</div>";
      }
      return h + "</div>";
    }
    if (ps === "rules") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("rules") + '</h4><b style="font-size:14px">' + t("rules_h") + "</b>";
      MENU.forEach(function (m) { var on = d.al[m.id]; h += '<button class="tog ' + (on ? "on" : "off") + '" data-a="tog" data-v="' + m.id + '"><span>' + nm(m.n) + " · " + sar(m.p, 0) + '</span><span class="chip' + (on ? "" : " b") + '">' + (on ? "✓" : "✕") + "</span></button>"; });
      h += '<b style="font-size:14px">' + t("limit") + '</b><div class="row"><button class="btn sm" data-a="lim" data-v="-1" aria-label="-">−</button><span class="big" style="font-size:26px">' + sar(d.limit, 0) + '</span><button class="btn sm" data-a="lim" data-v="1" aria-label="+">+</button></div><div class="opts">';
      [0, 5, 10, 15, 20, 30].forEach(function (v) { h += '<button class="btn sm' + (d.limit === v ? " on" : "") + '" data-a="limset" data-v="' + v + '">' + v + "</button>"; });
      return h + '</div><button class="btn pri" data-a="save">' + (S.saved ? "✓ " + t("saved") : t("save")) + "</button></div>";
    }
    if (ps === "hist") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("hist") + '</h4><div class="card" style="padding:12px"><span class="hint">' + t("bal") + '</span><div class="big">' + sar(d.bal) + "</div></div>";
      if (!d.tx.length) h += '<p class="hint">' + t("no_tx") + "</p>";
      d.tx.forEach(function (x) {
        var lab = x.type === "top" ? t("topup_tx") : t("buy_tx") + (x.items ? " · " + x.items.map(function (i) { return nm(menuItem(i.id).n) + " ×" + i.q; }).join(", ") : "");
        h += '<div class="chk" style="justify-content:space-between"><div><span>' + lab + "</span><small>" + x.time + "</small></div><b>" + (x.type === "top" ? "+" : "−") + sar(x.amt) + "</b></div>";
      });
      return h + "</div>";
    }
    return "";
  }
  function cScreen() {
    var d = cur(), h = "", cs = S.cs;
    if (cs === "idle") return sb() + '<div class="pad" style="justify-content:center;text-align:center"><div class="big" style="font-size:24px">' + t("scan") + '</div><p class="hint">' + t("scan_h") + '</p><button class="btn amb" data-a="scan">' + t("scan") + "</button></div>";
    if (cs === "verify") {
      h = sb() + '<div class="pad"><h4>' + t("verify_h") + "</h4>";
      S.ver.checks.forEach(function (c) { h += '<div class="chk' + (c.ok ? "" : " no") + '"><span class="dot">' + (c.ok ? "✓" : "✕") + "</span><div><b>" + t(c.l) + "</b><small>" + c.v + "</small></div></div>"; });
      if (S.ver.ok) h += '<button class="btn pri" data-a="proceed">' + t("cont") + "</button>";
      else h += '<div class="chip b" style="align-self:flex-start">' + t("blocked") + '</div><button class="btn" data-a="back">' + t("new_sale") + "</button>";
      return h + "</div>";
    }
    if (cs === "menu") {
      var tot = cartTotal(); h = sb() + '<div class="pad"><h4>' + t("menu_h") + "</h4>";
      MENU.forEach(function (m) { var ok = d.al[m.id], q = S.cart[m.id] || 0; h += '<button class="item' + (ok ? "" : " lock") + '" data-a="add" data-v="' + m.id + '"><span>' + nm(m.n) + "</span><span>" + (ok ? (q ? '<span class="chip">×' + q + "</span> " : "") + sar(m.p, 0) : '<span class="chip b">' + t("not_allowed") + "</span>") + "</span></button>"; });
      if (!tot) h += '<p class="hint">' + t("empty_cart") + "</p>";
      else {
        h += '<div class="card" style="padding:12px"><div class="row"><b>' + t("total") + '</b><span class="big" style="font-size:26px">' + sar(tot) + "</span></div>";
        Object.keys(S.cart).forEach(function (id) { h += '<div class="row" style="font-size:14px"><span>' + nm(menuItem(id).n) + " ×" + S.cart[id] + '</span><button class="btn sm" data-a="rem" data-v="' + id + '" aria-label="-">−</button></div>'; });
        h += "</div>";
        if (S.err) h += '<div class="chip b" style="white-space:normal;border-radius:12px;padding:8px 12px">' + S.err + "</div>";
        h += '<button class="btn amb" data-a="charge">' + t("charge") + " " + sar(tot) + "</button>";
      }
      return h + "</div>";
    }
    if (cs === "receipt") {
      var r = S.receipt; h = sb() + '<div class="pad" style="text-align:center"><div class="chip" style="align-self:center;font-size:15px">✓ ' + t("receipt_h") + '</div><div class="big">' + sar(r.total) + "</div>";
      r.items.forEach(function (i) { h += '<div class="row" style="font-size:14px"><span>' + nm(menuItem(i.id).n) + " ×" + i.q + "</span><span>" + sar(menuItem(i.id).p * i.q, 0) + "</span></div>"; });
      return h + '<div class="card" style="padding:12px"><span class="hint">' + t("new_bal") + '</span><div class="big" style="font-size:26px">' + sar(r.bal) + '</div></div><button class="btn pri" data-a="newsale">' + t("new_sale") + "</button></div>";
    }
    return "";
  }
  Sim.mod("fushati", {
    init: function () { return mk(); },
    view: function (h) {
      S = h.S;
      var nt = S.notice ? '<div class="notice"><b>' + t("notice_t") + "</b><br>" + sar(S.notice.amt) + " · " + t("new_bal") + ": " + sar(S.notice.bal) + "<small>" + t("notice_note") + "</small></div>" : "";
      return Sim.head("sim_h", "sim_sub") + Sim.steps(S.done, 11, "s")
        + '<div class="phones">' + Sim.phone(t("parent_app"), pScreen(), nt) + Sim.phone(t("cafe_app"), cScreen(), S.toast ? '<div class="toast" role="status">' + S.toast + "</div>" : "") + "</div>"
        + Sim.ctl('<label><input type="checkbox" data-bind="absent"' + (S.absent ? " checked" : "") + '><span>' + t("absent_chk") + "</span></label>")
        + '<p class="note">' + t("live_note") + "</p>";
    },
    act: function (h, a, v) {
      S = h.S;
      if (a === "topup") { act.topup(S.amt); return; }
      if (act[a]) act[a](v, h);
    },
    demo: function () {
      var f = function (fn) { return function (h) { S = h.S; fn(h); }; };
      return [f(function () { act.login(); }), f(function () { act.pick("c1"); }), f(function () { act.go("topup"); }), f(function () { act.topup(50); }), f(function () { act.go("card"); }), f(function () { act.gen(); }), f(function () { act.go("rules"); }), f(function () { act.save(); }), f(function () { act.go("hub"); }), f(function (h) { act.scan(h); }), f(function () { act.proceed(); }), f(function () { act.add("sw"); }), f(function () { act.add("ju"); }), f(function () { act.charge(); }), f(function () { act.go("hist"); })];
    }
  });
})();
