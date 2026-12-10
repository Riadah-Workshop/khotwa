
import {useLocale,UiText} from './locale';

'use client';
import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {FileText,Download,X} from 'lucide-react';
import {messagePrintSummary} from '../lib/message-print-summary';
import SchoolIdentity from './school-identity';
import type {Message} from './messages-panel';
import {formatDateTime} from '../lib/dates';
const labels:Record<string,string>={new:'جديد',processing:'قيد المعالجة',done:'تمت المعالجة'};
const stamp=formatDateTime;
export default function MessagePrintPreview({message,settings,onClose}:{message:Message;settings:Record<string,string>;onClose:()=>void}){const {ui,language}=useLocale();
 const printing=messagePrintSummary(message);
 const sheet=useRef<HTMLElement>(null),[ready,setReady]=useState(false),[warning,setWarning]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{let live=true;const oldOverflow=document.body.style.overflow;document.body.classList.add('message-print-mode');document.body.style.overflow='hidden';
  const images=Array.from(sheet.current?.querySelectorAll('img')||[]);const wait=(img:HTMLImageElement)=>img.complete?Promise.resolve(img.naturalWidth>0):new Promise<boolean>(resolve=>{img.addEventListener('load',()=>resolve(true),{once:true});img.addEventListener('error',()=>resolve(false),{once:true});});
  Promise.all([document.fonts?.ready||Promise.resolve(),...images.map(wait)]).then(values=>{if(live){setReady(true);if(values.some(v=>v===false))setWarning('تعذر تحميل بعض الصور. يمكنك طباعة النص أو إعادة فتح العرض لتحميل المرفق.');}});
  return()=>{live=false;document.body.classList.remove('message-print-mode');document.body.style.overflow=oldOverflow;};
 },[]);
 async function pdf(){setBusy(true);setError('');try{const {downloadMessagePdf}=await import('../lib/message-pdf');await downloadMessagePdf(message,settings);}catch(e){setError(e instanceof Error?e.message:'تعذر تجهيز ملف PDF');}finally{setBusy(false);}}
 return createPortal(<div className="message-print-portal" role="dialog" aria-modal="true" aria-labelledby="message-print-heading"><div className="message-print-controls no-print"><button className="primary" disabled={!ready||busy} onClick={()=>window.print()}><FileText size={17}/>{ready?ui("طباعة العرض"):ui("جارٍ تجهيز الصور…")}</button><button className="secondary" disabled={busy} onClick={pdf}><Download size={17}/>{busy?ui("جارٍ تجهيز PDF…"):ui("تنزيل PDF للطباعة")}</button><button className="ghost" disabled={busy} onClick={onClose}><X size={17}/><UiText text={"إغلاق العرض"}/></button><p className="small muted"><UiText text={"افتح ملف PDF ثم اختر مشاركة ← طباعة. يبقى العرض مفتوحًا بعد الطباعة أو إلغائها."}/></p>{warning&&<p role="status" className="small muted">{ui(warning)}</p>}{error&&<p role="alert" className="alert error">{ui(error)}</p>}</div><section ref={sheet} className="panel message-print-target"><SchoolIdentity national school={settings.school}/><h1 id="message-print-heading"><UiText text={"عرض موجز لمدير المدرسة"}/></h1><dl className="message-print-meta"><div><dt><UiText text={"الطالب"}/></dt><dd>{printing.studentName}</dd></div><div><dt><UiText text={"صفة المرسل"}/></dt><dd>{printing.senderRole||ui('غير محدد')}</dd></div><div><dt><UiText text={"جوال ولي الأمر"}/></dt><dd dir="ltr">{printing.phone||ui('غير مسجل')}</dd></div><div><dt><UiText text={"الصف"}/></dt><dd>{printing.grade}</dd></div><div><dt><UiText text={"نوع الموضوع"}/></dt><dd>{printing.kind}</dd></div>{printing.teacherName&&<div><dt><UiText text={"المعلّم"}/></dt><dd>{printing.teacherName}</dd></div>}<div><dt><UiText text={"تاريخ الاستلام"}/></dt><dd>{stamp(printing.createdAt,language)}</dd></div><div><dt><UiText text={"حالة المعالجة"}/></dt><dd>{ui(labels[printing.status])}</dd></div></dl><h2><UiText text={"ملخص الرسالة الواردة"}/></h2><p className="message-details">{printing.details}</p>{printing.attachmentKey&&<div className="message-attachment"><h2><UiText text={"الصورة المرفقة"}/></h2><img src={'/api/messages?attachment='+printing.id} alt={ui("مرفق ولي الأمر")}/></div>}<h2><UiText text={"الإجراء والملاحظات"}/></h2><p className="message-details">{printing.notes||ui('لم يُوثّق إجراء بعد؛ يعرض الموضوع للمراجعة.')}</p>{printing.actor&&<p className="small muted"><UiText text={"آخر إجراء: "}/>{printing.actor} • {stamp(printing.updatedAt,language)}</p>}<div className="report-signature"><span><UiText text={"وكيل شؤون الطلاب: "}/>{settings.deputy||'________________'}</span><span><UiText text={"مدير المدرسة: "}/>{settings.principal||'________________'}</span></div><footer><UiText text={"خطوة • عرض موجز للاستخدام الإداري — التفاصيل الكاملة محفوظة في الرسالة الأصلية."}/></footer></section></div>,document.body);
}
