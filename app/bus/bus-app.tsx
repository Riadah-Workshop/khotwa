'use client';
// The page of the school bus staff: the bar (language, account, sign out) and, under it, the operator's screen or the driver's and escort's, by who signed in.
import {useCallback, useEffect, useState} from 'react';
import {Bus, Languages, LogOut, RefreshCw, UserRound, X} from 'lucide-react';
import '../ui/kx.css';
import './bus.css';
import {Empty, Notice} from '../ui/kx';
import CrewHome from './crew-home';
import SchoolSwitcher from './school-switcher';
import {CAPABILITY_LABELS} from '../../lib/bus-capabilities';
import type {Capability} from '../../lib/bus-capabilities';
import OperatorScreen from './operator';
import {busGet} from './bus-api';
import type {Home} from './bus-types';
import type {Language} from '../../lib/bus-client';

export default function BusApp() {
  const [language, setLanguage] = useState<Language>('ar');
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [home, setHome] = useState<Home | null>(null);
  const [tick, setTick] = useState(0);
  const [loadError, setLoadError] = useState('');
  const reload = useCallback(() => setTick((n) => n + 1), []);

  useEffect(() => {
    // The saved language is read after the first paint (the server cannot know it); the state is set from a callback, not inside the effect body.
    let live = true;
    void Promise.resolve().then(() => {
      try { if (live) setLanguage(localStorage.getItem('khotwa:bus-language') === 'en' ? 'en' : 'ar'); } catch { /* storage blocked: keep Arabic */ }
    });
    return () => { live = false; };
  }, []);
  function changeLanguage(value: Language) {
    setLanguage(value);
    try { localStorage.setItem('khotwa:bus-language', value); } catch { /* the choice lasts until reload */ }
  }

  useEffect(() => {
    let live = true;
    busGet<Home>().then((answer) => {
      if (!live) return;
      if (answer.json && answer.ok) { setHome(answer.json); setLoadError(''); } else setLoadError(answer.network ? 'لا يوجد اتصال بالإنترنت.' : answer.error);
    });
    return () => { live = false; };
  }, [tick]);

  return <div className="kx-scope" data-accent="green" dir={en ? 'ltr' : 'rtl'} lang={language}>
    <header className="kx-topbar no-print">
      <div className="kx-brand"><span className="kx-brand-mark"><Bus size={26}/></span><div><strong>{t('خطوة • النقل المدرسي', 'Khotwa • School bus')}</strong><small>{home?.school || home?.me.name || ''}</small></div></div>
      <div className="kx-topbar-actions">
        <button type="button" className="kx-btn" onClick={() => changeLanguage(en ? 'ar' : 'en')} aria-label={en ? 'العربية' : 'English'}><Languages size={18}/><span className="kx-btn-text">{en ? 'العربية' : 'English'}</span></button>
        {home?.me.admin
          ? <a className="kx-btn" href="/admin" aria-label={t('لوحة مدير النظام', 'Administrator console')}><UserRound size={18}/><span className="kx-btn-text">{t('لوحة مدير النظام', 'Administrator console')}</span></a>
          : <a className="kx-btn" href="/account" aria-label={t('حسابي', 'My account')}><UserRound size={18}/><span className="kx-btn-text">{t('حسابي', 'My account')}</span></a>}
        <a className="kx-btn" href="/logout" aria-label={t('تسجيل الخروج', 'Sign out')}><LogOut size={18}/><span className="kx-btn-text">{t('تسجيل الخروج', 'Sign out')}</span></a>
      </div>
    </header>
    <main className="kx-page">
      {loadError && <Notice tone="red" icon={<X size={18}/>} role="alert">{loadError}</Notice>}
      {!home && !loadError && <Empty icon={<RefreshCw size={24}/>}>{t('جارٍ التحميل…', 'Loading…')}</Empty>}
      {home && <SchoolSwitcher schools={home.schools ?? []} company={home.transportCompany ?? ''} language={language}/>}
      {home && !!home.me.denied?.length && <Notice tone="amber" title={t('أوقف صاحب النقل بعض الإجراءات لحسابك', 'The owner switched some actions off for your account')}>
        {home.me.denied.filter((key): key is Capability => key in CAPABILITY_LABELS).map((key) => en ? CAPABILITY_LABELS[key].en : CAPABILITY_LABELS[key].ar).join(en ? ', ' : '، ')}
      </Notice>}
      {home && (home.me.kind === 'operator' || home.me.kind === 'owner'
        ? <OperatorScreen home={home} language={language} reload={reload}/>
        : <CrewHome home={home} language={language} reload={reload}/>)}
    </main>
  </div>;
}
