'use client';
// The "Trips and activities" section of the Parent Portal: what the school asks the parent to approve for the chosen child (the price, where, when,
// who goes with the children, what to bring) and his answer. A decline says why: the price, the kind of activity, or something else.
// lib/activity-offers.ts holds the rules, app/api/parent/activities the route. The server decides; the form only says what is wrong early.
import {useEffect, useState} from 'react';
import {BusFront, Check, Clock, MapPin, Wallet, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {ACTIVITY_LIMITS, DECLINE_KINDS, DECLINE_LABELS, formatPrice} from '../../lib/activity-offers';
import type {DeclineKind} from '../../lib/activity-offers';

export type ActivityChild = {schoolId: string; schoolName: string; id: string; name: string; grade: string; classroom: string};
type Offer = {
  id: string; title: string; kind: string; destination: string; date: string; meetingTime: string; departureTime: string; returnTime: string; supervisor: string;
  details: string; bring: string; priceHalalas: number; paymentNote: string; replyBy: string; status: string;
};
type Item = {answerId: string; schoolId: string; studentId: string; studentName: string; offer: Offer; answer: 'pending' | 'approved' | 'declined'; declineKind: string; declineNote: string; window: 'open' | 'cancelled' | 'past'};

const KIND_LABEL: Record<string, {ar: string; en: string}> = {trip: {ar: 'رحلة', en: 'Trip'}, project: {ar: 'مشروع', en: 'Project'}, activity: {ar: 'نشاط', en: 'Activity'}};

/** «13:30» as «1:30 م» / «1:30 PM». */
function clock(value: string, language: 'ar' | 'en'): string {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return value;
  const hour = Number(match[1]);
  const suffix = hour >= 12 ? (language === 'en' ? 'PM' : 'م') : (language === 'en' ? 'AM' : 'ص');
  return `${hour % 12 || 12}:${match[2]} ${suffix}`;
}

/** How many offers wait for an answer, per child (`schoolId:studentId`), for the number on the tab. Reloads when `refresh` changes. */
export function useWaitingActivities(refresh: unknown): Record<string, number> {
  const [waiting, setWaiting] = useState<Record<string, number>>({});
  useEffect(() => {
    let live = true;
    requestApi('/api/parent/activities').then((answer) => {
      if (!live) return;
      const next: Record<string, number> = {};
      for (const item of answer.items as Item[]) {
        if (item.window === 'open' && item.answer === 'pending') {
          const key = `${item.schoolId}:${item.studentId}`;
          next[key] = (next[key] ?? 0) + 1;
        }
      }
      setWaiting(next);
    }).catch(() => { if (live) setWaiting({}); });
    return () => { live = false; };
  }, [refresh]);
  return waiting;
}

export default function Activities({child, language, onChanged}: {child: ActivityChild; language: 'ar' | 'en'; onChanged?: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [items, setItems] = useState<Item[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== tick;
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  // The decline form of one offer at a time.
  const [declining, setDeclining] = useState('');
  const [kind, setKind] = useState<DeclineKind>('price');
  const [note, setNote] = useState('');

  useEffect(() => {
    let live = true;
    requestApi('/api/parent/activities').then((answer) => {
      if (!live) return;
      setItems(answer.items);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل الأنشطة', 'Could not load the activities'));
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, language]);

  const mine = items.filter((item) => item.schoolId === child.schoolId && item.studentId === child.id);

  async function answer(item: Item, choice: 'approved' | 'declined') {
    setBusy(true); setError(''); setMessage('');
    try {
      await requestApi('/api/parent/activities', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'answer', answerId: item.answerId, answer: choice, declineKind: choice === 'declined' ? kind : undefined, note: choice === 'declined' ? note : undefined})});
      setMessage(choice === 'approved' ? t('سُجلت موافقتك. وصل ردك إلى المدرسة.', 'Your approval is saved. The school has your answer.') : t('سُجل اعتذارك مع السبب. وصل ردك إلى المدرسة.', 'Your decline is saved with the reason. The school has your answer.'));
      setDeclining(''); setNote(''); setKind('price');
      setTick((n) => n + 1);
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر حفظ ردك', 'Could not save your answer'));
    } finally {
      setBusy(false);
    }
  }

  const state = (item: Item): {tone: Tone; label: string} => {
    if (item.window === 'cancelled') return {tone: 'slate', label: t('ألغتها المدرسة', 'Cancelled by the school')};
    if (item.answer === 'approved') return {tone: 'green', label: t('وافقت', 'Approved')};
    if (item.answer === 'declined') return {tone: 'red', label: t('اعتذرت', 'Declined')};
    return item.window === 'past' ? {tone: 'slate', label: t('انتهى وقت الرد', 'Time to answer is over')} : {tone: 'amber', label: t('بانتظار ردك', 'Waiting for your answer')};
  };
  const declineLabel = (value: string) => DECLINE_LABELS[value as DeclineKind]?.[language] ?? value;
  const row = (label: string, value: string) => value ? <div className="parent-activity-row"><dt>{label}</dt><dd>{value}</dd></div> : null;

  return <div className="kx-grid">
    {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
    {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}
    {!mine.length && <Card tone="teal" icon={<BusFront size={18}/>} title={t(`رحلات وأنشطة ${child.name}`, `Trips and activities for ${child.name}`)}
      description={t('عندما ترسل المدرسة رحلة أو نشاطًا لابنك ستصلك رسالة هنا، وتوافق أو تعتذر مع ذكر السبب بدل الورقة المطبوعة.', 'When the school sends your child a trip or an activity you will get a message here, and you approve or decline with a reason instead of the printed paper.')}>
      <Empty icon={<BusFront size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لا توجد رحلات أو أنشطة بانتظارك الآن', 'No trips or activities are waiting for you')}</Empty>
    </Card>}
    {mine.map((item) => {
      const s = state(item);
      const offer = item.offer;
      const open = item.window === 'open';
      return <Card key={item.answerId} tone={item.answer === 'pending' && open ? 'amber' : 'teal'} icon={<BusFront size={18}/>} title={offer.title}
        description={`${KIND_LABEL[offer.kind]?.[language] ?? ''} • ${offer.date}`} actions={<Badge tone={s.tone}>{s.label}</Badge>}>
        <dl className="parent-activity-details">
          {row(t('المكان', 'Place'), offer.destination)}
          {row(t('التجمع', 'Meet at'), clock(offer.meetingTime, language))}
          {row(t('الانطلاق', 'Departure'), clock(offer.departureTime, language))}
          {row(t('العودة', 'Back at'), clock(offer.returnTime, language))}
          {row(t('المشرف المسؤول', 'Supervisor'), offer.supervisor)}
          <div className="parent-activity-row"><dt>{t('التكلفة', 'Cost')}</dt><dd><Wallet size={14}/> {formatPrice(offer.priceHalalas, language)}</dd></div>
          {row(t('طريقة الدفع', 'How to pay'), offer.paymentNote)}
          {row(t('ما يحضره الطالب', 'What to bring'), offer.bring)}
          {row(t('تفاصيل', 'Details'), offer.details)}
          {row(t('نرجو الرد قبل', 'Please answer by'), offer.replyBy)}
        </dl>
        {item.answer === 'declined' && <p className="parent-small-time"><Clock size={13}/> {declineLabel(item.declineKind)}{item.declineNote ? ` — ${item.declineNote}` : ''}</p>}
        {open && declining !== item.answerId && <div className="kx-btn-row">
          <button type="button" className="kx-btn is-solid" data-tone="green" disabled={busy || item.answer === 'approved'} onClick={() => void answer(item, 'approved')}><Check size={18}/>{t('موافق', 'Approve')}</button>
          <button type="button" className="kx-btn is-solid" data-tone="red" disabled={busy || item.answer === 'declined'} onClick={() => { setDeclining(item.answerId); setKind('price'); setNote(''); setError(''); setMessage(''); }}><X size={18}/>{t('غير موافق', 'Decline')}</button>
        </div>}
        {open && declining === item.answerId && <form className="kx-grid" onSubmit={(e) => { e.preventDefault(); void answer(item, 'declined'); }}>
          <label className="kx-field">{t('سبب عدم الموافقة', 'Why not')}
            <select className="kx-input" value={kind} onChange={(e) => setKind(e.target.value as DeclineKind)}>
              {DECLINE_KINDS.map((k) => <option key={k} value={k}>{DECLINE_LABELS[k][language]}</option>)}
            </select>
          </label>
          <label className="kx-field">{kind === 'other' ? t('اكتب السبب', 'Write the reason') : t('ملاحظة (اختياري)', 'Note (optional)')}
            <textarea className="kx-input" rows={3} maxLength={ACTIVITY_LIMITS.declineNote} required={kind === 'other'} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={kind === 'price' ? t('مثال: التكلفة أعلى من المتوقع', 'For example: the cost is higher than expected') : kind === 'type' ? t('مثال: لا يناسب عمر ابني', "For example: it does not suit my child's age") : ''}/>
          </label>
          <div className="kx-btn-row">
            <button className="kx-btn is-solid" data-tone="red" disabled={busy || (kind === 'other' && note.trim().length < ACTIVITY_LIMITS.declineOtherMin)}><X size={18}/>{t('إرسال الاعتذار', 'Send the decline')}</button>
            <button type="button" className="kx-btn" disabled={busy} onClick={() => setDeclining('')}>{t('رجوع', 'Back')}</button>
          </div>
        </form>}
        {item.window === 'past' && item.answer === 'pending' && <p className="parent-small-time"><MapPin size={13}/> {t('جاء يوم النشاط. تواصل مع المدرسة إن أردت الاشتراك.', 'The day has come. Contact the school if you want to join.')}</p>}
      </Card>;
    })}
  </div>;
}
