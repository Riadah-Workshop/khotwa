(function () {
  "use strict";
  var Sim = window.Sim, t = Sim.t, sar = Sim.sar, nm = Sim.nm, sb = Sim.sb, esc = Sim.esc;
  Sim.D({
    fa_h: ["Fushati: administrator and agent", "فسحتي: المدير والموظف"],
    fa_sub: ["Add a product by its barcode on the agent phone, then price and approve it on the administrator phone. Follow the ten steps, or press Play full demo.", "أضف منتجًا بباركوده من هاتف الموظف، ثم سعّره واعتمده من هاتف المدير. اتبع الخطوات العشر أو اضغط تشغيل العرض كاملًا."],
    fs1: ["Agent reads a new barcode", "الموظف يقرأ باركودًا جديدًا"], fs2: ["Types the name once", "يكتب الاسم مرة واحدة"], fs3: ["Product waits: price 0, not for sale", "المنتج ينتظر: السعر صفر وغير معروض"],
    fs4: ["Administrator prices and approves", "المدير يسعّر ويعتمد"], fs5: ["Agent scans it again: only the quantity", "الموظف يمسحه ثانية: الكمية فقط"], fs6: ["Without permission the stock part is refused", "بلا صلاحية يُرفض جزء المخزون"],
    fs7: ["Administrator grants the stock permission", "المدير يمنح صلاحية المخزون"], fs8: ["Agent adds the quantity", "الموظف يضيف الكمية"], fs9: ["Agent sells at the counter", "الموظف يبيع عند الكاونتر"], fs10: ["Administrator sees sales and low stock", "المدير يرى المبيعات والمخزون المنخفض"],
    fa_agent: ["Cafeteria agent app", "تطبيق موظف المقصف"], fa_admin: ["Cafeteria administrator app", "تطبيق مسؤول المقصف"],
    fa_tab_menu: ["Menu", "القائمة"], fa_tab_sell: ["Sell", "البيع"], fa_scan: ["Scan a product", "مسح منتج"],
    fa_scan_h: ["Use a USB or Bluetooth scanner, the phone camera, or type the code. Here, tap a sample.", "استخدم قارئًا USB أو بلوتوث أو كاميرا الهاتف أو اكتب الرمز. هنا اضغط عينة."],
    fa_s_new: ["Sample: a new product", "عينة: منتج جديد"], fa_s_known: ["Sample: water (known product)", "عينة: الماء (منتج معروف)"], fa_s_bad: ["Sample: a mis-scan (wrong last digit)", "عينة: قراءة خاطئة (الرقم الأخير غلط)"],
    fa_code: ["Barcode", "الباركود"], fa_read: ["Read", "قراءة"],
    fa_bad: ["The check digit does not match. Probably a mis-scan: scan again.", "رقم التحقق لا يطابق. غالبًا قراءة خاطئة: امسح من جديد."], fa_badfmt: ["A barcode has 4 to 32 letters or digits.", "الباركود من 4 إلى 32 حرفًا أو رقمًا."],
    fa_new_h: ["New barcode", "باركود جديد"], fa_name: ["Product name (typed once)", "اسم المنتج (يُكتب مرة واحدة)"],
    fa_price_note: ["You propose; the administrator sets the price. Any price an agent sends is ignored.", "أنت تقترح والمدير يحدد السعر. أي سعر يرسله الموظف يُتجاهل."], fa_create: ["Send for approval", "إرسال للاعتماد"],
    fa_pending: ["Waiting for approval", "بانتظار الاعتماد"], fa_forsale: ["For sale", "معروض للبيع"], fa_stock: ["In stock", "في المخزون"], fa_notforsale: ["not for sale", "غير معروض"],
    fa_qty_h: ["Known product", "منتج معروف"], fa_qty: ["Quantity received", "الكمية المستلمة"], fa_add_qty: ["Add to stock", "إضافة إلى المخزون"],
    fa_refused: ["Refused: adding stock needs the inventory_manage permission. Ask the administrator.", "مرفوض: إضافة المخزون تحتاج صلاحية inventory_manage. اطلب من المدير."], fa_added: ["Stock added", "تمت إضافة المخزون"],
    fa_sell_h: ["Sell at the counter", "البيع عند الكاونتر"], fa_sold_out: ["Sold out", "نفد"], fa_none: ["No products yet.", "لا منتجات بعد."], fa_pick_h: ["Tap a product to sell one.", "اضغط منتجًا لبيع واحد منه."],
    fa_home_h: ["Administrator", "المسؤول"], fa_waiting: ["Waiting for approval", "بانتظار الاعتماد"], fa_perm_h: ["Permissions of the agent", "صلاحيات الموظف"], fa_rep_h: ["Reports", "التقارير"],
    fa_approve_h: ["Set the price and approve", "حدد السعر واعتمد"], fa_price: ["Selling price", "سعر البيع"], fa_approve_btn: ["Approve and put on sale", "اعتماد وعرض للبيع"], fa_nothing: ["Nothing waiting.", "لا شيء بانتظار الاعتماد."],
    fa_sales: ["Sales today", "مبيعات اليوم"], fa_by_item: ["By item", "حسب المنتج"], fa_reorder: ["Items to reorder", "منتجات لإعادة الطلب"], fa_level: ["warning level", "حد التنبيه"], fa_low: ["Low", "منخفض"], fa_all_ok: ["Nothing to reorder.", "لا شيء لإعادة الطلب."],
    fa_perm_hint: ["Tap to grant or take away. The agent starts with the two defaults.", "اضغط للمنح أو السحب. يبدأ الموظف بالصلاحيتين الافتراضيتين."], fa_default: ["default", "افتراضي"],
    pm_pos: ["Sell at the counter", "البيع عند الكاونتر"], pm_menu_propose: ["Propose products", "اقتراح منتجات"], pm_menu_manage: ["Manage menu and prices", "إدارة القائمة والأسعار"], pm_inventory_view: ["View stock", "عرض المخزون"],
    pm_inventory_manage: ["Receive and count stock", "استلام المخزون وجرده"], pm_sales_view: ["View sales", "عرض المبيعات"], pm_balances_view: ["View balances", "عرض الأرصدة"], pm_transfers_review: ["Review transfers", "مراجعة التحويلات"], pm_reports: ["Reports", "التقارير"],
    fa_note: ["Built in the real platform: products by barcode (a known product asks only the quantity), proposals waiting for the administrator, permissions per cafeteria, stock receiving and reports. Left out on purpose: looking a product name up online.", "مبنية في المنصة الفعلية: المنتجات بالباركود (المنتج المعروف يسأل عن الكمية فقط)، واقتراحات تنتظر المدير، وصلاحيات لكل مقصف، واستلام المخزون والتقارير. متروك عمدًا: البحث عن اسم المنتج عبر الإنترنت."],
    fa_open_scan: ["Scan a product", "مسح منتج"], fa_total: ["Total", "الإجمالي"], fa_pieces: ["pieces", "قطعة"]
  });
  var PERMS = ["pos", "menu_propose", "menu_manage", "inventory_view", "inventory_manage", "sales_view", "balances_view", "transfers_review", "reports"];
  function mk13(b12) { var s = 0, i; for (i = 0; i < 12; i++) s += Number(b12.charAt(i)) * (i % 2 === 0 ? 1 : 3); return b12 + ((10 - s % 10) % 10); }
  function gs1ok(c) { var d = c.split("").map(Number), chk = d.pop(), s = 0; d.reverse().forEach(function (x, i) { s += x * (i % 2 === 0 ? 3 : 1); }); return (10 - s % 10) % 10 === chk; }
  var NEWC = mk13("628100000110"), WATER = mk13("628100000103"), COOKIE = mk13("628100000202");
  var BAD = NEWC.slice(0, 12) + ((Number(NEWC.charAt(12)) + 4) % 10);
  var NEWNAME = { en: "Labneh sandwich", ar: "ساندويتش لبنة" };
  var S;
  function mk() {
    return { as: "menu", ds: "home", code: "", err: null, newCode: null, pname: "", cur: null, qty: 6, prices: {}, createdId: null, refused: false, notice: null, toast: null, done: {}, sales: [], idn: 3,
      perms: { pos: 1, menu_propose: 1 }, mv: [],
      prods: [{ id: "p1", bc: WATER, n: { en: "Water", ar: "ماء" }, price: 1, sale: true, stock: 12, warn: 10 }, { id: "p2", bc: COOKIE, n: { en: "Cookie", ar: "كوكيز" }, price: 3, sale: true, stock: 30, warn: 5 }] };
  }
  function prod(id) { return S.prods.filter(function (p) { return p.id === id; })[0]; }
  function pending() { return S.prods.filter(function (p) { return !p.sale && p.price === 0; }); }
  function byBc(c) { return S.prods.filter(function (p) { return p.bc === c; })[0]; }
  function toast(h, m) { S.toast = m; setTimeout(function () { if (h.S && h.S.toast === m) { h.S.toast = null; Sim.refresh(h); } }, 2600); }
  function read(code) {
    code = String(code || "").trim(); S.err = null;
    if (!/^[A-Za-z0-9]{4,32}$/.test(code)) { S.err = t("fa_badfmt"); return; }
    if (/^\d+$/.test(code) && [8, 12, 13, 14].indexOf(code.length) >= 0 && !gs1ok(code)) { S.err = t("fa_bad"); return; }
    var p = byBc(code);
    if (p) { S.cur = p.id; S.as = "qty"; S.refused = false; if (S.createdId === p.id && p.sale) S.done[5] = 1; }
    else { S.newCode = code; S.pname = nm(NEWNAME); S.as = "new"; S.done[1] = 1; }
  }
  var act = {
    go: function (v) { S.as = v; S.err = null; },
    dgo: function (v) { S.ds = v; if (v === "rep" && S.sales.length) S.done[10] = 1; },
    sample: function (v) { S.code = v === "new" ? NEWC : v === "known" ? WATER : BAD; read(S.code); },
    read: function () { read(S.code); },
    create: function () {
      var nme = String(S.pname || "").trim(); if (!nme) return;
      var n = nme === NEWNAME.en || nme === NEWNAME.ar ? NEWNAME : { en: nme, ar: nme };
      var id = "p" + (++S.idn); S.prods.push({ id: id, bc: S.newCode, n: n, price: 0, sale: false, stock: 0, warn: 5 }); S.createdId = id; S.done[2] = 1; S.done[3] = 1; S.as = "menu"; S.code = "";
    },
    qty: function (v) { S.qty = Number(v); },
    addqty: function (v, h) {
      var p = prod(S.cur);
      if (!S.perms.inventory_manage) { S.refused = true; if (S.createdId === p.id && p.sale) S.done[6] = 1; return; }
      p.stock += S.qty; S.refused = false; S.mv.unshift({ id: p.id, q: S.qty }); if (S.createdId === p.id) S.done[8] = 1; toast(h, t("fa_added") + ": +" + S.qty); S.as = "menu";
    },
    price: function (v) { var id = v.split(":")[0], d = Number(v.split(":")[1]); S.prices[id] = Math.max(0.5, +(((S.prices[id] || 3) + d)).toFixed(1)); },
    approve: function (v) { var p = prod(v); p.price = S.prices[v] || 3; p.sale = true; if (S.createdId === v) S.done[4] = 1; },
    perm: function (v) { S.perms[v] = S.perms[v] ? 0 : 1; if (v === "inventory_manage" && S.perms[v] && S.done[6]) S.done[7] = 1; },
    sell: function (v, h) {
      var p = prod(v); if (!p || !p.sale || p.stock <= 0) return; p.stock--; S.sales.push({ id: v, price: p.price }); if (S.createdId === v) S.done[9] = 1;
    },
    scan: function () { S.as = "scan"; S.err = null; S.code = ""; }
  };
  function tabs(cur) {
    return '<div class="row" style="gap:6px;margin-top:auto"><button class="btn sm' + (cur === "menu" ? " on" : "") + '" data-a="go" data-v="menu" style="flex:1">' + t("fa_tab_menu") + '</button><button class="btn sm' + (cur === "sell" ? " on" : "") + '" data-a="go" data-v="sell" style="flex:1">' + t("fa_tab_sell") + "</button></div>";
  }
  function aScreen() {
    var h = "", as = S.as;
    if (as === "menu") {
      h = sb() + '<div class="pad"><h4>' + t("fa_tab_menu") + '</h4><button class="btn amb" data-a="scan">' + t("fa_open_scan") + "</button>";
      S.prods.forEach(function (p) {
        var wait = !p.sale && p.price === 0;
        h += '<div class="item" style="cursor:default"><span><b>' + esc(nm(p.n)) + '</b><br><small class="hint">' + t("fa_stock") + ": " + p.stock + "</small></span><span>" + (wait ? Sim.chip(t("fa_pending"), "a") : (p.sale ? Sim.chip(sar(p.price, 2)) : Sim.chip(t("fa_notforsale"), "b"))) + "</span></div>";
      });
      return h + tabs("menu") + "</div>";
    }
    if (as === "scan") {
      h = sb() + '<div class="pad">' + Sim.back("menu") + "<h4>" + t("fa_scan") + '</h4><p class="hint">' + t("fa_scan_h") + '</p><button class="btn" data-a="sample" data-v="new">' + t("fa_s_new") + '</button><button class="btn" data-a="sample" data-v="known">' + t("fa_s_known") + '</button><button class="btn" data-a="sample" data-v="bad">' + t("fa_s_bad") + "</button>"
        + "<label>" + t("fa_code") + '</label><div class="row"><input class="fld" style="flex:1;min-width:0" data-bind="code" value="' + esc(S.code) + '" inputmode="numeric" dir="ltr"><button class="btn sm" data-a="read">' + t("fa_read") + "</button></div>";
      if (S.err) h += '<div class="chip b" style="white-space:normal;border-radius:12px;padding:8px 12px">' + S.err + "</div>";
      return h + "</div>";
    }
    if (as === "new") {
      return sb() + '<div class="pad">' + Sim.back("scan") + "<h4>" + t("fa_new_h") + '</h4><div class="fld" dir="ltr" style="text-align:start">' + esc(S.newCode) + "</div><label>" + t("fa_name") + '</label><input class="fld" data-bind="pname" value="' + esc(S.pname) + '"><p class="hint">' + t("fa_price_note") + '</p><button class="btn pri" data-a="create">' + t("fa_create") + "</button></div>";
    }
    if (as === "qty") {
      var p = prod(S.cur);
      h = sb() + '<div class="pad">' + Sim.back("scan") + "<h4>" + t("fa_qty_h") + '</h4><div class="card" style="padding:12px"><b>' + esc(nm(p.n)) + '</b><br><span class="hint" dir="ltr">' + esc(p.bc) + "</span><br>" + t("fa_stock") + ": <b>" + p.stock + "</b></div><label>" + t("fa_qty") + '</label><div class="opts">';
      [6, 12, 24].forEach(function (q) { h += '<button class="btn' + (S.qty === q ? " on" : "") + '" data-a="qty" data-v="' + q + '">' + q + "</button>"; });
      h += '</div><button class="btn pri" data-a="addqty">' + t("fa_add_qty") + "</button>";
      if (S.refused) h += '<div class="chip b" style="white-space:normal;border-radius:12px;padding:8px 12px">' + t("fa_refused") + "</div>";
      return h + "</div>";
    }
    if (as === "sell") {
      h = sb() + '<div class="pad"><h4>' + t("fa_sell_h") + '</h4><p class="hint">' + t("fa_pick_h") + "</p>";
      S.prods.filter(function (p) { return p.sale; }).forEach(function (p) {
        var out = p.stock <= 0;
        h += '<button class="item' + (out ? " lock" : "") + '" data-a="sell" data-v="' + p.id + '"' + (out ? " disabled" : "") + "><span>" + esc(nm(p.n)) + ' <small class="hint">· ' + p.stock + "</small></span><span>" + (out ? Sim.chip(t("fa_sold_out"), "b") : Sim.chip(sar(p.price, 2))) + "</span></button>";
      });
      var tot = S.sales.reduce(function (s, x) { return s + x.price; }, 0);
      return h + '<div class="card" style="padding:10px"><div class="row"><b>' + t("fa_sales") + '</b><span class="big" style="font-size:22px">' + sar(tot) + "</span></div></div>" + tabs("sell") + "</div>";
    }
    return "";
  }
  function dScreen() {
    var h = "", ds = S.ds, pn = pending();
    if (ds === "home") {
      return sb() + '<div class="pad"><h4>' + t("fa_home_h") + '</h4><button class="btn" data-a="dgo" data-v="appr"><div class="row"><span>' + t("fa_waiting") + "</span>" + Sim.chip(String(pn.length), pn.length ? "a" : "") + '</div></button><button class="btn" data-a="dgo" data-v="perm">' + t("fa_perm_h") + '</button><button class="btn" data-a="dgo" data-v="rep">' + t("fa_rep_h") + "</button></div>";
    }
    var back = '<button class="btn sm" data-a="dgo" data-v="home" style="align-self:flex-start">' + (Sim.lang === "ar" ? "→" : "←") + " " + t("back") + "</button>";
    if (ds === "appr") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("fa_approve_h") + "</h4>";
      if (!pn.length) h += '<p class="hint">' + t("fa_nothing") + "</p>";
      pn.forEach(function (p) {
        var pr = S.prices[p.id] || 3;
        h += '<div class="card" style="padding:12px;display:flex;flex-direction:column;gap:8px"><b>' + esc(nm(p.n)) + '</b><span class="hint" dir="ltr">' + esc(p.bc) + "</span><label>" + t("fa_price") + '</label><div class="row"><button class="btn sm" data-a="price" data-v="' + p.id + ':-0.5" aria-label="-">−</button><span class="big" style="font-size:24px">' + sar(pr, 2) + '</span><button class="btn sm" data-a="price" data-v="' + p.id + ':0.5" aria-label="+">+</button></div><button class="btn amb" data-a="approve" data-v="' + p.id + '">' + t("fa_approve_btn") + "</button></div>";
      });
      return h + "</div>";
    }
    if (ds === "perm") {
      h = sb() + '<div class="pad">' + back + "<h4>" + t("fa_perm_h") + '</h4><p class="hint">' + t("fa_perm_hint") + "</p>";
      PERMS.forEach(function (k) {
        var on = !!S.perms[k], dflt = k === "pos" || k === "menu_propose";
        h += '<button class="tog ' + (on ? "on" : "off") + '" data-a="perm" data-v="' + k + '"><span>' + t("pm_" + k) + (dflt ? ' <small class="hint">· ' + t("fa_default") + "</small>" : "") + '</span><span class="chip' + (on ? "" : " b") + '">' + (on ? "✓" : "✕") + "</span></button>";
      });
      return h + "</div>";
    }
    if (ds === "rep") {
      var tot = S.sales.reduce(function (s, x) { return s + x.price; }, 0), items = {};
      S.sales.forEach(function (x) { items[x.id] = (items[x.id] || 0) + 1; });
      h = sb() + '<div class="pad">' + back + "<h4>" + t("fa_rep_h") + '</h4><div class="card" style="padding:12px"><span class="hint">' + t("fa_sales") + '</span><div class="big">' + sar(tot) + "</div></div><b style=\"font-size:14px\">" + t("fa_by_item") + "</b>";
      var ks = Object.keys(items);
      if (!ks.length) h += '<p class="hint">' + t("fa_none") + "</p>";
      ks.forEach(function (id) { h += '<div class="chk" style="justify-content:space-between"><span>' + esc(nm(prod(id).n)) + " ×" + items[id] + "</span><b>" + sar(items[id] * prod(id).price) + "</b></div>"; });
      h += '<b style="font-size:14px">' + t("fa_reorder") + "</b>";
      var low = S.prods.filter(function (p) { return p.sale && p.stock <= p.warn; });
      if (!low.length) h += '<p class="hint">' + t("fa_all_ok") + "</p>";
      low.forEach(function (p) { h += '<div class="chk no"><span class="dot">!</span><div><b>' + esc(nm(p.n)) + "</b><small>" + t("fa_stock") + " " + p.stock + " · " + t("fa_level") + " " + p.warn + "</small></div></div>"; });
      return h + "</div>";
    }
    return "";
  }
  Sim.mod("fadmin", {
    init: function () { return mk(); },
    view: function (h) {
      S = h.S;
      var over = S.toast ? '<div class="toast ok" role="status">' + S.toast + "</div>" : "";
      return Sim.head("fa_h", "fa_sub") + Sim.steps(S.done, 10, "fs") + '<div class="phones">' + Sim.phone(t("fa_agent"), aScreen(), over) + Sim.phone(t("fa_admin"), dScreen()) + "</div>" + Sim.ctl() + '<p class="note">' + t("fa_note") + "</p>";
    },
    act: function (h, a, v) { S = h.S; if (act[a]) act[a](v, h); },
    demo: function () {
      var f = function (fn) { return function (h) { S = h.S; fn(h); }; };
      return [f(function () { act.scan(); }), f(function () { act.sample("new"); }), f(function () { act.create(); }), f(function () { act.dgo("appr"); }), f(function () { act.approve(S.createdId); }), f(function () { act.go("scan"); S.code = ""; }),
        f(function () { act.sample("new"); }), f(function (h) { act.addqty(null, h); }), f(function () { act.dgo("perm"); }), f(function () { act.perm("inventory_manage"); }), f(function (h) { act.addqty(null, h); }), f(function () { act.go("sell"); }), f(function () { act.sell(S.createdId); }), f(function () { act.sell(S.createdId); }), f(function () { act.dgo("rep"); })];
    }
  });
})();
