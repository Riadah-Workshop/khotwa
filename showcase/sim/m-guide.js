(function () {
  "use strict";
  var Sim = window.Sim, t = Sim.t, esc = Sim.esc;
  Sim.D({
    gd_h: ["How the simulation works", "كيف تعمل المحاكاة"],
    gd_sub: ["A hands-on copy of how Khotwa and Fushati behave, built on sample data. Read this once, then open a simulation.", "نسخة تجريبية تفاعلية من طريقة عمل خطوة وفسحتي ببيانات تجريبية. اقرأ هذه الصفحة مرة واحدة ثم افتح إحدى المحاكاة."],
    gd_what_h: ["What it is", "ما هي"], gd_what: ["Each simulation shows two or three phones side by side, one for every person in a real flow: for example the parent and the cafeteria employee, or the driver and the transport manager. You tap the phones like real apps and watch what the other phone shows.", "تعرض كل محاكاة هاتفين أو ثلاثة هواتف جنبًا إلى جنب، واحدًا لكل شخص في مسار حقيقي: مثل ولي الأمر وموظف المقصف، أو السائق ومدير النقل. تضغط على الهواتف كما في التطبيقات الحقيقية وترى ما يظهر على الهاتف الآخر."],
    gd_use_h: ["How to use it", "طريقة الاستخدام"],
    gd_u1: ["Read the strip of steps at the top. A green tick means done; the amber step is the next one.", "اقرأ شريط الخطوات في الأعلى. العلامة الخضراء تعني تمت، والخطوة البرتقالية هي التالية."],
    gd_u2: ["Tap the buttons inside the phones in order. You can also go your own way: the rules still apply, so some taps are refused on purpose.", "اضغط الأزرار داخل الهواتف بالترتيب. يمكنك أيضًا أن تسلك طريقك: القواعد تبقى مطبّقة فتُرفض بعض الضغطات عمدًا."],
    gd_u3: ["Use the buttons under the phones: «Play full demo» runs every step by itself; «Reset» starts again. Some simulations add their own controls, such as moving the bus.", "استخدم الأزرار تحت الهواتف: «تشغيل العرض كاملًا» ينفّذ كل الخطوات وحده، و«إعادة ضبط» تبدأ من جديد. وتضيف بعض المحاكاة أزرارها الخاصة مثل تحريك الحافلة."],
    gd_u4: ["Switch the language at the top. The address keeps your choice, so a link opens in the same language.", "بدّل اللغة من الأعلى. يحتفظ العنوان باختيارك فيُفتح الرابط بنفس اللغة."],
    gd_real_h: ["What is real and what is sample", "ما الحقيقي وما التجريبي"], gd_real: ["The rules come from the real platform: limits, times, permissions, statuses and the order of steps. The names, amounts, dates and texts are made up. A top-up here is credited at once; in the platform a bank transfer waits for the cafeteria to approve it.", "القواعد من المنصة الفعلية: الحدود والأوقات والصلاحيات والحالات وترتيب الخطوات. أما الأسماء والمبالغ والتواريخ والنصوص فمخترعة. الشحن هنا يُضاف فورًا، أما في المنصة فيعتمد المقصف التحويل البنكي."],
    gd_tags: ["Labels you may see", "علامات قد تراها"], gd_t_built: ["Built and working in the platform", "مبنية وتعمل في المنصة"], gd_t_ready: ["Ready to activate: needs a setting or a key", "جاهزة للتفعيل: تحتاج إعدادًا أو مفتاحًا"], gd_t_plan: ["Planned: not built yet", "مخططة: لم تُبنَ بعد"],
    gd_priv_h: ["Privacy", "الخصوصية"], gd_priv: ["Everything runs inside your browser tab. Nothing is sent to a server, nothing is saved, and no real child, parent or school appears. Reloading the page starts again.", "كل شيء يعمل داخل تبويب المتصفح. لا يُرسل شيء إلى خادم ولا يُحفظ شيء ولا يظهر أي طفل أو ولي أمر أو مدرسة حقيقية. إعادة تحميل الصفحة تبدأ من جديد."],
    gd_list_h: ["The simulations", "المحاكاة المتاحة"], gd_open: ["Open", "فتح"],
    sm_fushati: ["Fushati: parent and employee", "فسحتي: ولي الأمر والموظف"], sm_fushati_d: ["From topping up the wallet and the QR card to a sale at the counter and the parent's update.", "من شحن المحفظة وبطاقة QR إلى البيع عند الكاونتر وتحديث ولي الأمر."],
    sm_fadmin: ["Fushati: manager and employee", "فسحتي: المدير والموظف"], sm_fadmin_d: ["Adding products by barcode, pricing and approving them, permissions, stock, sales and reports.", "إضافة المنتجات بالباركود وتسعيرها واعتمادها، والصلاحيات والمخزون والمبيعات والتقارير."],
    sm_agent: ["Student Affairs agent", "وكيل شؤون الطلاب"], sm_agent_d: ["A day: the round, repeated absence, excuse, leave, complaint and activity approval.", "يوم كامل: الجولة والغياب المتكرر والعذر والاستئذان والشكوى وموافقة النشاط."],
    sm_track: ["Bus tracking and safe driving", "تتبع الحافلات والقيادة الآمنة"], sm_track_d: ["Live position, trip history with replay, the safe-driving score, and who sees what: transport manager, school manager, administrator.", "الموقع المباشر وسجل الرحلات مع إعادة التشغيل ودرجة القيادة الآمنة، ومن يرى ماذا: مدير النقل ومدير المدرسة ومدير النظام."],
    sm_bus: ["School bus", "الحافلة المدرسية"], sm_bus_d: ["Parent, driver and transport manager on one trip, from set-up to a safe close.", "ولي الأمر والسائق ومدير النقل في رحلة واحدة، من التجهيز إلى الإغلاق الآمن."]
  });
  var LIST = [["fushati", "/simulation/fushati"], ["fadmin", "/simulation/fushati-admin"], ["agent", "/simulation/agent"], ["bus", "/simulation/bus"], ["track", "/simulation/tracking"]];
  Sim.links = false;
  Sim.mod("guide", {
    init: function () { return {}; },
    view: function () {
      var h = '<div class="guide">' + Sim.head("gd_h", "gd_sub"), card = function (title, body) { return '<div class="card"><h3>' + t(title) + "</h3>" + body + "</div>"; };
      h += '<div class="grid2">' + card("gd_what_h", "<p>" + t("gd_what") + "</p>")
        + card("gd_use_h", '<ol class="how">' + [1, 2, 3, 4].map(function (i) { return "<li>" + t("gd_u" + i) + "</li>"; }).join("") + "</ol>")
        + card("gd_real_h", "<p>" + t("gd_real") + '</p><p class="hint">' + t("gd_tags") + '</p><div class="legend"><span>' + Sim.chip("●") + " " + t("gd_t_built") + "</span><span>" + Sim.chip("●", "a") + " " + t("gd_t_ready") + "</span><span>" + Sim.chip("●", "b") + " " + t("gd_t_plan") + "</span></div>")
        + card("gd_priv_h", "<p>" + t("gd_priv") + "</p>") + "</div>";
      h += '<h3 style="margin:26px 0 10px">' + t("gd_list_h") + '</h3><div class="grid2">';
      LIST.forEach(function (x) {
        var open = Sim.links ? '<a class="btn amb" style="display:inline-block;text-decoration:none" href="' + x[1] + "?lang=" + Sim.lang + '">' + t("gd_open") + "</a>" : '<button class="btn amb" data-a="open" data-v="' + x[0] + '">' + t("gd_open") + "</button>";
        h += '<div class="card"><h3>' + t("sm_" + x[0]) + '</h3><p class="hint" style="margin-bottom:12px">' + t("sm_" + x[0] + "_d") + "</p>" + open + "</div>";
      });
      return h + "</div></div>";
    },
    act: function (h, a, v) { if (a === "open") { Sim.tab(v); try { document.querySelector("nav.tabs").scrollIntoView({ block: "start" }); } catch (e) { /* ignore */ } } }
  });
})();
