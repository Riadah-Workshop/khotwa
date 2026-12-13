'use client';
import {useLocale,UiText} from './locale';

import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {Printer,Eye,Search,ArrowRight,CheckSquare,FileDown} from 'lucide-react';
import {fileCardPages,fileCardRoster,type FileCardStudent} from '../lib/student-file-cards';
import {flipId} from '../lib/id-selection';

// Student file stickers: a page of the "Students" section, like its sibling tabs (barcodes, admissions…).
// It is not a dialog or an overlay. The sheets are drawn once for the screen (inside the page) and once
// into the body for printing, because printing hides the whole app shell.
function Sheets({pages,school,dir}:{pages:FileCardStudent[][];school:string;dir:'ltr'|'rtl'}){
 const {ui}=useLocale();
 return <>{pages.map((page,i)=><section className="student-file-sheet" key={i} aria-label={ui('ورقة البطاقات ')+(i+1)}>{page.map(s=><article className="student-file-card" key={s.id} dir={dir}><h3 style={{fontSize:s.name.length>80?'11pt':s.name.length>45?'14pt':'18pt'}}>{s.name}</h3><div className="student-file-school">{school||'مدرسة الحرمين الابتدائية بالخبر'}</div></article>)}</section>)}</>;
}

export default function StudentFileCards({students,school}:{students:FileCardStudent[];school:string}){
 const {ui,language}=useLocale();
 const [grade,setGrade]=useState(''),[classroom,setClassroom]=useState(''),[query,setQuery]=useState(''),[selected,setSelected]=useState<Set<string>>(()=>new Set()),[preview,setPreview]=useState<FileCardStudent[][]|null>(null),[ready,setReady]=useState(false),[warning,setWarning]=useState('');
 const content=useRef<HTMLDivElement>(null);
 useEffect(()=>{if(!preview)return;let live=true;setReady(false);setWarning('');document.body.classList.add('student-file-print-mode');
 const images=Array.from(content.current?.querySelectorAll('img')||[]);const waits=images.map(img=>img.complete?Promise.resolve(img.naturalWidth>0):new Promise<boolean>(r=>{img.addEventListener('load',()=>r(true),{once:true});img.addEventListener('error',()=>r(false),{once:true})}));
 Promise.all([document.fonts?.ready||Promise.resolve(),...waits]).then(values=>{if(live){setReady(true);if(values.includes(false))setWarning('تعذر تحميل بعض الشعارات؛ بيانات البطاقات متاحة للطباعة.')}});
 return()=>{live=false;document.body.classList.remove('student-file-print-mode')};},[preview]);
 const active=fileCardRoster(students),grades=[...new Set(active.map(s=>s.grade))],classes=[...new Set(active.filter(s=>!grade||s.grade===grade).map(s=>s.classroom))],visible=fileCardRoster(students,grade,classroom,query),pages=fileCardPages(students,selected),count=pages.flat().length;
 const dir=language==='en'?'ltr':'rtl';
 function toggle(id:string){setSelected(old=>flipId(old,id))}
 if(preview){
  const pdf='/api/student-file-cards?'+new URLSearchParams(preview.flat().map(s=>['id',s.id])).toString();
  return <>
   <section className="panel no-print student-file-controls" data-student-file-cards="preview">
    <div className="section-head"><h2>{ui('معاينة الملصقات')}</h2><span className="tag tone-3">{preview.flat().length} <UiText text={"بطاقة"}/> · {preview.length} <UiText text={"ورقة A4"}/></span></div>
    <p className="muted small"><UiText text={"١٦ ملصقًا في الورقة • عمودان × ٨ صفوف • ١٠٥ × ٣٧ مم"}/></p>
    <div className="actions">
     <button className="primary" disabled={!ready} onClick={()=>window.print()}><Printer size={18}/>{ready?ui('طباعة'):ui('جارٍ تجهيز الطباعة…')}</button>
     <a className="secondary" href={pdf} target="_blank" rel="noopener"><FileDown size={18}/><UiText text={"ملف PDF"}/></a>
     <button className="secondary" onClick={()=>setPreview(null)}><ArrowRight size={18}/><UiText text={"العودة للاختيار"}/></button>
    </div>
    {warning&&<p className="alert" role="status">{ui(warning)}</p>}
    <details className="student-file-help"><summary><UiText text={"إرشادات الطباعة"}/></summary><p className="small muted"><UiText text={"من الجوال: اضغط «ملف PDF» لفتح الملف في صفحة مستقلة، ثم اختر المشاركة لحفظه أو طباعته. لطباعة الملصقات اختر ملف PDF وورق A4 طولي، والحجم الفعلي ١٠٠٪ دون «ملاءمة للصفحة». لطباعة المتصفح اختر أيضًا هوامش «بلا» وأوقف رؤوس الصفحات وتذييلاتها. جرّب ورقة عادية أولًا وطابقها فوق ورقة الملصقات أمام الضوء."}/></p></details>
   </section>
   <div ref={content} className="student-file-sheets student-file-screen no-print"><Sheets pages={preview} school={school} dir={dir}/></div>
   {createPortal(<div className="student-file-print-copy"><div className="student-file-sheets"><Sheets pages={preview} school={school} dir={dir}/></div></div>,document.body)}
  </>;
 }
 return <section className="panel no-print student-file-controls" data-student-file-cards="select">
  <div className="section-head"><h2>{ui('ملصقات ملفات الطلاب')}</h2>{count>0&&<span className="tag tone-3">{count} <UiText text={"محدد"}/></span>}</div>
  <p className="muted small"><UiText text={"ملصقات AS-LSE-1116: اسم الطالب واسم المدرسة فقط، ١٦ ملصقًا في كل ورقة A4 بمقاس ١٠٥ × ٣٧ مم."}/></p>
  <div className="form-grid">
   <label className="field" data-field-tone="sky"><span><UiText text={"الصف"}/></span><select value={grade} onChange={e=>{setGrade(e.target.value);setClassroom('')}}><option value=""><UiText text={"جميع الصفوف"}/></option>{grades.map(g=><option key={g}>{g}</option>)}</select></label>
   <label className="field" data-field-tone="violet"><span><UiText text={"الفصل"}/></span><select value={classroom} onChange={e=>setClassroom(e.target.value)}><option value=""><UiText text={"جميع الفصول"}/></option>{classes.map(c=><option key={c}>{c}</option>)}</select></label>
  </div>
  <div className="search-box"><Search size={18}/><input aria-label={ui("البحث في بطاقات الطلاب")} placeholder={ui("اسم الطالب أو جوال ولي الأمر…")} value={query} onChange={e=>setQuery(e.target.value)}/></div>
  <div className="actions">
   <button className="secondary" disabled={!visible.length} onClick={()=>setSelected(old=>new Set([...old,...visible.map(s=>s.id)]))}><CheckSquare size={18}/><UiText text={"تحديد النتائج ("}/>{visible.length})</button>
   <button className="secondary" disabled={!count} onClick={()=>setSelected(new Set())}><UiText text={"إلغاء التحديد"}/></button>
   <button className="primary" disabled={!count} onClick={()=>setPreview(pages)}><Eye size={18}/><UiText text={"معاينة قبل الطباعة ("}/>{count})</button>
  </div>
  <p className="small muted"><UiText text={"يمكنك جمع طلاب من فصول مختلفة؛ تغيير المرشح لا يلغي التحديد السابق."}/></p>
  <div className="student-file-roster">{visible.map(s=><label key={s.id}><input type="checkbox" checked={selected.has(s.id)} onChange={()=>toggle(s.id)}/><span><b>{s.name}</b><small>{s.grade} / {s.classroom} • <span dir="ltr">{s.phone||ui('الجوال غير مسجّل')}</span></small></span></label>)}</div>
  {!visible.length&&<p className="empty"><UiText text={"لا يوجد طلاب يطابقون الاختيار."}/></p>}
 </section>;
}
