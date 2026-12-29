'use client';
// «النقل المدرسي» for Student Affairs (docs/SCHOOL-BUS.md): the day's trips with their counts, the alerts nobody has settled, one child's record («was he on the bus?»),
// and the bus staff accounts. The drivers and the escorts run the trips from their own page (/bus); this is where the school watches and answers a parent.
import {useEffect, useMemo, useState} from 'react';
import {AlarmClock, Bus, Check, KeyRound, Mail, Map, Plus, Power, RefreshCw, Search, UserRound, Users, X} from 'lucide-react';
import './ui/kx.css';
import './bus/bus.css';
import {Badge, Card, Empty, Notice, TabPanel, Tabs} from './ui/kx';
import {ActionMenu} from './ui/action-menu';
import AlertList from './bus/alert-list';
import TrackingPanel from './bus/tracking-panel';
import {schoolGet, schoolPost, staffGet, staffPost} from './bus/bus-api';
import type {BusAnswer} from './bus/bus-api';
import {NewPassword, NewStaffForm} from './bus/staff-login';
import type {AlertOut, StaffOut, TripOut} from './bus/bus-types';
import type {HistoryLine, TripLine} from '../lib/bus-school';
import {STATUS_LABELS, STATUS_TONE, eventText, say, timeText} from '../lib/bus-client';
import type {Language} from '../lib/bus-client';
import {DIRECTION_LABELS, reasonText} from '../lib/bus-rules';

type StudentRow = {id: string; name: string; grade: string; classroom: string; active?: number | boolean};
type Day = {day: string; today: string; trips: TripLine[]; alerts: AlertOut[]};
type Tab = 'today' | 'live' | 'child' | 'staff';
const KIND_TEXT = {owner: {ar: 'صاحب النقل المدرسي', en: 'Transport owner'}, operator: {ar: 'مدير العمليات', en: 'Operations manager'}, driver: {ar: 'سائق', en: 'Driver'}, escort: {ar: 'مرافق', en: 'Escort'}} as const;
const METHOD_TEXT: Record<string, {ar: string; en: string}> = {qr: {ar: 'بطاقة QR', en: 'QR card'}, device: {ar: 'جهاز ثابت', en: 'Fixed reader'}, manual: {ar: 'يدويًا', en: 'By hand'}, system: {ar: 'النظام', en: 'System'}};

