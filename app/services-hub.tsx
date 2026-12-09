'use client';
import {useLocale,UiText} from './locale';

import {BusFront,Home,GraduationCap,CalendarCheck2,ClipboardList,MessagesSquare,ChartColumn,Search,ArrowUpLeft,LayoutGrid,Star,X} from 'lucide-react';
import {WORKSPACE_GROUPS} from '../lib/navigation';
import {useState} from 'react';
import {ChoiceMenu} from './ui/choice-menu';
import {searchServices,serviceById,SERVICE_CATALOG,type ServiceId} from '../lib/service-catalog';
import type {useWorkspacePreferences} from './use-workspace-preferences';
const EXTRA_LABELS:Record<string,string>={'group-message':'رسالة جماعية'};
const icons={home:Home,students:GraduationCap,attendance:CalendarCheck2,cases:ClipboardList,communication:MessagesSquare,activities:BusFront,reports:ChartColumn};
export default function ServicesHub({onNavigate,messageCount,visitorCount,followCount,preferences}:{onNavigate:(page:string)=>void;messageCount:number;visitorCount:number;followCount:number;preferences:ReturnType<typeof useWorkspacePreferences>}){const {ui,language}=useLocale();
 const [query,setQuery]=useState('');const [editing,setEditing]=useState(false);const [openGroup,setOpenGroup]=useState('');
 const {favorites,recent}=preferences.value;
 const results=query.trim()?searchServices(query,language):[];
 function open(id:string){setQuery('');onNavigate(id);}
 function star(id:ServiceId){preferences.toggleFavorite(id);}
 return <section className="services-hub" aria-label={ui("جميع أقسام خطوة")}>
  <div className="services-hub-intro"><h2><UiText text={"بماذا نبدأ اليوم؟"}/></h2>
   <div className="hub-service-search" data-tour="agent-search"><Search size={20} aria-hidden="true"/><input type="search" aria-label={ui("البحث عن خدمة")} placeholder={ui("ابحث: غياب، استئذان، تقارير…")} value={query} onChange={event=>setQuery(event.target.value)}/>{query&&<button type="button" aria-label={ui("مسح البحث")} onClick={()=>setQuery('')}><X size={18}/></button>}</div>
  </div>
  {query.trim()?<section className="service-search-results" aria-label={ui("نتائج البحث عن الخدمات")}><div className="hub-category-heading"><h3><UiText text={"نتائج البحث"}/></h3><span role="status">{results.length} <UiText text={" خدمة"}/></span></div>{results.length?results.map(service=><div className="service-result" key={service.id}><button type="button" onClick={()=>open(service.id)}><span><strong>{ui(service.label)}</strong></span><ArrowUpLeft size={18}/></button><button type="button" className={'favorite-star '+(favorites.includes(service.id)?'selected':'')} disabled={!preferences.ready||!favorites.includes(service.id)&&favorites.length>=4} title={!favorites.includes(service.id)&&favorites.length>=4?ui('ألغِ تثبيت إحدى الخدمات أولًا'):undefined} aria-label={(favorites.includes(service.id)?(language==='en'?'Unpin ':'إلغاء تثبيت '):(language==='en'?'Pin ':'تثبيت '))+ui(service.label)} aria-pressed={favorites.includes(service.id)} onClick={()=>star(service.id)}><Star size={19}/></button></div>):<p className="hub-empty" role="status"><UiText text={"لا توجد خدمة مطابقة."}/></p>}</section>:<>
   <section className="favorite-services" data-tour="agent-favorites" aria-label={ui("خدماتي المفضلة")}><div className="hub-category-heading"><h3><UiText text={"خدماتي المفضلة"}/></h3><button type="button" className="hub-customize" aria-expanded={editing} onClick={()=>setEditing(!editing)}>{editing?ui("إغلاق التخصيص"):ui("تخصيص")}</button></div>
    {favorites.length?<div className="favorite-grid">{favorites.map(id=>{const service=serviceById(id)!;return <button type="button" key={id} onClick={()=>open(id)}><Star size={16} aria-hidden="true"/><span>{ui(service.label)}</span><ArrowUpLeft size={16} aria-hidden="true"/></button>;})}</div>:<p className="hub-empty"><UiText text={"اختر مفضلتك من «تخصيص»."}/></p>}
    {editing&&<div className="favorite-editor"><p><UiText text={"حتى ٤ خدمات."}/></p><div>{SERVICE_CATALOG.map(service=><button type="button" key={service.id} className={favorites.includes(service.id)?'selected':''} disabled={!preferences.ready||!favorites.includes(service.id)&&favorites.length>=4} aria-pressed={favorites.includes(service.id)} onClick={()=>star(service.id)}><Star size={15}/>{ui(service.label)}</button>)}</div></div>}
   </section>
   {recent.length>0&&<section className="recent-services" aria-label={ui("آخر الخدمات المستخدمة")}><ChoiceMenu label={ui("آخر استخدام")} value="" placeholder={ui("آخر استخدام")} choices={recent.map(id=>({id,label:ui(serviceById(id)!.label)}))} onChange={open}/></section>}
   <div className="hub-category-heading"><h3><UiText text={"الأقسام"}/></h3></div><div className="service-groups" data-tour="agent-categories">{WORKSPACE_GROUPS.map(group=>{const Icon=icons[group.id];const count=group.id==='communication'?messageCount+visitorCount:group.id==='cases'?followCount:0;const shown=openGroup===group.id;const pages=group.pages.map(page=>({page,label:serviceById(page as ServiceId)?.label||EXTRA_LABELS[page]||''})).filter(entry=>entry.label);return <section key={group.id} className={'service-group category-'+group.id+(shown?' is-open':'')}>
    <button type="button" className="service-group-head" id={'sg-head-'+group.id} aria-expanded={shown} aria-controls={'sg-'+group.id} onClick={()=>setOpenGroup(shown?'':group.id)}><span className="service-group-icon"><Icon size={22} strokeWidth={1.8} aria-hidden="true"/></span><strong>{ui(group.label)}</strong>{count>0&&<span className="group-count" aria-label={group.id==='communication'?ui('رسائل جديدة وزوار منتظرون'):ui('حالات قيد المتابعة')}>{count}</span>}<svg className="service-group-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
    {shown&&<ul id={'sg-'+group.id} className="service-group-pages" aria-labelledby={'sg-head-'+group.id}>{pages.map(entry=><li key={entry.page}><button type="button" onClick={()=>open(entry.page)}>{ui(entry.label)}<ArrowUpLeft size={15} aria-hidden="true"/></button></li>)}</ul>}
   </section>;})}</div>
  </>}
  {preferences.storageError&&<p className="hub-preference-note" role="status">{ui(preferences.storageError)}</p>}
 </section>;
}

const bottomItems=[{page:'home',label:'الرئيسية',Icon:Home,group:'home'},{page:'services',label:'الأقسام',Icon:LayoutGrid,group:'services'},{page:'search',label:'الطلاب',Icon:GraduationCap,group:'students'},{page:'messages',label:'التواصل',Icon:MessagesSquare,group:'communication'},{page:'reports',label:'التقارير',Icon:ChartColumn,group:'reports'}];
export function MobileNavigation({tab,group,onNavigate}:{tab:string;group?:string;onNavigate:(page:string)=>void}){const {ui,language}=useLocale();
 return <nav className="mobile-bottom-nav no-print" aria-label={ui("التنقل السريع")}>{bottomItems.map(({page,label,Icon,group:itemGroup})=>{const selected=tab==='services'?page==='services':group===itemGroup||page==='services'&&(group==='attendance'||group==='cases');return <button type="button" key={page} className={selected?'selected':''} aria-current={selected?'page':undefined} onClick={()=>onNavigate(page)}><Icon size={24} strokeWidth={selected?2.2:1.7} aria-hidden="true"/><span>{ui(String(label))}</span></button>;})}</nav>;
}
