'use client';
import {useCallback, useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Mail, Bell, Building2, Bus, BusFront, CalendarCheck2, CalendarDays, CalendarX2, Check, CircleHelp, ContactRound, ClipboardList, FileText, TriangleAlert, Clock, DoorOpen, GraduationCap, Lightbulb, LayoutGrid, Languages, Download, LockKeyhole, LogOut, RefreshCw, Scale, ShieldCheck, ShoppingBasket, Users, X} from 'lucide-react';
import '../ui/kx.css';
import './parent.css';
import FushatiParent, {CAFETERIA_VIEWS} from './fushati-parent';
import ParentAccountEmail from './account-email';
import LeaveRequest from './leave-request';
import AbsenceNotice from './absence-notice';
import Activities, {useWaitingActivities} from './activities';
import ChildInfo from './child-info';
import ChildReport from './child-report';
import ChildBus from './child-bus';
import Complaints, {useUnreadComplaints} from './complaints';
import FamilyStatus, {useFamilyBadges} from './family-status';
import Ideas from './ideas';
import {TopupReturn, WALLET_CHANGED} from './online-topup';
import type {CafeteriaView} from './fushati-parent';
import {Badge, Card, Empty, Meter, Notice, PageHead, Stat, TabPanel, Tabs} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import type {Tone} from '../ui/kx';
import {GuidedTour, tourHelpLabel, useTour} from '../ui/tour';
import InboxPanel from '../inbox/inbox-panel';
import {useInboxCount} from '../inbox/use-inbox-count';

type Attendance = {id: string; date: string; status: string};
type StudentCase = {id: string; type: string; date: string; followStatus: string; arrivalTime: string; exitTime: string};
type Student = {key: string; schoolId: string; schoolName: string; id: string; name: string; grade: string; classroom: string; attendance: Attendance[]; cases: StudentCase[]; attendanceCounts: Record<string, number>; caseCounts: Record<string, number>};
type Result = {students: Student[]; schoolCount: number; updatedAt: string};
type Section = 'overview' | 'attendance' | 'cases' | 'report' | 'leave' | 'absence' | 'activities' | 'about' | 'family' | 'ideas' | 'complaints' | 'cafeteria' | 'bus';

const ATTENDANCE_TONE: Record<string, Tone> = {present: 'green', late: 'amber', absent: 'red', unmarked: 'slate'};
const AVATAR_TONES: Tone[] = ['green', 'teal', 'blue', 'violet', 'amber'];