export default function BusBoardPanel({language, readOnly, students}: {language: Language; readOnly: boolean; students: StudentRow[]}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [tab, setTab] = useState<Tab>('today');
  const [tick, setTick] = useState(0);
  const [day, setDay] = useState('');
  const [data, setData] = useState<Day | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [watching, setWatching] = useState('');
  const [trip, setTrip] = useState<TripOut | null>(null);

  // The day's board, asked again every thirty seconds while the page is open: trips start and close through the morning.
  useEffect(() => {
    let live = true;
    schoolGet<Day>(day ? `?day=${encodeURIComponent(day)}` : '').then((answer) => {
      if (!live) return;
      if (answer.json && answer.ok) { setData(answer.json); setError(''); } else setError(answer.network ? t('لا يوجد اتصال بالإنترنت.', 'No internet connection.') : answer.error);
    }).finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
    // The wording depends on the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, tick]);
  useEffect(() => {
    const timer = setInterval(() => { if (document.visibilityState === 'visible') setTick((n) => n + 1); }, 30_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!watching) return;
    let live = true;
    schoolGet<{trip: TripOut}>(`?trip=${encodeURIComponent(watching)}`).then((answer) => { if (live && answer.json?.trip) setTrip(answer.json.trip); });
    return () => { live = false; };
  }, [watching, tick]);

  const alertCount = data?.alerts.length ?? 0;
  const reload = () => setTick((n) => n + 1);

  return <section className="panel bus-board">
    <div className="section-head"><h2>{t('النقل المدرسي', 'School bus')}</h2>
      <button type="button" className="kx-btn" onClick={reload} disabled={loading}><RefreshCw size={18} className={loading ? 'kx-spin' : undefined}/><span className="kx-btn-text">{t('تحديث', 'Refresh')}</span></button>
    </div>
    <p className="muted">{t('تابع رحلات الحافلات والتنبيهات، واعرف إن كان طالب في الحافلة، وأدِر حسابات السائقين والمرافقين.', 'Follow the bus trips and the alerts, find out whether a child was on the bus, and manage the drivers\' and escorts\' accounts.')}</p>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    <Tabs idPrefix="busboard" label={t('أقسام النقل المدرسي', 'School bus sections')} rtl={!en} value={tab} onChange={(id) => setTab(id as Tab)} items={[
      {id: 'today', label: t('رحلات اليوم', 'Today\'s trips'), icon: <Bus size={18}/>, tone: 'green', badge: alertCount},
      {id: 'live', label: t('التتبع والقيادة', 'Tracking and driving'), icon: <Map size={18}/>, tone: 'blue'},
      {id: 'child', label: t('سجل طالب', 'A child\'s record'), icon: <UserRound size={18}/>, tone: 'blue'},
      {id: 'staff', label: t('الحسابات', 'Accounts'), icon: <Users size={18}/>, tone: 'teal'},
    ]}/>
    <TabPanel idPrefix="busboard" id="today" active={tab === 'today'}>
      <AlertList alerts={data?.alerts ?? []} language={language} resolve={async (alertId, resolution) => {
        if (readOnly) return t('الصفحة للعرض فقط.', 'This page is read-only.');
        const answer = await schoolPost({op: 'resolve-alert', alertId, resolution});
        if (answer.ok) reload();
        return answer.ok ? '' : answer.error;
      }}/>
      <Card tone="green" icon={<Bus size={18}/>} title={t('الرحلات', 'Trips')} description={data ? `${data.day}${data.day === data.today ? ` • ${t('اليوم', 'today')}` : ''}` : ''}
        actions={<label className="kx-field"><span className="bus-sub">{t('يوم آخر', 'Another day')}</span><input className="kx-input" type="date" value={day || data?.today || ''} max={data?.today} onChange={(event) => { setDay(event.target.value); setWatching(''); setTrip(null); }}/></label>}>
        {data && data.trips.length === 0 && <Empty icon={<Bus size={24}/>}>{t('لا رحلات في هذا اليوم.', 'No trips on this day.')}</Empty>}
        <ul className="bus-list">
          {data?.trips.map((line) => <li key={line.id} className="bus-row" data-status={line.status === 'open' ? 'on_bus' : undefined} data-due={line.problems.length > 0 ? 'true' : undefined}>
            <div>
              <span className="bus-name">{line.busName} • {line.routeName}</span>
              <span className="bus-sub">{say(DIRECTION_LABELS[line.direction], language)} • {timeText(line.startedAt)}{line.closedAt ? ` → ${timeText(line.closedAt)}` : ''} • {line.startedByName}</span>
              <span className="bus-sub">{t('في الحافلة', 'On the bus')} {line.onBus} • {t('لم يصعد', 'Not on')} {line.pending} • {t('لا يركب', 'Not riding')} {line.skipped} • {t('الإجمالي', 'Total')} {line.riders}</span>
            </div>
            <div className="bus-actions">
              <Badge tone={line.status === 'open' ? 'green' : 'slate'}>{line.status === 'open' ? t('مفتوحة', 'Open') : t('أُغلقت', 'Closed')}</Badge>
              {line.problems.length > 0 && <Badge tone="red">{t('غير مكتملة', 'Incomplete')}</Badge>}
              <button type="button" className="kx-btn is-small" onClick={() => { setWatching(watching === line.id ? '' : line.id); setTrip(null); }}><span className="kx-btn-text">{watching === line.id ? t('إخفاء', 'Hide') : t('التفاصيل', 'Details')}</span></button>
            </div>
          </li>)}
        </ul>
      </Card>
      {watching && trip && trip.id === watching && <Card tone="slate" icon={<AlarmClock size={18}/>} title={`${trip.busName} • ${trip.routeName}`} description={t('عرض للقراءة فقط.', 'Read-only view.')}>
        <ul className="bus-list">
          {trip.riders.map((rider) => <li key={rider.studentId} className="bus-row" data-status={rider.status}>
            <div><span className="bus-name">{rider.name}</span><span className="bus-sub">{rider.grade} / {rider.classroom}{rider.lastAt && ` • ${timeText(rider.lastAt)}`}{rider.method === 'manual' && ` • ${t('يدويًا', 'by hand')}`}{!rider.onList && ` • ${t('ليس على القائمة', 'not on the list')}`}</span></div>
            <div className="bus-actions"><Badge tone={STATUS_TONE[rider.status]}>{say(STATUS_LABELS[rider.status], language)}</Badge></div>
          </li>)}
        </ul>
        {trip.log.length > 0 && <ul className="bus-list">{trip.log.slice(0, 20).map((row) => <li key={row.id} className="bus-row" data-status={row.voided ? 'skipped' : undefined}>
          <div><span className="bus-name">{eventText(row, language)}{row.voided && ` (${t('أُلغي', 'taken back')})`}</span><span className="bus-sub">{timeText(row.at)} • {row.actorName}{row.method === 'manual' && row.reason ? ` • ${reasonText(row.reason, en)}` : ''}</span></div>
        </li>)}</ul>}
      </Card>}
    </TabPanel>
    <TabPanel idPrefix="busboard" id="live" active={tab === 'live'}>{tab === 'live' && <TrackingPanel language={language} endpoint="/api/bus-school" idPrefix="trkbd"/>}</TabPanel>
    <TabPanel idPrefix="busboard" id="child" active={tab === 'child'}><ChildRecord language={language} students={students}/></TabPanel>
    <TabPanel idPrefix="busboard" id="staff" active={tab === 'staff'}><StaffAccounts language={language} readOnly={readOnly}/></TabPanel>
  </section>;
}

// ---- «was he on the bus?» -----------------------------------------------------------------------------------------------------------------

function ChildRecord({language, students}: {language: Language; students: StudentRow[]}) {
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<StudentRow | null>(null);
  const [history, setHistory] = useState<HistoryLine[] | null>(null);
  const [error, setError] = useState('');
  const matches = useMemo(() => {
    const word = query.trim();
    return word.length < 2 ? [] : students.filter((student) => student.active !== 0 && student.active !== false && student.name.includes(word)).slice(0, 8);
  }, [query, students]);

  function pick(student: StudentRow) {
    setChosen(student); setHistory(null); setError('');
    schoolGet<{history: HistoryLine[]}>(`?student=${encodeURIComponent(student.id)}`).then((answer) => {
      if (answer.json && answer.ok) setHistory(answer.json.history); else setError(answer.error);
    });
  }

  return <Card tone="blue" icon={<UserRound size={18}/>} title={t('سجل الطالب في الحافلة', 'A child\'s record on the bus')}
    description={t('كل صعود ونزول سُجّل للطالب: متى، وأين، وبأي طريقة، ومن سجّله. هذا ما يُرجع إليه عند سؤال ولي الأمر.', 'Every boarding and leaving recorded for the child: when, where, how and by whom. This is what to look at when a parent asks.')}>
    <label className="kx-field">{t('اسم الطالب', 'Child\'s name')}<input className="kx-input" value={query} maxLength={60} onChange={(event) => { setQuery(event.target.value); setChosen(null); setHistory(null); }}/></label>
    {!chosen && matches.length > 0 && <ul className="bus-list">{matches.map((student) => <li key={student.id} className="bus-row">
      <div><span className="bus-name">{student.name}</span><span className="bus-sub">{student.grade} / {student.classroom}</span></div>
      <div className="bus-actions"><button type="button" className="kx-btn is-small" onClick={() => pick(student)}><Search size={16}/><span className="kx-btn-text">{t('عرض السجل', 'Show the record')}</span></button></div>
    </li>)}</ul>}
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {chosen && <p className="bus-meta"><strong>{chosen.name}</strong> • {chosen.grade} / {chosen.classroom}</p>}
    {history && (history.length === 0 ? <Empty icon={<Bus size={24}/>}>{t('لا يوجد تسجيل لهذا الطالب في الحافلة.', 'Nothing is recorded for this child on the bus.')}</Empty> : <ul className="bus-list">
      {history.map((row) => <li key={row.id} className="bus-row" data-status={row.voided ? 'skipped' : row.kind === 'board' ? 'on_bus' : undefined}>
        <div>
          <span className="bus-name">{row.day} {timeText(row.at)} • {eventText({kind: row.kind, studentName: chosen?.name ?? '', stopName: row.stopName}, language)}{row.voided && ` (${t('أُلغي', 'taken back')})`}</span>
          <span className="bus-sub">{row.busName} • {row.routeName} • {say(METHOD_TEXT[row.method] ?? {ar: row.method, en: row.method}, language)}{row.reason ? ` • ${reasonText(row.reason, en)}` : ''} • {row.actorName}{row.flags.includes('late_upload') ? ` • ${t('وصل متأخرًا من الجهاز', 'sent late by the device')}` : ''}{row.flags.includes('clock_skew') ? ` • ${t('ساعة الجهاز غير دقيقة', 'device clock was off')}` : ''}</span>
        </div>
      </li>)}
    </ul>)}
  </Card>;
}

// ---- the accounts -----------------------------------------------------------------------------------------------------------------------

function StaffAccounts({language, readOnly}: {language: Language; readOnly: boolean}) {
  const [passwordFor, setPasswordFor] = useState('');
  const en = language === 'en';
  const t = (ar: string, english: string) => (en ? english : ar);
  const [staff, setStaff] = useState<StaffOut[] | null>(null);
  const [tick, setTick] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    staffGet<{staff: StaffOut[]}>().then((answer) => {
      if (!live) return;
      if (answer.json && answer.ok) { setStaff(answer.json.staff); setError(''); } else setError(answer.error);
    });
    return () => { live = false; };
  }, [tick]);

  /** One call to the accounts route; a refusal is shown here, a success reloads the list. Returns the answer so the forms can show what to hand over. */
  async function post(body: Record<string, unknown>, done = ''): Promise<BusAnswer<{invitationStatus?: string; generatedPassword?: string}>> {
    setBusy(true); setError(''); setNotice('');
    const answer = await staffPost<{invitationStatus?: string; generatedPassword?: string}>(body);
    setBusy(false);
    if (!answer.ok) { setError(answer.error); return answer; }
    setNotice(answer.json?.invitationStatus === 'failed' ? t('أُنشئ الحساب لكن تعذر إرسال الدعوة؛ استخدم «إعادة إرسال الدعوة».', 'The account was made but the invitation could not be sent; use «Resend the invitation».') : done);
    setTick((n) => n + 1);
    return answer;
  }
  const act = (body: Record<string, unknown>, done: string) => { void post(body, done); };

  return <>
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    {notice && <Notice tone="green" icon={<Check size={18}/>} role="status">{notice}</Notice>}
    {!readOnly && <Card tone="blue" icon={<Plus size={18}/>} title={t('حساب جديد', 'A new account')}
      description={t('للمدرسة مشغّل نقل واحد فقط (يصله البريد بدعوة). هو من ينشئ السائقين والمرافقين ويجهّز الحافلات، ويمكنك إنشاؤهم من هنا: السائق والمرافق بلا بريد، يدخلان برقم الهوية أو الإقامة وكلمة السر التي تحددها.', 'The school has one bus operator (he is invited by e-mail). He makes the drivers and escorts and sets the buses up, and you can make them from here: a driver or an escort has no e-mail and signs in with the national ID or residence number and the password you set.')}>
      <NewStaffForm language={language} busy={busy} kinds={['operator', 'driver', 'escort']}
        send={(body) => post({op: 'create', ...body}, body.identifier ? '' : t('أُنشئ الحساب وأُرسلت الدعوة.', 'The account was made and the invitation sent.'))}/>
    </Card>}
    <Card tone="slate" icon={<Users size={18}/>} title={t('حسابات النقل المدرسي', 'School bus accounts')}>
      {staff && staff.length === 0 && <Empty icon={<Users size={24}/>}>{t('لا حسابات بعد. ابدأ بإنشاء مشغّل النقل.', 'No accounts yet. Start by making the bus operator.')}</Empty>}
      <ul className="bus-list">
        {staff?.map((member) => <li key={member.accountId} className="bus-row has-menu" data-status={member.active ? undefined : 'skipped'}>
          <div><span className="bus-name">{member.name}</span><span className="bus-sub">{KIND_TEXT[member.kind as keyof typeof KIND_TEXT]?.[language] ?? member.kind}{member.loginId && <> · <bdi dir="ltr">{member.loginId}</bdi></>}</span></div>
          <div className="bus-actions">
            <Badge tone={member.active ? 'green' : 'slate'}>{member.active ? t('فعّال', 'Active') : t('موقوف', 'Off')}</Badge>
            {!readOnly && <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${member.name}`} actions={[
              {label: t('كلمة سر جديدة', 'New password'), icon: <KeyRound size={18}/>, hidden: !member.loginId, disabled: busy, onSelect: () => setPasswordFor(member.accountId)},
              {label: t('إعادة إرسال الدعوة', 'Resend the invitation'), icon: <Mail size={18}/>, hidden: !!member.loginId, disabled: busy || !member.active, onSelect: () => { act({op: 'resend', id: member.accountId}, t('أُعيد إرسال الدعوة.', 'The invitation was sent again.')); }},
              {label: member.active ? t('إيقاف الحساب', 'Switch off') : t('تفعيل الحساب', 'Switch on'), icon: <Power size={18}/>, tone: member.active ? 'amber' : 'green', separatorBefore: true, disabled: busy,
                onSelect: () => { act({op: 'set-active', id: member.accountId, active: !member.active}, member.active ? t('أُوقف الحساب وانتهت جلسته.', 'The account is off and its session has ended.') : t('أُعيد تفعيل الحساب.', 'The account is active again.')); }},
            ]}/>}
          </div>
          {!readOnly && member.loginId && <div style={{gridColumn: '1 / -1'}}><NewPassword language={language} busy={busy} name={member.name} controlled={{open: passwordFor === member.accountId, setOpen: (open) => setPasswordFor(open ? member.accountId : '')}} send={(body) => post({op: 'set-password', id: member.accountId, ...body})}/></div>}
        </li>)}
      </ul>
    </Card>
  </>;
}
