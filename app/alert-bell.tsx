'use client';
// The bell in the top bar: the day's alerts and the unread notifications from any page, without leaving it. It reads the same
// dayView as «مركز اليوم», so the number on the bell is the number of things waiting in the list it opens. Keyboard: Enter or
// Space opens it, Escape closes it and puts focus back on the bell. The count is also in words for screen readers.
import {useEffect, useId, useRef, useState} from 'react';
import {ArrowUpLeft, Bell, CheckCircle2, MessagesSquare} from 'lucide-react';
import {useLocale} from './locale';
import {AlertItem, useDayView, type DayData} from './home-command';
import {SEVERITY_TEXT, pick, topSeverity, type Language, type Severity, type Text} from '../lib/home-insights';
import './home-command.css';

const WORDS = {
  label: {ar: 'التنبيهات والإشعارات', en: 'Alerts and notifications'} as Text,
  none: {ar: 'لا شيء ينتظرك', en: 'Nothing is waiting'} as Text,
  calm: {ar: 'كل شيء تحت السيطرة', en: 'Everything is under control'} as Text,
  unread: {ar: 'إشعارات غير مقروءة', en: 'Unread notifications'} as Text,
  unreadHint: {ar: 'رسائل من الإدارة وأولياء الأمور', en: 'Messages from the administration and parents'} as Text,
  openInbox: {ar: 'افتح الإشعارات', en: 'Open notifications'} as Text,
  openToday: {ar: 'مركز اليوم', en: 'Today\'s centre'} as Text,
  close: {ar: 'إغلاق', en: 'Close'} as Text,
};

export type AlertBellProps = DayData & {inbox: number; onGo: (page: string) => void};

export default function AlertBell({inbox, onGo, ...data}: AlertBellProps) {
  const {language} = useLocale();
  const lang: Language = language === 'en' ? 'en' : 'ar';
  const {view} = useDayView(data);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLSpanElement>(null);
  const panelId = useId();
  const waiting = view.alerts.filter((a) => a.severity !== 'good');
  const count = waiting.length + (inbox > 0 ? 1 : 0);
  // Unread notifications count as "for your information".
  const level = topSeverity([...waiting.map((a) => a.severity), ...(inbox > 0 ? (['info'] as Severity[]) : [])]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); button.current?.focus(); }
    };
    const onPointer = (event: PointerEvent) => {
      if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('pointerdown', onPointer); };
  }, [open]);

  const go = (page: string) => { setOpen(false); onGo(page); };
  const spoken = count ? `${pick(WORDS.label, lang)}: ${count}. ${pick(SEVERITY_TEXT[level], lang)}` : `${pick(WORDS.label, lang)}: ${pick(WORDS.none, lang)}`;
  return <span className="ab no-print" ref={root}>
    <button ref={button} type="button" className="icon-button ab-button" data-level={count ? level : 'none'} aria-label={spoken} title={pick(WORDS.label, lang)}
      aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(!open)}>
      <Bell size={18} aria-hidden="true"/>
      {count > 0 && <b className="ab-badge" aria-hidden="true">{count > 9 ? '9+' : count}</b>}
    </button>
    {open && <section id={panelId} className="ab-panel" aria-label={pick(WORDS.label, lang)}>
      <header>
        <h2>{pick(WORDS.label, lang)}</h2>
        <button type="button" className="ab-close" onClick={() => { setOpen(false); button.current?.focus(); }}>{pick(WORDS.close, lang)}</button>
      </header>
      {count === 0 ? <p className="ab-calm"><CheckCircle2 size={18} aria-hidden="true"/>{pick(WORDS.calm, lang)}</p> : <ul className="hc-alert-list">
        {waiting.map((a) => <AlertItem key={a.id} alert={a} language={lang} onGo={go}/>)}
        {inbox > 0 && <li className="hc-alert" data-severity="info">
          <span className="hc-alert-icon" aria-hidden="true"><MessagesSquare size={20}/></span>
          <div className="hc-alert-body">
            <span className="hc-sev">{pick(SEVERITY_TEXT.info, lang)}</span>
            <b>{`${inbox} ${pick(WORDS.unread, lang)}`}</b>
            <small>{pick(WORDS.unreadHint, lang)}</small>
          </div>
          <button type="button" className="hc-act" onClick={() => go('notifications')}>{pick(WORDS.openInbox, lang)}<ArrowUpLeft size={16} aria-hidden="true"/></button>
        </li>}
      </ul>}
      <footer><button type="button" className="ab-today" onClick={() => go('home')}>{pick(WORDS.openToday, lang)}<ArrowUpLeft size={16} aria-hidden="true"/></button></footer>
    </section>}
  </span>;
}
