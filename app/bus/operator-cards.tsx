'use client';
// The printed cards: all the children of a route, or one child searched by name. The QR on a card holds a signed code, never a name. A lost card is replaced: the old
// code stops working at once.
import {useState} from 'react';
import {Printer, QrCode, RefreshCw, ScanLine, Search, UserRound} from 'lucide-react';
import {Card, Empty, Notice} from '../ui/kx';
import {ActionMenu} from '../ui/action-menu';
import {say} from '../../lib/bus-client';
import {DIRECTION_LABELS} from '../../lib/bus-rules';
import {busPost} from './bus-api';
import type {OperatorProps} from './operator-types';
import type {Student} from './bus-types';

type CardOut = {studentId: string; name: string; grade: string; classroom: string; code: string};

export default function CardsTab({home, language, act, busy, showPrint}: OperatorProps) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const routes = home.buses.flatMap((bus) => bus.routes.map((route) => ({id: route.id, label: `${bus.name} • ${route.name} (${say(DIRECTION_LABELS[route.direction], language)})`, riders: route.riders.length})));
  const [routeId, setRouteId] = useState('');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<Student[] | null>(null);
  const [problem, setProblem] = useState('');
  const chosen = routes.find((route) => route.id === routeId) ?? routes[0];

  function print(cards: CardOut[]) {
    showPrint('cards', cards.map((card) => ({key: card.studentId, title: card.name, subtitle: `${card.grade} / ${card.classroom}`, code: card.code})));
  }
  async function printRoute() {
    if (!chosen) return;
    const answer = await act<{cards: CardOut[]}>({op: 'cards', routeId: chosen.id});
    if (answer.ok && answer.json) print(answer.json.cards);
  }
  async function search() {
    setProblem('');
    const answer = await busPost<{students: Student[]}>({op: 'find-student', q: query});
    setFound(answer.json?.students ?? []);
  }
  async function printOne(student: Student) {
    const answer = await act<{cards: CardOut[]}>({op: 'cards', studentIds: [student.id]});
    if (answer.ok && answer.json?.cards.length) print(answer.json.cards);
    else if (answer.ok) setProblem(t('لا توجد بطاقة لهذا الطالب بعد. أضفه إلى مسار أولًا.', 'This child has no card yet. Put him on a route first.'));
  }
  async function replace(student: Student) {
    const done = await act({op: 'replace-card', studentId: student.id}, t('أُلغيت البطاقة القديمة. اطبع البطاقة الجديدة.', 'The old card is cancelled. Print the new one.'));
    if (done.ok) await printOne(student);
  }

  return <>
    <Card tone="amber" icon={<ScanLine size={18}/>} title={t('ما يقرأه الباص', 'What the buses read')} description={t('يقرأ الباص بطاقة النقل دائمًا. يمكنك أن تضيف باركود الطالب المدرسي (الـ16 رقمًا المطبوع في «بطاقات الباركود» والذي يُسجَّل به الحضور) فلا تحتاج المدرسة إلى بطاقة ثانية. القراءة بكاميرا جوال السائق أو بقارئ بلوتوث/USB أو بقارئ مثبّت في الباص.', 'The buses always read the bus card. You can add the child\'s school barcode (the 16 digits printed in «Barcode cards», the one attendance uses), so the school needs no second card. It is read by the driver\'s phone camera, a Bluetooth/USB reader or a reader fixed in the bus.')}>
      <div className="bus-seg" role="group" aria-label={t('ما يقرأه الباص', 'What the buses read')}>
        <button type="button" className="kx-btn" aria-pressed={!home.scanOptions?.schoolBarcode} disabled={busy} onClick={() => { if (home.scanOptions?.schoolBarcode) void act({op: 'set-scan-options', schoolBarcode: false}, t('الباص يقرأ بطاقة النقل فقط.', 'The buses read the bus card only.')); }}>{t('بطاقة النقل فقط', 'Bus card only')}</button>
        <button type="button" className="kx-btn" aria-pressed={!!home.scanOptions?.schoolBarcode} disabled={busy} onClick={() => { if (!home.scanOptions?.schoolBarcode) void act({op: 'set-scan-options', schoolBarcode: true}, t('الباص يقرأ بطاقة النقل وباركود الطالب المدرسي.', 'The buses read the bus card and the school barcode.')); }}>{t('بطاقة النقل + باركود المدرسة', 'Bus card + school barcode')}</button>
      </div>
      <p className="bus-meta">{t('تنبيه: باركود المدرسة غير موقّع ولا يُستبدل إن ضاع كما تُستبدل بطاقة النقل. بطاقة النقل أضمن.', 'Note: the school barcode is not signed and cannot be replaced when lost, as a bus card can. The bus card is the safer one.')}</p>
    </Card>
    <Card tone="blue" icon={<QrCode size={18}/>} title={t('بطاقات الطلاب', 'The children\'s cards')} description={t('تُطبع البطاقة بحجم صغير ويحملها الطالب في حقيبته. لا يظهر في الرمز اسم ولا رقم.', 'The card is printed small and the child keeps it in his bag. The code holds no name and no number.')}>
      {routes.length === 0 ? <Empty icon={<QrCode size={24}/>}>{t('أضف مسارًا وطلابًا أولًا.', 'Add a route and children first.')}</Empty> : <>
        <label className="kx-field">{t('المسار', 'Route')}<select className="kx-select" value={chosen?.id ?? ''} onChange={(event) => setRouteId(event.target.value)}>{routes.map((route) => <option key={route.id} value={route.id}>{route.label} — {route.riders}</option>)}</select></label>
        <div className="kx-btn-row"><button type="button" className="kx-btn is-solid" disabled={busy || !chosen?.riders} onClick={() => { void printRoute(); }}><Printer size={18}/><span className="kx-btn-text">{t('بطاقات كل طلاب المسار', 'Cards for every child on the route')}</span></button></div>
      </>}
    </Card>
    <Card tone="slate" icon={<UserRound size={18}/>} title={t('بطاقة طالب واحد', 'One child\'s card')} description={t('ابحث عن الطالب لطباعة بطاقته، أو لاستبدالها إن ضاعت.', 'Search for the child to print his card, or to replace it if it was lost.')}>
      <form className="bus-scanner-box" onSubmit={(event) => { event.preventDefault(); void search(); }}>
        <label className="kx-field">{t('اسم الطالب (ثلاثة أحرف)', 'Child\'s name (three letters)')}<input className="kx-input" value={query} maxLength={60} onChange={(event) => { setQuery(event.target.value); setFound(null); }}/></label>
        <button className="kx-btn" disabled={query.trim().length < 3}><Search size={18}/><span className="kx-btn-text">{t('بحث', 'Search')}</span></button>
      </form>
      {problem && <Notice tone="amber" role="status">{problem}</Notice>}
      {found && (found.length === 0 ? <p className="bus-meta">{t('لا نتائج.', 'No results.')}</p> : <ul className="bus-list">
        {found.map((student) => <li key={student.id} className="bus-row has-menu">
          <div><span className="bus-name">{student.name}</span><span className="bus-sub">{student.grade} / {student.classroom}</span></div>
          <div className="bus-actions">
            <ActionMenu small label={`${t('إجراءات', 'Actions')}: ${student.name}`} actions={[
              {label: t('طباعة البطاقة', 'Print the card'), icon: <Printer size={18}/>, disabled: busy, onSelect: () => { void printOne(student); }},
              {label: t('استبدال البطاقة', 'Replace the card'), icon: <RefreshCw size={18}/>, tone: 'amber', separatorBefore: true, disabled: busy,
                confirm: {message: t(`استبدال بطاقة ${student.name}؟ تتوقف البطاقة القديمة عن العمل فورًا.`, `Replace ${student.name}'s card? The old card stops working at once.`), yes: t('نعم، استبدل', 'Yes, replace'), no: t('لا', 'No')},
                onSelect: () => { void replace(student); }},
            ]}/>
          </div>
        </li>)}
      </ul>)}
    </Card>
  </>;
}
