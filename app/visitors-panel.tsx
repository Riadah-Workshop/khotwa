
import {useLocale,UiText} from './locale';
 'use client';
import {canBackgroundRefresh} from '../lib/refresh-activity';
import {readApiResponse} from '../lib/client-api';
import {useEffect,useState} from 'react';
import {Eye,DatabaseBackup,ExternalLink,FileSpreadsheet,LogOut,MessageCircle,Power,Printer,QrCode,RefreshCw,RotateCw,UserPlus,XCircle} from 'lucide-react';
import {ActionMenu} from './ui/action-menu';
import './visitors.css';
import QRCode from 'qrcode';
import SchoolIdentity from './school-identity';
import VisitorGuidance from './visitor-guidance';
import {SheetBack} from './ui/sheet';
import {formatDateTimeShort,riyadhDayOf} from '../lib/dates';
import {csvQuote,downloadText as download} from '../lib/download';
export type Visit={id:string;name:string;phone:string;reason:string;target:string;hasChild:number;childName:string;childClass:string;status:string;createdAt:string;enteredAt:string;meetingAt:string;leftAt:string;notes:string;studentId:string;revision:number;source:string;details?:string};
type Student={id:string;name:string;grade:string;classroom:string;active:number};
const LABELS:Record<string,string>={waiting:'بانتظار الدخول',inside:'داخل المدرسة',met:'تمت المقابلة',left:'غادر المدرسة',cancelled:'أُلغي الطلب'};
// The colour of each state (the design kit's tones) and the one step that moves a visit forward.
const TONES:Record<string,string>={waiting:'amber',inside:'green',met:'blue',left:'slate',cancelled:'red'};
const NEXT:Record<string,{label:string;to:string}|undefined>={waiting:{label:'تأكيد الدخول',to:'inside'},inside:{label:'تمت المقابلة',to:'met'},met:{label:'تسجيل الخروج',to:'left'}};
const REASONS=['سؤال عن طالب','تسجيل طالب','استئذان طالب','خلل في منصة مدرستي أو نور','استدعاء إدارة المدرسة','متابعة مستوى الطالب','مقابلة معلم','أخرى'];
const day=riyadhDayOf;
const stamp=(s:string,language:'ar'|'en'='ar')=>s?formatDateTimeShort(s,language):'—';
export {useVisitorCount} from './notification-counts';
export default function VisitorsPanel({students,settings,onPrepare}:{students:Student[];settings:Record<string,string>;onPrepare:(v:Visit,s:Student)=>void}){const {ui,language}=useLocale();
 const [guidance,setGuidance]=useState<Visit|null>(null);
 const [rows,setRows]=useState<Visit[]>([]),[error,setError]=useState(''),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[from,setFrom]=useState(day()),[to,setTo]=useState(day()),[status,setStatus]=useState(''),[url,setUrl]=useState(''),[qr,setQr]=useState<{url:string;src:string}>({url:'',src:''}),[portal,setPortal]=useState<{enabled:boolean}|null>(null),[print,setPrint]=useState<'qr'|'report'|'guidance'|null>(null),[selected,setSelected]=useState<Visit|null>(null),[notes,setNotes]=useState(''),[studentId,setStudentId]=useState(''),[manual,setManual]=useState(false),[events,setEvents]=useState<any[]>([]),[form,setForm]=useState({name:'',phone:'',reason:REASONS[0],target:'',hasChild:false,childName:'',childClass:''});
 async function load(){try{const r=await fetch('/api/visits?'+new URLSearchParams({from,to}),{cache:'no-store'}),v:any=await readApiResponse(r);if(!r.ok)throw new Error(v.error);setRows(v.visits);setUrl(v.portalUrl||(v.portalPath&&/^https?:$/.test(window.location.protocol)?window.location.origin+v.portalPath:''));setPortal(v.portal||null);if(v.truncated)setNotice('الكشف يعرض أول 1000 زيارة؛ ضيّق الفترة أو نزّل النسخة الكاملة.');}catch(e){setError(e instanceof Error?e.message:'تعذر الاتصال');}}
 useEffect(()=>{load();const t=setInterval(()=>{if(canBackgroundRefresh())load();},15000);return()=>clearInterval(t);},[from,to]);
 useEffect(()=>{if(url)QRCode.toDataURL(url,{width:650,margin:4,errorCorrectionLevel:'M'}).then(src=>setQr({url,src})).catch(()=>setError('تعذر تجهيز رمز QR'));},[url]);
 useEffect(()=>{if(!print)return;const clean=()=>{document.body.classList.remove('visitor-print-mode');setPrint(null);};document.body.classList.add('visitor-print-mode');window.addEventListener('afterprint',clean);const t=setTimeout(()=>window.print(),200);return()=>{clearTimeout(t);window.removeEventListener('afterprint',clean);document.body.classList.remove('visitor-print-mode');};},[print]);
 async function send(payload:any){setBusy(true);setError('');setNotice('');try{const r=await fetch('/api/visits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)}),v:any=await readApiResponse(r);if(!r.ok)throw new Error(v.error);setSelected(null);await load();setNotice('تم حفظ بيانات الزيارة');return true;}catch(e){setError(e instanceof Error?e.message:'تعذر الحفظ');return false;}finally{setBusy(false);}}
 async function change(v:Visit,status:string){await send({op:'update',id:v.id,revision:v.revision,status});}
 async function open(v:Visit){setSelected(v);setNotes(v.notes);setStudentId(v.studentId);setEvents([]);try{const r=await fetch('/api/visits?events='+v.id);const d:any=await readApiResponse(r);if(r.ok)setEvents(d.events||[]);}catch{}}
 async function backup(){setBusy(true);try{const r=await fetch('/api/visits?backup=1'),v:any=await readApiResponse(r);if(!r.ok)throw new Error(v.error);download('visitors-backup-'+day()+'.json',JSON.stringify(v,null,2));setNotice('تم تنزيل نسخة كاملة من الزيارات وسجل الإجراءات');}catch(e){setError(e instanceof Error?e.message:'تعذر النسخ');}finally{setBusy(false);}}
 async function portalOp(op:'portal-enable'|'portal-rotate'|'portal-disable'){setBusy(true);setError('');setNotice('');try{const r=await fetch('/api/visits',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op})}),v:{error?:string}=await readApiResponse(r);if(!r.ok)throw new Error(v.error);await load();setNotice(op==='portal-enable'?'تم تفعيل بوابة الزوار':op==='portal-rotate'?'تم تغيير الرمز. اطبع الرمز الجديد وأزل القديم.':'تم إيقاف بوابة الزوار');}catch(e){setError(e instanceof Error?e.message:'تعذر تنفيذ العملية');}finally{setBusy(false);}}
 const portalOn=!!portal?.enabled,qrSrc=url&&qr.url===url?qr.src:'';
 const filtered=rows.filter(v=>!status||v.status===status);
 function csv(){download('visitors-'+day()+'.csv','\uFEFF'+[['الزائر','الجوال','سبب الزيارة','المطلوب مقابلته','الابن','الصف','الحالة','الطلب','الدخول','المقابلة','الخروج','الملاحظات','التفاصيل'],...filtered.map(v=>[v.name,v.phone,v.reason,v.target,v.childName,v.childClass,LABELS[v.status],stamp(v.createdAt,language),stamp(v.enteredAt,language),stamp(v.meetingAt,language),stamp(v.leftAt,language),v.notes,v.details||''])].map(r=>r.map(csvQuote).join(',')).join('\r\n'),'text/csv;charset=utf-8');}
 return <div className="visitor-area">
 {error&&<div role="alert" className="alert error no-print">{ui(error)}<button onClick={()=>setError('')}>×</button></div>}
 {notice&&<p role="status" className="alert success no-print">{ui(notice)}</p>}
 <section className="panel no-print visitor-head">
  <div className="section-head">
   <h2><UiText text={"زوار المدرسة"}/></h2>
   <div className="visitor-head-actions">
    <button className="primary" onClick={()=>setManual(true)}><UserPlus size={18}/><UiText text={"تسجيل زائر"}/></button>
    <ActionMenu label={ui('المزيد')} actions={[
     {label:ui('تحديث'),icon:<RefreshCw size={18}/>,disabled:busy,onSelect:()=>{setError('');load();}},
     {label:ui('طباعة الكشف / PDF'),icon:<Printer size={18}/>,onSelect:()=>setPrint('report')},
     {label:ui('تصدير CSV'),icon:<FileSpreadsheet size={18}/>,onSelect:csv},
     {label:ui('نسخة احتياطية'),icon:<DatabaseBackup size={18}/>,disabled:busy,onSelect:backup},
    ]}/>
   </div>
  </div>
  <div className="visitor-chips" role="group" aria-label={ui('حالة الزيارة')}>
   <button type="button" className="visitor-chip" data-tone="slate" aria-pressed={!status} onClick={()=>setStatus('')}>{ui('الكل')} <b>{rows.length}</b></button>
   {Object.entries(LABELS).map(([k,v])=><button type="button" key={k} className="visitor-chip" data-tone={TONES[k]} aria-pressed={status===k} onClick={()=>setStatus(status===k?'':k)}>{ui(v)} <b>{rows.filter(r=>r.status===k).length}</b></button>)}
  </div>
  <div className="visitor-dates">
   <label><span><UiText text={"من تاريخ"}/></span><input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
   <label><span><UiText text={"إلى تاريخ"}/></span><input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
   <button type="button" className="ghost" onClick={()=>{setFrom('');setTo('');}}><UiText text={"كل الزيارات"}/></button>
  </div>
 </section>
 <section className={'panel no-print visitor-portal '+(portalOn?'is-on':'is-off')}>
  <span className="visitor-portal-icon" aria-hidden="true"><QrCode size={22}/></span>
  <div className="visitor-portal-text">
   <b><UiText text={"بوابة الزوار"}/></b> <span className="visitor-state" data-tone={portalOn?'green':'slate'}>{portalOn?ui('مفعّلة'):ui('متوقفة')}</span>
   <p className="muted small">{portalOn?ui('نموذج عام دون حساب، والمتابعة هنا للمصرح لهم. تعبئة النموذج لا تثبت الدخول؛ أكّده عند البوابة.'):ui('بوابة الزوار متوقفة. فعّلها لتحصل على رمز QR خاص بمدرستك؛ يمسحه الزائر ويسجل طلبه وتظهر الطلبات هنا.')}</p>
   {portalOn&&url&&<p className="small visitor-portal-url" dir="ltr">{url}</p>}
  </div>
  <div className="visitor-portal-actions">
   {!portalOn&&<button className="primary" disabled={busy} onClick={()=>portalOp('portal-enable')}><Power size={18}/><UiText text={"تفعيل البوابة"}/></button>}
   {portalOn&&<>
    <button className="primary" disabled={!qrSrc} onClick={()=>setPrint('qr')}><Printer size={18}/><UiText text={"طباعة رمز QR"}/></button>
    <a className="secondary" href={url||undefined} target="_blank" rel="noopener noreferrer"><ExternalLink size={18}/><UiText text={"فتح النموذج"}/></a>
    <ActionMenu label={ui('خيارات البوابة')} actions={[
     {label:ui('تجديد الرمز'),icon:<RotateCw size={18}/>,disabled:busy,confirm:{message:ui('سيتوقف الرمز المطبوع حاليًا عن العمل، وستحتاج إلى طباعة الرمز الجديد.'),yes:ui('نعم، تابع'),no:ui('إلغاء')},onSelect:()=>portalOp('portal-rotate')},
     {label:ui('إيقاف البوابة'),icon:<Power size={18}/>,tone:'red',disabled:busy,confirm:{message:ui('سيتوقف الرمز ولن يتمكن الزوار من إرسال طلبات حتى تفعّل البوابة من جديد.'),yes:ui('نعم، تابع'),no:ui('إلغاء')},onSelect:()=>portalOp('portal-disable')},
    ]}/>
   </>}
  </div>
 </section>
 <section className="panel no-print visitor-list">
  <div className="section-head"><h2><UiText text={"الزيارات"}/></h2><span className="small muted">{filtered.length} <UiText text={" زيارة • "}/>{from||ui('بداية السجل')} <UiText text={" إلى "}/>{to||ui('اليوم')}</span></div>
  {filtered.map(v=>{
   const next=NEXT[v.status];
   const times=([['الطلب',v.createdAt],['الدخول',v.enteredAt],['المقابلة',v.meetingAt],['الخروج',v.leftAt]] as [string,string][]).filter(x=>x[1]);
   return <article key={v.id} className="visit-card" data-tone={TONES[v.status]}>
    <div className="visit-main">
     <div className="visit-title"><b>{v.name}</b><span className="visitor-state" data-tone={TONES[v.status]}>{ui(LABELS[v.status])}</span></div>
     <p className="visit-meta"><span dir="ltr">{v.phone}</span> • {v.source==='qr'?ui("سُجل عبر QR"):ui("سُجل عند البوابة")}</p>
     <p className="visit-reason">{v.reason}{v.target?<> — {v.target}</>:null}</p>
     {v.details&&<p className="visit-meta">{v.details}</p>}
     {v.hasChild?<p className="visit-meta"><UiText text={"ولي أمر: "}/><b>{v.childName}</b>{v.childClass?<> • {v.childClass}</>:null} • {v.studentId?ui("تمت مطابقة الطالب"):ui("يحتاج مطابقة")}</p>:<p className="visit-meta"><UiText text={"زائر آخر"}/></p>}
     {v.notes&&<p className="visit-notes">{v.notes}</p>}
     <p className="visit-times">{times.map(([k,t])=><span key={k}><small>{ui(k)}</small> {stamp(t,language)}</span>)}</p>
    </div>
    <div className="visit-actions">
     {next&&<button className="primary" disabled={busy} onClick={()=>change(v,next.to)}>{ui(next.label)}</button>}
     <ActionMenu label={ui('خيارات الزيارة')} small actions={[
      {label:ui('عرض الزيارة والملاحظات'),icon:<Eye size={18}/>,disabled:busy,onSelect:()=>open(v)},
      {label:ui('بطاقة إرشاد / واتساب'),icon:<MessageCircle size={18}/>,disabled:busy,onSelect:()=>{setSelected(null);setGuidance(v);}},
      {label:ui('تسجيل الخروج'),icon:<LogOut size={18}/>,hidden:v.status!=='inside',disabled:busy,onSelect:()=>change(v,'left')},
      {label:ui('إلغاء الطلب'),icon:<XCircle size={18}/>,tone:'red',hidden:v.status!=='waiting',disabled:busy,separatorBefore:true,confirm:{message:ui('إلغاء طلب هذا الزائر؟'),yes:ui('نعم، إلغاء'),no:ui('رجوع')},onSelect:()=>change(v,'cancelled')},
     ]}/>
    </div>
   </article>;
  })}
  {!filtered.length&&<p className="empty"><UiText text={"لا توجد زيارات في الفترة المحددة."}/></p>}
 </section>
 {print==='report'&&<section className="panel visitor-report visitor-print-target"><SchoolIdentity national school={settings.school}/><h2><UiText text={"سجل زوار المدرسة"}/></h2><p className="small muted">{from||ui('بداية السجل')} <UiText text={" إلى "}/>{to||ui('اليوم')} • {filtered.length} <UiText text={" زيارة • "}/>{status?ui(LABELS[status]):ui("جميع الحالات")}</p><div className="report-counts">{Object.entries(LABELS).map(([k,v])=><span key={k}>{ui(v)}: <b>{rows.filter(r=>r.status===k).length}</b></span>)}</div><div className="table-wrap"><table data-khotwa-table="visitors-panel-1"><thead><tr><th><UiText text={"الزائر / الجوال"}/></th><th><UiText text={"سبب الزيارة / الابن"}/></th><th><UiText text={"الحالة والأوقات"}/></th><th><UiText text={"الملاحظات"}/></th></tr></thead><tbody>{filtered.map(v=><tr key={v.id}><td><b>{v.name}</b><small dir="ltr">{v.phone}</small><small>{v.source==='qr'?ui("سُجل عبر QR"):ui("سُجل عند البوابة")}</small></td><td>{v.reason}<small>{v.target}</small>{v.details&&<small>{v.details}</small>}{v.hasChild?<><UiText text={"ولي أمر: "}/>{v.childName}<small>{v.childClass} {v.studentId?ui("• تمت مطابقة الطالب"):ui("• يحتاج مطابقة")}</small></>:<small><UiText text={"زائر آخر"}/></small>}</td><td><b>{ui(LABELS[v.status])}</b><small><UiText text={"الطلب: "}/>{stamp(v.createdAt,language)}</small>{v.enteredAt&&<small><UiText text={"الدخول: "}/>{stamp(v.enteredAt,language)}</small>}{v.meetingAt&&<small><UiText text={"المقابلة: "}/>{stamp(v.meetingAt,language)}</small>}{v.leftAt&&<small><UiText text={"الخروج: "}/>{stamp(v.leftAt,language)}</small>}</td><td>{v.notes||'—'}</td></tr>)}</tbody></table></div></section>}
 {print==='qr'&&<section className="visitor-qr-sheet visitor-print-target"><SchoolIdentity national school={settings.school}/><h1><UiText text={"أهلًا بزوار المدرسة"}/></h1><h2><UiText text={"امسح الرمز وسجّل زيارتك"}/></h2>{qrSrc&&<img className="visitor-qr" src={qrSrc} alt={ui("رمز QR لتسجيل زيارة المدرسة")}/>}<ol><li><UiText text={"افتح كاميرا جوالك وامسح الرمز."}/></li><li><UiText text={"أدخل بياناتك وسبب الزيارة."}/></li><li><UiText text={"راجع مسؤول البوابة لتأكيد الدخول."}/></li></ol><p><UiText text={"لا تحتاج إلى حساب أو تسجيل دخول."}/></p><p className="note-card"><UiText text={"تسجيل الطلب لا يُعد إذنًا بالدخول."}/><br/><UiText text={"إذا تعذر المسح، اطلب المساعدة من مسؤول البوابة."}/></p><small dir="ltr">{url}</small><footer><UiText text={"خطوة • ________________ — وكيل شؤون الطلاب"}/></footer></section>}{selected&&<div className="modal-backdrop no-print"><section className="modal"><SheetBack onClick={()=>setSelected(null)}/><h2><UiText text={"زيارة "}/>{selected.name}</h2><p>{selected.reason} • {ui(LABELS[selected.status])}</p><p className="small"><UiText text={"اسم الابن كما كتبه الزائر: "}/>{selected.childName||'—'} • {selected.childClass}</p>{selected.details&&<p className="small"><UiText text={"تفاصيل الزائر: "}/>{selected.details}</p>}{selected.hasChild===1&&<label className="field"><UiText text={"مطابقة الابن من دليل المدرسة"}/><select value={studentId} onChange={e=>setStudentId(e.target.value)}><option value=""><UiText text={"لم تتم المطابقة"}/></option>{students.map(s=><option value={s.id} key={s.id}>{s.name} — {s.grade} / {s.classroom}</option>)}</select></label>}<label className="field"><UiText text={"الملاحظات / نتيجة المقابلة"}/><textarea maxLength={3000} value={notes} onChange={e=>setNotes(e.target.value)}/></label><div className="actions"><button className="primary" disabled={busy} onClick={()=>send({op:'update',id:selected.id,revision:selected.revision,notes,studentId})}><UiText text={"حفظ الملاحظات والربط"}/></button>{selected.studentId&&selected.hasChild===1&&<button className="secondary" onClick={()=>{const s=students.find(s=>s.id===selected.studentId);if(s){setSelected(null);onPrepare(selected,s);}}}><UiText text={"تجهيز حالة زيارة ولي الأمر"}/></button>}<button className="secondary" onClick={()=>{setGuidance(selected);setSelected(null);}}><UiText text={"بطاقة إرشاد / واتساب"}/></button><button className="ghost" onClick={()=>setSelected(null)}><UiText text={"إغلاق"}/></button></div><p className="small muted"><UiText text={"احفظ المطابقة أولًا. تجهيز الحالة يفتح نموذجًا للمراجعة ولا يحفظ حالة تلقائيًا."}/></p><details><summary><UiText text={"سجل إجراءات الزيارة"}/></summary>{events.map(e=><p key={e.id} className="small">{stamp(e.at,language)} • {e.actor}<br/>{e.summary}</p>)}</details></section></div>}{guidance&&<VisitorGuidance key={guidance.id} visit={guidance} school={settings.school} printing={print==='guidance'} onPrint={()=>setPrint('guidance')} onClose={()=>{setGuidance(null);setPrint(null);}}/>}{manual&&<div className="modal-backdrop no-print"><section className="modal"><SheetBack onClick={()=>setManual(false)}/><h2><UiText text={"تسجيل زائر عند البوابة"}/></h2><form onSubmit={async e=>{e.preventDefault();if(await send({...form,op:'create',id:crypto.randomUUID()})){setManual(false);setForm({name:'',phone:'',reason:REASONS[0],target:'',hasChild:false,childName:'',childClass:''});}}}><label className="field"><UiText text={"الاسم"}/><input required maxLength={120} value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label><label className="field"><UiText text={"الجوال"}/><input required type="tel" maxLength={20} value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label><label className="field"><UiText text={"سبب الزيارة"}/><select value={form.reason} onChange={e=>setForm({...form,reason:e.target.value})}>{REASONS.map(x=><option key={x} value={x}>{ui(x)}</option>)}</select></label><label className="field"><UiText text={"الشخص المطلوب / توضيح السبب"}/><input required={form.reason==='أخرى'} maxLength={200} value={form.target} onChange={e=>setForm({...form,target:e.target.value})}/></label><label><input type="checkbox" checked={form.hasChild} onChange={e=>setForm({...form,hasChild:e.target.checked})}/> <UiText text={" لديه ابن بالمدرسة"}/></label>{form.hasChild&&<><label className="field"><UiText text={"اسم الابن"}/><input required maxLength={120} value={form.childName} onChange={e=>setForm({...form,childName:e.target.value})}/></label><label className="field"><UiText text={"صف الابن — اختياري"}/><input placeholder={ui("مثال: الرابع أو الخامس أو السادس")} maxLength={50} value={form.childClass} onChange={e=>setForm({...form,childClass:e.target.value})}/></label></>}<p className="small muted"><UiText text={"أخبر الزائر بحفظ البيانات لتنظيم زيارته. يتم التحقق من الهوية عند البوابة."}/></p><div className="actions"><button className="primary" disabled={busy}><UiText text={"تسجيل الطلب"}/></button><button type="button" className="ghost" onClick={()=>setManual(false)}><UiText text={"إلغاء"}/></button></div></form></section></div>}</div>;
}
