/* Impact and revenue tabs of the Lab. They keep their own dictionary so their short keys never clash with the simulation modules. */
(function () {
"use strict";
var $=function(s){return document.querySelector(s)},$$=function(s){return Array.prototype.slice.call(document.querySelectorAll(s))};
var I={
imp_h:["Estimate the staff time saved","قدّر الوقت الموفَّر على الكوادر"],imp_note:["Planning assumptions, not measured results. Replace them with your school’s numbers.","افتراضات تخطيطية وليست نتائج مقاسة. استبدلها بأرقام مدرستك."],
days:["School days per year","أيام الدراسة في السنة"],rate:["Staff cost per hour (SAR)","تكلفة ساعة العمل (ر.س)"],
t_att:["Attendance recording and consolidation","رصد الحضور وتجميعه"],t_com:["Parent communication about absence","التواصل مع أولياء الأمور بشأن الغياب"],t_caf:["Cafeteria cash counting and reconciliation","عدّ نقد المقصف ومطابقته"],t_rep:["Report preparation","إعداد التقارير"],
today:["Today","اليوم"],withk:["With Khotwa and Fushati","مع خطوة وفسحتي"],min:["min/day","دقيقة/يوم"],
r_red:["Less daily admin time","انخفاض وقت العمل الإداري اليومي"],r_hours:["Hours saved per year","ساعات موفَّرة في السنة"],r_val:["Staff time value per year","قيمة وقت العاملين في السنة"],
cash_h:["Cash handling in the cafeteria","التعامل مع النقد في المقصف"],sales:["Daily cafeteria sales (SAR)","مبيعات المقصف اليومية (ر.س)"],share:["Paid from the wallet (%)","المدفوع من المحفظة (%)"],cash_day:["Cash handled per day","النقد المتداول يوميًا"],cash_cut:["Less cash handled","انخفاض النقد المتداول"],
rev_h:["Revenue and return model","نموذج الإيرادات والعائد"],rev_note:["Illustrative planning model. Prices, costs and growth are proposals to validate, not results. Excludes VAT, zakat, churn and financing costs.","نموذج تخطيطي توضيحي. الأسعار والتكاليف والنمو مقترحات للتحقق وليست نتائج. لا يشمل ضريبة القيمة المضافة والزكاة والانسحاب وتكاليف التمويل."],
s_c:["Conservative","متحفظ"],s_r:["Realistic","واقعي"],s_o:["Optimistic","متفائل"],
price:["Khotwa price per student per month (SAR)","سعر خطوة للطالب شهريًا (ر.س)"],studs:["Students per school","عدد الطلاب في المدرسة"],attach:["Schools that also use a Fushati cafeteria (%)","المدارس التي لديها مقصف فسحتي (%)"],cafe_sub:["Cafeteria subscription per year (SAR)","اشتراك المقصف سنويًا (ر.س)"],onb:["Onboarding and support per new school (SAR)","التهيئة والدعم لكل مدرسة جديدة (ر.س)"],varp:["Support and sales cost (% of revenue)","تكلفة الدعم والمبيعات (% من الإيراد)"],
year:["Year","السنة"],fixed:["Fixed cost (SAR thousand)","تكاليف ثابتة (ألف ر.س)"],schools_end:["Schools at year end","المدارس في نهاية السنة"],
r_sch:["Schools","المدارس"],r_arr:["ARR at year end","الإيراد السنوي المتكرر"],r_mrr:["MRR at year end","الإيراد الشهري المتكرر"],r_rev:["Revenue","الإيرادات"],r_cost:["Costs","التكاليف"],r_net:["Net result","صافي النتيجة"],r_cum:["Cumulative net","صافي تراكمي"],
peak:["Peak funding need","أعلى احتياج تمويلي"],payback:["Payback year","سنة الاسترداد"],roi5:["Return on peak funding, 5 years","العائد على أعلى تمويل، 5 سنوات"],none:["Not within 5 years","لا يتحقق خلال 5 سنوات"],
matrix_h:["Annual recurring revenue by schools and students","الإيراد السنوي المتكرر حسب عدد المدارس والطلاب"],per_school:["Revenue per school per year","الإيراد لكل مدرسة سنويًا"],chart_l:["Cumulative net result by year (SAR)","صافي النتيجة التراكمي حسب السنة (ر.س)"]
};
I.schools_l=["Schools","المدارس"];I.students_l=["Students per school","الطلاب لكل مدرسة"];
function t(k){var v=I[k];return v?v[Sim.lang==="ar"?1:0]:Sim.t(k)}
var fmt=Sim.fmt,sar=Sim.sar;
function short(n){var a=Math.abs(n),s=n<0?"-":"";if(a>=1e6)return s+(a/1e6).toFixed(2)+"M";if(a>=1e3)return s+Math.round(a/1e3)+"k";return s+Math.round(a)}
/* impact */
var TASKS=[["att",75,30],["com",60,20],["caf",45,15],["rep",30,10]];
var IM={days:180,rate:60,sales:3000,share:85,t:TASKS.map(function(x){return [x[1],x[2]]})};
function buildImpact(){var h="";TASKS.forEach(function(x,i){h+='<div class="task"><b>'+t("t_"+x[0])+'</b>'
 +'<div class="field" style="margin:8px 0 0"><label>'+t("today")+'</label><div class="rr"><input type="range" data-t="'+i+'" data-w="0" min="0" max="180" step="5" value="'+IM.t[i][0]+'"><span class="val" id="tv'+i+'0"></span></div></div>'
 +'<div class="field" style="margin:4px 0 0"><label>'+t("withk")+'</label><div class="rr"><input type="range" data-t="'+i+'" data-w="1" min="0" max="180" step="5" value="'+IM.t[i][1]+'"><span class="val" id="tv'+i+'1"></span></div></div>'
 +'<div class="bars"><div class="bar" id="tb'+i+'0"></div><div class="bar n" id="tb'+i+'1"></div></div></div>'});
 $("#tasks").innerHTML=h;calcImpact()}
function calcImpact(){
 var b=0,a=0;IM.t.forEach(function(x,i){b+=x[0];a+=x[1];
  [0,1].forEach(function(w){var v=$("#tv"+i+w),bar=$("#tb"+i+w);if(v)v.textContent=x[w]+" "+t("min");if(bar)bar.style.width=(x[w]/180*100)+"%"})});
 var red=b?(b-a)/b*100:0,hrs=(b-a)*IM.days/60;
 $("#v-days").textContent=IM.days;$("#v-rate").textContent=IM.rate;$("#v-sales").textContent=fmt(IM.sales);$("#v-share").textContent=IM.share+"%";
 $("#ikpi").innerHTML='<div class="kpi"><b>'+fmt(red)+'%</b><span>'+t("r_red")+'</span></div><div class="kpi"><b>'+fmt(hrs)+'</b><span>'+t("r_hours")+'</span></div><div class="kpi a"><b>'+sar(hrs*IM.rate,0)+'</b><span>'+t("r_val")+'</span></div>';
 var cash=IM.sales*(1-IM.share/100);
 $("#ckpi").innerHTML='<div class="kpi"><b>'+sar(cash,0)+'</b><span>'+t("cash_day")+'</span></div><div class="kpi a"><b>'+IM.share+'%</b><span>'+t("cash_cut")+'</span></div>'}
/* revenue */
var SC={c:[5,12,25,40,60],r:[8,25,60,100,150],o:[12,45,120,200,300]};
var P={price:3,studs:500,attach:60,cafe:2400,onb:6000,varp:18,fixed:[180,260,380,500,620],sch:SC.r.slice(),sc:"r"};
function perSchool(studs,price,attach,cafe){return studs*price*12+attach/100*cafe}
function model(){var per=perSchool(P.studs,P.price,P.attach,P.cafe),prev=0,cum=0;
 return P.sch.map(function(e,i){var avg=(prev+e)/2,rev=avg*per,nw=Math.max(0,e-prev),cost=P.fixed[i]*1000+nw*P.onb+P.varp/100*rev,net=rev-cost;cum+=net;var r={e:e,arr:e*per,mrr:e*per/12,rev:rev,cost:cost,net:net,cum:cum};prev=e;return r})}
function buildRevInputs(){
 var f=function(id,key,val,step){return '<div class="field"><label for="'+id+'">'+t(key)+'</label><input type="number" id="'+id+'" value="'+val+'" step="'+step+'" min="0"></div>'};
 $("#rin").innerHTML=f("p-price","price",P.price,0.5)+f("p-studs","studs",P.studs,50)+f("p-attach","attach",P.attach,5)+f("p-cafe","cafe_sub",P.cafe,100)+f("p-onb","onb",P.onb,500)+f("p-varp","varp",P.varp,1)
 +'<p class="hint">'+t("per_school")+': <b id="p-per"></b></p>';
 var s="";[["c","s_c"],["r","s_r"],["o","s_o"]].forEach(function(x){s+='<button data-sc="'+x[0]+'" aria-pressed="'+(P.sc===x[0])+'">'+t(x[1])+'</button>'});
 $("#scen").innerHTML=s}
function calcRev(){
 P.price=Number($("#p-price").value)||0;P.studs=Number($("#p-studs").value)||0;P.attach=Math.min(100,Number($("#p-attach").value)||0);P.cafe=Number($("#p-cafe").value)||0;P.onb=Number($("#p-onb").value)||0;P.varp=Number($("#p-varp").value)||0;
 P.sch=$$(".ys").map(function(el){return Math.max(0,Number(el.value)||0)});P.fixed=$$(".yf").map(function(el){return Number(el.value)||0});
 drawRev()}
function drawRev(){
 var m=model(),per=perSchool(P.studs,P.price,P.attach,P.cafe);$("#p-per").textContent=sar(per,0);
 var head='<thead><tr><th>'+t("year")+'</th>'+m.map(function(_,i){return '<th>'+(i+1)+'</th>'}).join("")+'</tr></thead>';
 var row=function(l,fn,cls){return '<tr><td>'+l+'</td>'+m.map(function(r,i){var v=fn(r,i);return v}).join("")+'</tr>'};
 var body='<tbody>'
 +'<tr><td>'+t("schools_end")+'</td>'+m.map(function(r,i){return '<td><input class="ys" type="number" min="0" value="'+P.sch[i]+'" aria-label="'+t("schools_end")+' '+(i+1)+'"></td>'}).join("")+'</tr>'
 +'<tr><td>'+t("fixed")+'</td>'+m.map(function(r,i){return '<td><input class="yf" type="number" min="0" value="'+P.fixed[i]+'" aria-label="'+t("fixed")+' '+(i+1)+'"></td>'}).join("")+'</tr>'
 +row(t("r_arr"),function(r){return '<td>'+short(r.arr)+'</td>'})+row(t("r_mrr"),function(r){return '<td>'+short(r.mrr)+'</td>'})
 +row(t("r_rev"),function(r){return '<td>'+short(r.rev)+'</td>'})+row(t("r_cost"),function(r){return '<td>'+short(r.cost)+'</td>'})
 +row(t("r_net"),function(r){return '<td class="'+(r.net<0?"neg":"")+'">'+short(r.net)+'</td>'})+row(t("r_cum"),function(r){return '<td class="'+(r.cum<0?"neg":"")+'">'+short(r.cum)+'</td>'})+'</tbody>';
 var focus=document.activeElement&&document.activeElement.className,idx=-1;
 var keep=document.activeElement;var pos=null;
 if(keep&&(keep.classList.contains("ys")||keep.classList.contains("yf"))){pos={c:keep.classList.contains("ys")?"ys":"yf",i:$$("."+(keep.classList.contains("ys")?"ys":"yf")).indexOf(keep)}}
 $("#rt").innerHTML=head+body;
 if(pos){var el=$$("."+pos.c)[pos.i];if(el){el.focus();try{el.setSelectionRange(el.value.length,el.value.length)}catch(e){}}}
 var min=0,peak=0,pay=null;m.forEach(function(r,i){if(r.cum<peak)peak=r.cum;if(pay===null&&r.cum>=0&&i>=0&&m.slice(0,i+1).some(function(x){return x.cum<0}))pay=i+1});
 if(peak===0&&m[0].cum>=0)pay=1;
 var last=m[m.length-1],roi=(peak<0&&last.cum>0)?last.cum/(-peak):null;
 $("#rk").innerHTML='<div class="kpi"><b>'+short(last.arr)+'</b><span>'+t("r_arr")+' (5)</span></div><div class="kpi"><b>'+short(-peak)+'</b><span>'+t("peak")+'</span></div><div class="kpi a"><b>'+(pay?pay:"–")+'</b><span>'+(pay?t("payback"):t("none"))+'</span></div><div class="kpi"><b>'+(roi?roi.toFixed(1)+"×":"–")+'</b><span>'+t("roi5")+'</span></div>';
 /* chart */
 var W=600,H=270,pl=44,pr=10,pt=24,pb=36,vals=m.map(function(r){return r.cum}),mx=Math.max(0,Math.max.apply(null,vals)),mn=Math.min(0,Math.min.apply(null,vals));
 if(mx===mn){mx=1}
 var y=function(v){return pt+(mx-v)/(mx-mn)*(H-pt-pb)},bw=(W-pl-pr)/m.length,svg="";
 svg+='<line x1="'+pl+'" x2="'+(W-pr)+'" y1="'+y(0)+'" y2="'+y(0)+'" stroke="#8A8F86" stroke-width="1"/>';
 m.forEach(function(r,i){var x=pl+i*bw+bw*.2,w=bw*.6,y0=y(0),y1=y(r.cum),top=Math.min(y0,y1),h=Math.max(2,Math.abs(y1-y0));
  svg+='<rect x="'+x+'" y="'+top+'" width="'+w+'" height="'+h+'" rx="4" fill="'+(r.cum<0?"#B9AE92":"#1F9D74")+'"/>';
  svg+='<text x="'+(x+w/2)+'" y="'+(r.cum<0?top+h+16:top-6)+'" text-anchor="middle" font-size="13" fill="#14231C">'+short(r.cum)+'</text>';
  svg+='<text x="'+(x+w/2)+'" y="'+(H-12)+'" text-anchor="middle" font-size="13" fill="#4B5B53">'+(i+1)+'</text>'});
 svg+='<text x="'+pl+'" y="14" font-size="13" fill="#4B5B53" text-anchor="start">'+t("chart_l")+'</text>';
 var c=$("#chart");c.innerHTML=svg;c.setAttribute("aria-label",t("chart_l"));
 /* matrix */
 var Sx=[10,25,50,100,200],Ux=[300,500,800,1200],max=perSchool(1200,P.price,P.attach,P.cafe)*200,mh='<thead><tr><th>'+t("schools_l")+" \\ "+t("students_l")+'</th>'+Ux.map(function(u){return '<th>'+fmt(u)+'</th>'}).join("")+'</tr></thead><tbody>';
 Sx.forEach(function(s){mh+='<tr><td>'+s+'</td>'+Ux.map(function(u){var v=s*perSchool(u,P.price,P.attach,P.cafe),a=.12+.7*v/max;return '<td style="background:rgba(31,157,116,'+a.toFixed(2)+')">'+short(v)+'</td>'}).join("")+'</tr>'});
 $("#mx").innerHTML=mh+'</tbody>';$("#mxn").textContent=t("per_school")+": "+sar(per,0)}
function applyLang(){$$("#imp [data-i], #rev [data-i]").forEach(function(el){el.textContent=t(el.getAttribute("data-i"))});buildImpact();buildRevInputs();drawRev()}
Sim.onLang.push(applyLang);
$("#imp").addEventListener("input",function(e){var el=e.target;
 if(el.id==="i-days")IM.days=Number(el.value);else if(el.id==="i-rate")IM.rate=Number(el.value);else if(el.id==="i-sales")IM.sales=Number(el.value);else if(el.id==="i-share")IM.share=Number(el.value);
 else if(el.getAttribute("data-t")!==null){IM.t[Number(el.getAttribute("data-t"))][Number(el.getAttribute("data-w"))]=Number(el.value)}
 calcImpact()});
$("#rev").addEventListener("input",function(e){if(e.target.tagName==="INPUT")calcRev()});
$("#scen").addEventListener("click",function(e){var b=e.target.closest("[data-sc]");if(!b)return;P.sc=b.getAttribute("data-sc");P.sch=SC[P.sc].slice();buildRevInputs();drawRev()});
})();
