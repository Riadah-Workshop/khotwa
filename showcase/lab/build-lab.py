#!/usr/bin/env python3
"""Assemble the single-file Khotwa × Fushati Lab (a claude.ai artifact) from the shared simulation sources.
Usage: python3 showcase/lab/build-lab.py OUT.html"""
import sys, pathlib
here = pathlib.Path(__file__).resolve().parent
sim = here.parent / "sim"
rd = lambda p: p.read_text(encoding="utf-8")
css = rd(sim / "core.css") + '\n:root{--font:"Readex Pro",system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif}\n'
mods = ["m-fushati.js", "m-fadmin.js", "m-agent.js", "m-bus.js", "m-track.js", "m-guide.js"]
js = rd(sim / "core.js") + "\n" + "\n".join(rd(sim / m) for m in mods)
shell = '''Sim.D({
 hdr_title:["Khotwa × Fushati Lab","مختبر خطوة × فسحتي"],
 hdr_sub:["Try the Khotwa and Fushati simulations (cafeteria, manager, Student Affairs agent, school bus, bus tracking), then estimate the impact and test the revenue model.","جرّب محاكاة خطوة وفسحتي (المقصف والمدير ووكيل شؤون الطلاب والحافلة المدرسية وتتبع الحافلات)، ثم قدّر الأثر واختبر نموذج الإيرادات."],
 tab_guide:["How it works","كيف تعمل المحاكاة"],tab_fushati:["Fushati: parent and employee","فسحتي: ولي الأمر والموظف"],tab_fadmin:["Fushati: manager and employee","فسحتي: المدير والموظف"],tab_agent:["Student Affairs agent","وكيل شؤون الطلاب"],tab_bus:["School bus","الحافلة المدرسية"],tab_track:["Bus tracking","تتبع الحافلات"],
 tab2:["Impact","الأثر"],tab3:["Revenue and ROI","الإيرادات والعائد"],
 page_title:["Khotwa and Fushati lab","مختبر خطوة وفسحتي"]
});
Sim.links=false;
'''
tabs = [("guide", "tab_guide"), ("fushati", "tab_fushati"), ("fadmin", "tab_fadmin"), ("agent", "tab_agent"), ("bus", "tab_bus"), ("track", "tab_track"), ("imp", "tab2"), ("rev", "tab3")]
nav = "".join('<button role="tab" data-tab="%s" aria-selected="%s" data-i="%s"></button>' % (i, "true" if n == 0 else "false", k) for n, (i, k) in enumerate(tabs))
panes = "".join('<section id="%s" class="pane%s"><div data-mod="%s"></div></section>\n' % (i, " on" if n == 0 else "", i) for n, (i, k) in enumerate(tabs[:6]))
impl = rd(here / "impact-rev.html")
imprev = rd(here / "impact-rev.js")
meta = "Interactive bilingual (English and Arabic) lab for a school management and school cafeteria platform. Learn how the simulations work, then walk through six simulated flows on phones: a cafeteria purchase by a parent and an employee, a cafeteria manager adding products with an employee, a Student Affairs agent's day, a school bus trip with parent, driver and transport manager, and live tracking with the safe-driving score. Also estimate staff time saved and test a five year revenue and return model. Uses sample data only."
html = '''<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Khotwa and Fushati lab</title>
<meta name="claude:search" content="%s">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Readex+Pro:wght@300..700&display=swap">
<style>
%s</style>
</head>
<body>
<header class="top"><div class="wrap">
 <div class="brand"><div class="mark" aria-hidden="true"><i></i><i></i><i></i></div>
  <div><h1 data-i="hdr_title"></h1><p data-i="hdr_sub"></p></div></div>
 <div class="lang" role="group" aria-label="Language"><button data-lang="en" aria-pressed="true">English</button><button data-lang="ar" aria-pressed="false">العربية</button></div>
</div></header>
<div class="banner"><div class="wrap"><b data-i="sample_tag"></b><span data-i="sample_banner"></span></div></div>
<main class="wrap">
 <nav class="tabs" role="tablist">%s</nav>
%s%s</main>
<script>
(function(){
"use strict";
%s
%s
})();
(function(){
%s
})();
Sim.start("en");
document.title=Sim.t("page_title");
Sim.onLang.push(function(){document.title=Sim.t("page_title")});
</script>
</body>
</html>
''' % (meta, css, nav, panes, impl, js, shell, imprev.replace("(function () {", "(function () {", 1))
pathlib.Path(sys.argv[1]).write_text(html, encoding="utf-8")
print("wrote", sys.argv[1], len(html))