export default function ParentPortal({tourKey}: {tourKey?: string}) {
  const [language, setLanguage] = useState<'ar' | 'en'>('ar');
  const [result, setResult] = useState<Result | null>(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [passwordPanel, setPasswordPanel] = useState(false);
  const [emailPanel, setEmailPanel] = useState(false);
  const [inboxOpen, setInboxOpen] = useState(false);
  const [unread, setUnread] = useInboxCount();
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [notice, setNotice] = useState('');
  const [section, setSection] = useState<Section>('overview');
  // Bumped when an answer is saved, so the number on the «trips & activities» tab follows it.
  const [activitiesVersion, setActivitiesVersion] = useState(0);
  const waitingActivities = useWaitingActivities(`${section === 'activities'}:${activitiesVersion}`);
  const [complaintsVersion, setComplaintsVersion] = useState(0);
  const unreadComplaints = useUnreadComplaints(`${section === 'complaints'}:${complaintsVersion}`);
  const [familyVersion, setFamilyVersion] = useState(0);
  const familyBadges = useFamilyBadges(`${section}:${familyVersion}`);
  const [cafeteriaView, setCafeteriaView] = useState<CafeteriaView>('topup');
  const tour = useTour('parent', tourKey, !loading && !!result?.students.length);

  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const rtl = language === 'ar';
  const locale = language === 'en' ? 'en-GB' : 'ar-SA';

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const r = await fetch('/api/parent/status', {credentials: 'same-origin', cache: 'no-store'});
      const v = await r.json();
      if (!r.ok) throw new Error(v.error || 'تعذر التحميل');
      setResult(v);
      setSelected(prev => (v.students.some((s: Student) => s.key === prev) ? prev : v.students[0]?.key || ''));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل الطلاب');
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
    try { setLanguage(localStorage.getItem('khotwa:parent-language') === 'en' ? 'en' : 'ar'); } catch { /* storage blocked: keep Arabic */ }
  }, [load]);

  function toggleLanguage() {
    const next = language === 'en' ? 'ar' : 'en';
    setLanguage(next);
    try { localStorage.setItem('khotwa:parent-language', next); } catch { /* storage blocked: the choice lasts until reload */ }
  }
  async function changePassword(e: FormEvent) {
    e.preventDefault(); setError(''); setNotice('');
    try {
      const r = await fetch('/api/parent/password', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({oldPassword, newPassword})});
      const v = await r.json();
      if (!r.ok) throw new Error(v.error);
      setNotice(t('تم تغيير كلمة المرور. سجل الدخول مجدداً.', 'Password updated. Please sign in again.'));
      setTimeout(() => { window.location.assign('/logout'); }, 700);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر التغيير');
    }
  }

  // The tour opens the tab that holds the thing it is explaining.
  const openSection = useCallback((value: string) => {
    const [main, sub] = value.split(':');
    if (main === 'overview' || main === 'attendance' || main === 'cases' || main === 'report' || main === 'leave' || main === 'absence' || main === 'activities' || main === 'about' || main === 'family' || main === 'ideas' || main === 'complaints' || main === 'cafeteria' || main === 'bus') setSection(main);
    if (sub && (CAFETERIA_VIEWS as string[]).includes(sub)) setCafeteriaView(sub as CafeteriaView);
  }, []);

  const child = result?.students.find(s => s.key === selected);
  const attendanceLabel: Record<string, string> = {present: t('حاضر', 'Present'), late: t('متأخر', 'Late'), absent: t('غائب', 'Absent'), unmarked: t('لم يسجّل', 'Not marked')};
  const followLabel: Record<string, string> = {open: t('قيد المتابعة', 'Open'), done: t('مكتملة', 'Done'), none: '—'};
  const attendanceIcon = (status: string) => (status === 'present' ? <Check size={13}/> : status === 'late' ? <Clock size={13}/> : status === 'absent' ? <X size={13}/> : null);
  const sortedAttendance = child ? [...child.attendance].sort((a, b) => b.date.localeCompare(a.date)) : [];
  const sortedCases = child ? [...child.cases].sort((a, b) => b.date.localeCompare(a.date)) : [];
  const openCases = sortedCases.filter(c => c.followStatus === 'open').length;
  const counts = child?.attendanceCounts || {};

  return <div className="kx-scope" data-accent="green" dir={rtl ? 'rtl' : 'ltr'} lang={language}>
    <header className="kx-topbar">
      <div className="kx-brand"><span className="kx-brand-mark"><GraduationCap size={26}/></span><div><strong>{t('خطوة | بوابة ولي الأمر', 'Khotwa | Parent Portal')}</strong><small>{t('جميع المدارس المرتبطة', 'All linked schools')}</small></div></div>
      <div className="kx-topbar-actions" data-tour="tools">
        <button type="button" className="kx-btn" onClick={() => setInboxOpen(x => !x)} aria-label={t('الإشعارات', 'Notifications')} aria-expanded={inboxOpen}><Bell size={18}/><span className="kx-btn-text">{t('الإشعارات', 'Notifications')}</span>{unread > 0 && <span className="ibx-count" role="status" aria-label={t(`${unread} غير مقروء`, `${unread} unread`)}>{unread}</span>}</button>
        <ActionMenu label={t('المزيد', 'More')} className="parent-menu" actions={[
          {label: language === 'en' ? 'العربية' : 'English', icon: <Languages size={18}/>, onSelect: toggleLanguage},
          {label: t('تحديث', 'Refresh'), icon: <RefreshCw size={18}/>, disabled: loading, onSelect: () => { void load(); }},
          {label: t('كلمة المرور', 'Password'), icon: <LockKeyhole size={18}/>, onSelect: () => setPasswordPanel(x => !x)},
          // An optional e-mail to recover the password with (app/parent/account-email.tsx, lib/parent-email.ts).
          {label: t('البريد الإلكتروني', 'E-mail'), icon: <Mail size={18}/>, onSelect: () => setEmailPanel(x => !x)},
          // The account's own data as a JSON file (lib/account-data.ts).
          {label: t('تنزيل بياناتي', 'Download my data'), icon: <Download size={18}/>, href: '/account/data'},
          {label: tourHelpLabel(language), icon: <CircleHelp size={18}/>, onSelect: tour.start, separatorBefore: true},
          {label: t('سياسة الخصوصية', 'Privacy policy'), icon: <ShieldCheck size={18}/>, href: language === 'en' ? '/privacy?lang=en' : '/privacy'},
          {label: t('شروط الاستخدام', 'Terms of use'), icon: <ClipboardList size={18}/>, href: language === 'en' ? '/terms?lang=en' : '/terms'},
          {label: t('خروج', 'Sign out'), icon: <LogOut size={18}/>, tone: 'red', href: '/logout', separatorBefore: true},
        ]}/>
      </div>
    </header>

    <main className="kx-page parent-page">
      <PageHead icon={<Users size={26}/>} tone="green" title={t('متابعة أبنائك', 'Your children')} description={t('الحضور والحالات للعرض فقط. المصروف من المقصف.', 'Attendance and cases are read-only. Spending is in the cafeteria tab.')}/>
      {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
      {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
      <TopupReturn language={language} onPaid={() => window.dispatchEvent(new Event(WALLET_CHANGED))}/>

      {inboxOpen
        ? <Card tone="green" icon={<Bell size={18}/>} title={t('الإشعارات', 'Notifications')} description={t('رسائل المدرسة عن أبنائك وإعلانات الإدارة. افتح أي إشعار لقراءة تفاصيله كاملة.', "Messages from your children's schools and announcements. Open any notification to read it in full.")} actions={<button type="button" className="kx-btn is-small" onClick={() => setInboxOpen(false)}><X size={16}/>{t('إغلاق', 'Close')}</button>}>
          <InboxPanel language={language} accent="green" onUnread={setUnread}/>
        </Card>
        : unread > 0 && <Notice tone="blue" icon={<Bell size={18}/>} title={t(`لديك ${unread} إشعار غير مقروء`, `You have ${unread} unread notification(s)`)}>
          <button type="button" className="kx-btn is-small" data-tone="blue" onClick={() => setInboxOpen(true)}>{t('فتح الإشعارات', 'Open notifications')}</button>
        </Notice>}

      {emailPanel && <ParentAccountEmail language={language} onClose={() => setEmailPanel(false)}/>}
      {passwordPanel && <Card tone="amber" icon={<LockKeyhole size={18}/>} title={t('تغيير كلمة المرور', 'Change password')} description={t('بعد التغيير ستسجل الدخول من جديد.', 'You will be asked to sign in again afterwards.')}>
        <form className="kx-grid" onSubmit={changePassword}>
          <div className="kx-form-grid">
            <label className="kx-field">{t('كلمة المرور الحالية', 'Current password')}<input className="kx-input" type="password" required autoComplete="current-password" value={oldPassword} onChange={e => setOldPassword(e.target.value)}/></label>
            <label className="kx-field">{t('كلمة المرور الجديدة (12 حرفاً على الأقل)', 'New password (at least 12 characters)')}<input className="kx-input" type="password" required minLength={12} pattern="[ -~]+" lang="en" dir="ltr" title={t('حروف إنجليزية وأرقام ورموز فقط', 'English letters, numbers and symbols only')} autoComplete="new-password" value={newPassword} onChange={e => setNewPassword(e.target.value)}/><small>{t('بحروف إنجليزية وأرقام ورموز فقط', 'English letters, numbers and symbols only')}</small></label>
          </div>
          <div className="kx-btn-row"><button className="kx-btn is-solid" data-tone="amber"><Check size={18}/>{t('حفظ كلمة المرور', 'Save password')}</button></div>
        </form>
      </Card>}

      {loading && !result
        ? <div className="kx-grid" aria-busy="true" aria-label={t('جارٍ تحميل بيانات الأبناء…', 'Loading student information…')}><div className="parent-skeleton"/><div className="parent-skeleton"/></div>
        : !result?.students.length
          ? <Card tone="slate" icon={<ShieldCheck size={18}/>} title={t('لا توجد بيانات متاحة لهذا الحساب', 'No student records available for this account')}><Empty icon={<Users size={24}/>}>{t('راجع وكيل شؤون الطلاب لتفعيل أبناء حسابك.', 'Contact the Student Affairs Agent to link your children.')}</Empty></Card>
          : <>
            {result.students.length > 1 && <div className="parent-switcher" data-tour="children" role="group" aria-label={t(`أبنائي (${result.students.length})`, `My children (${result.students.length})`)}>
              {result.students.map((s, index) => {
                const latest = [...s.attendance].sort((a, b) => b.date.localeCompare(a.date))[0];
                return <button key={s.key} type="button" className="parent-pill" data-tone={AVATAR_TONES[index % AVATAR_TONES.length]} aria-pressed={selected === s.key} title={`${s.name} — ${s.schoolName}`} onClick={() => setSelected(s.key)}>
                  <span className="parent-pill-avatar" aria-hidden="true">{s.name.trim().charAt(0)}</span>
                  <span className="parent-pill-name">{s.name.trim().split(/\s+/)[0]}</span>
                  {latest && <span className="parent-pill-state" data-tone={ATTENDANCE_TONE[latest.status] || 'slate'} role="img" aria-label={attendanceLabel[latest.status] || latest.status}>{attendanceIcon(latest.status)}</span>}
                </button>;
              })}
            </div>}

            {child && <>
              <section className="parent-hero" data-tone="green" data-tour={result.students.length > 1 ? undefined : 'children'}>
                <span className="parent-hero-avatar" aria-hidden="true">{child.name.trim().charAt(0)}</span>
                <div className="parent-hero-text">
                  <h2>{child.name}</h2>
                  <p><Building2 size={14}/> {child.schoolName} • {child.grade} / {child.classroom}</p>
                  {sortedAttendance[0] && <p className="parent-hero-state"><span>{t('آخر تسجيل', 'Last record')}</span><Badge tone={ATTENDANCE_TONE[sortedAttendance[0].status] || 'slate'} icon={attendanceIcon(sortedAttendance[0].status)}>{attendanceLabel[sortedAttendance[0].status] || sortedAttendance[0].status}</Badge></p>}
                </div>
                <button type="button" className="kx-btn is-solid parent-leave-button" data-tone="amber" data-tour="leave-button" onClick={() => setSection('leave')}><DoorOpen size={18}/>{t('طلب استئذان', 'Request leave')}</button>
                <button type="button" className="kx-btn is-solid" data-tone="red" data-tour="absence-button" onClick={() => setSection('absence')}><CalendarX2 size={18}/>{t('تقديم عذر غياب', 'Submit an absence excuse')}</button>
              </section>
              <Tabs idPrefix="portal" label={t('أقسام بيانات الابن', "Sections of the child's information")} value={section} onChange={id => setSection(id as Section)} rtl={rtl} tourId="sections" items={[
                {id: 'overview', label: t('نظرة عامة', 'Overview'), icon: <LayoutGrid size={18}/>, tone: 'green'},
                {id: 'attendance', label: t('الحضور والغياب', 'Attendance'), icon: <CalendarDays size={18}/>, tone: 'teal'},
                {id: 'cases', label: t('الحالات والمتابعة', 'Cases & follow-ups'), icon: <ClipboardList size={18}/>, tone: 'blue', badge: openCases},
                {id: 'report', label: t('تقرير الطالب', 'Student report'), icon: <FileText size={18}/>, tone: 'green'},
                {id: 'leave', label: t('الاستئذان', 'Leave request'), icon: <DoorOpen size={18}/>, tone: 'amber'},
                {id: 'absence', label: t('عذر غياب', 'Absence excuse'), icon: <CalendarX2 size={18}/>, tone: 'red'},
                {id: 'activities', label: t('الرحلات والأنشطة', 'Trips & activities'), icon: <BusFront size={18}/>, tone: 'teal', badge: waitingActivities[`${child.schoolId}:${child.id}`] || 0},
                {id: 'bus', label: t('الحافلة', 'School bus'), icon: <Bus size={18}/>, tone: 'teal'},
                {id: 'about', label: t('الطوارئ والملاحظات', 'Emergency & notes'), icon: <ContactRound size={18}/>, tone: 'blue'},
                {id: 'family', label: t('الحالة الاجتماعية والحضانة', 'Family & custody'), icon: <Scale size={18}/>, tone: 'violet', badge: familyBadges.custody[`${child.schoolId}:${child.id}`] || 0},
                {id: 'ideas', label: t('الأفكار والتواصل', 'Ideas & contact'), icon: <Lightbulb size={18}/>, tone: 'amber', badge: familyBadges.ideas[`${child.schoolId}:${child.id}`] || 0},
                {id: 'complaints', label: t('الشكاوى', 'Complaints'), icon: <TriangleAlert size={18}/>, tone: 'red', badge: unreadComplaints[`${child.schoolId}:${child.id}`] || 0},
                {id: 'cafeteria', label: t('المقصف (فسحتي)', 'Cafeteria (Fushati)'), icon: <ShoppingBasket size={18}/>, tone: 'amber'},
              ]}/>

              <TabPanel idPrefix="portal" id="overview" active={section === 'overview'}>
                <div className="kx-grid cols-4 keep-2" data-tour="overview-stats">
                  <Stat icon={<CalendarCheck2 size={22}/>} tone="green" label={t('أيام الحضور', 'Days present')} value={counts.present || 0}/>
                  <Stat icon={<Clock size={22}/>} tone="amber" label={t('أيام التأخر', 'Days late')} value={counts.late || 0}/>
                  <Stat icon={<CalendarX2 size={22}/>} tone="red" label={t('أيام الغياب', 'Days absent')} value={counts.absent || 0}/>
                  <Stat icon={<ClipboardList size={22}/>} tone="blue" label={t('الحالات المسجلة', 'Student cases')} value={child.cases.length} hint={openCases ? t(`${openCases} قيد المتابعة`, `${openCases} open`) : t('لا متابعة معلّقة', 'None pending')}/>
                </div>
                {openCases > 0 && <Notice tone="amber" icon={<ClipboardList size={18}/>} title={t(`${openCases} حالة قيد المتابعة`, `${openCases} case(s) being followed up`)}>
                  <button type="button" className="kx-btn is-small" data-tone="amber" onClick={() => setSection('cases')}>{t('عرض الحالات', 'View cases')}</button>
                </Notice>}
                <div className="kx-grid cols-2">
                  <Card tone="green" icon={<CalendarCheck2 size={18}/>} title={t('توزيع أيام الدراسة', 'School days breakdown')}>
                    <Meter label={t('توزيع الحضور', 'Attendance breakdown')} segments={[{tone: 'green', value: counts.present || 0, label: t('حاضر', 'Present')}, {tone: 'amber', value: counts.late || 0, label: t('متأخر', 'Late')}, {tone: 'red', value: counts.absent || 0, label: t('غائب', 'Absent')}]}/>
                  </Card>
                  <Card tone="teal" icon={<CalendarDays size={18}/>} title={t('آخر 5 أيام', 'Last 5 days')} actions={<button type="button" className="kx-btn is-small" data-tone="teal" onClick={() => setSection('attendance')}>{t('الكل', 'All')}</button>}>
                    {sortedAttendance.length
                      ? <ul className="kx-list">{sortedAttendance.slice(0, 5).map(a => <li key={a.id}><span dir="ltr">{a.date}</span><Badge tone={ATTENDANCE_TONE[a.status] || 'slate'} icon={attendanceIcon(a.status)}>{attendanceLabel[a.status] || a.status}</Badge></li>)}</ul>
                      : <Empty icon={<CalendarDays size={24}/>}>{t('لا توجد سجلات حضور بعد', 'No attendance records yet')}</Empty>}
                  </Card>
                </div>
              </TabPanel>

              <TabPanel idPrefix="portal" id="attendance" active={section === 'attendance'}>
                <Card tourId="attendance-list" tone="teal" icon={<CalendarDays size={18}/>} title={t('سجل الحضور والغياب', 'Attendance history')}>
                  {sortedAttendance.length
                    ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('التاريخ', 'Date')}</th><th>{t('الحالة', 'Status')}</th></tr></thead><tbody>{sortedAttendance.map(a => <tr key={a.id}><td dir="ltr">{a.date}</td><td><Badge tone={ATTENDANCE_TONE[a.status] || 'slate'} icon={attendanceIcon(a.status)}>{attendanceLabel[a.status] || a.status}</Badge></td></tr>)}</tbody></table></div>
                    : <Empty icon={<CalendarDays size={24}/>}>{t('لا توجد سجلات حضور بعد', 'No attendance records yet')}</Empty>}
                </Card>
              </TabPanel>

              <TabPanel idPrefix="portal" id="cases" active={section === 'cases'}>
                <Card tourId="cases-list" tone="blue" icon={<ShieldCheck size={18}/>} title={t('الحالات والمتابعة', 'Student cases and follow-ups')}>
                  {sortedCases.length
                    ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('التاريخ', 'Date')}</th><th>{t('الحالة', 'Case')}</th><th>{t('المتابعة', 'Follow-up')}</th></tr></thead><tbody>{sortedCases.map(c => <tr key={c.id}>
                      <td>{new Date(c.date).toLocaleDateString(locale)}</td>
                      <td>{c.type}{c.arrivalTime && <span className="parent-small-time">{t('الوصول: ', 'Arrival: ')}{c.arrivalTime}</span>}{c.exitTime && <span className="parent-small-time">{t('الخروج: ', 'Exit: ')}{c.exitTime}</span>}</td>
                      <td><Badge tone={c.followStatus === 'open' ? 'amber' : c.followStatus === 'done' ? 'green' : 'slate'}>{followLabel[c.followStatus] || c.followStatus}</Badge></td>
                    </tr>)}</tbody></table></div>
                    : <Empty icon={<ShieldCheck size={24}/>}>{t('لا توجد حالات مسجلة', 'No student cases recorded')}</Empty>}
                </Card>
              </TabPanel>

              <TabPanel idPrefix="portal" id="report" active={section === 'report'}>
                {section === 'report' && <ChildReport key={child.key} child={child} language={language}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="leave" active={section === 'leave'}>
                {section === 'leave' && <LeaveRequest key={child.key} child={child} language={language}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="absence" active={section === 'absence'}>
                {section === 'absence' && <AbsenceNotice key={child.key} child={child} students={result.students} language={language}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="activities" active={section === 'activities'}>
                {section === 'activities' && <Activities key={child.key} child={child} language={language} onChanged={() => setActivitiesVersion((n) => n + 1)}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="bus" active={section === 'bus'}>
                {section === 'bus' && <ChildBus key={child.key} child={child} language={language}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="about" active={section === 'about'}>
                {section === 'about' && <ChildInfo key={child.key} child={child} siblings={result.students} language={language}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="family" active={section === 'family'}>
                {section === 'family' && <FamilyStatus key={child.key} child={child} language={language} onChanged={() => setFamilyVersion((n) => n + 1)}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="ideas" active={section === 'ideas'}>
                {section === 'ideas' && <Ideas key={child.key} child={child} language={language} onChanged={() => setFamilyVersion((n) => n + 1)}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="complaints" active={section === 'complaints'}>
                {section === 'complaints' && <Complaints key={child.key} child={child} language={language} onChanged={() => setComplaintsVersion((n) => n + 1)}/>}
              </TabPanel>

              <TabPanel idPrefix="portal" id="cafeteria" active={section === 'cafeteria'}>
                <FushatiParent schoolId={child.schoolId} studentId={child.id} studentName={child.name} schoolName={child.schoolName} language={language} view={cafeteriaView} onViewChange={setCafeteriaView}/>
              </TabPanel>
            </>}
          </>}
      {result?.updatedAt && <p className="parent-updated">{t('آخر تحديث:', 'Last updated:')} {new Date(result.updatedAt).toLocaleString(locale)}</p>}
    </main>
    <GuidedTour platform="parent" open={tour.open} onClose={tour.close} language={language} onSection={openSection}/>
  </div>;
}
