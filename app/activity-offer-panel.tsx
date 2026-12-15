'use client';
// Student Affairs: send a trip, project or activity from the school's list to the parents of its children, and see who answered what and why.
// The place, the times, the supervisor and the details come from the trip itself; the school adds the price, how to pay, what to bring and the day
// it wants the answers by. lib/activity-offers.ts holds the rules, app/api/activity-offers the route, docs/ACTIVITY-APPROVALS.md the screens.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {BusFront, Check, RefreshCw, Send, X} from 'lucide-react';
import './ui/kx.css';
import {Badge, Card, Notice} from './ui/kx';
import type {Tone} from './ui/kx';
import {useAsk} from './ui/ask';
import {requestApi} from '../lib/client-api';
import {ACTIVITY_LIMITS, DECLINE_LABELS, formatPrice} from '../lib/activity-offers';
import type {DeclineKind} from '../lib/activity-offers';

type Language = 'ar' | 'en';
type Counts = {total: number; pending: number; approved: number; declined: number; price: number; type: number; other: number};
type Answer = {id: string; studentName: string; grade: string; classroom: string; answer: 'pending' | 'approved' | 'declined'; declineKind: string; declineNote: string; answeredAt: string};
type Offer = {id: string; priceHalalas: number; paymentNote: string; bring: string; replyBy: string; sentAt: string};

const TONE: Record<string, Tone> = {pending: 'amber', approved: 'green', declined: 'red'};

export default function ActivityOfferPanel({tripId, eventDate, today, locked, readOnly = false, language = 'ar', onChanged}: {tripId: string; eventDate: string; today: string; locked: boolean; readOnly?: boolean; language?: Language; onChanged?: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [remindedToday, setRemindedToday] = useState(false);
  const [tick, setTick] = useState(0);
  const [loadedKey, setLoadedKey] = useState('');
  const key = `${tripId}:${tick}`;
  const loading = loadedKey !== key;
  const reload = () => setTick((n) => n + 1);
  const [price, setPrice] = useState('');
  const [paymentNote, setPaymentNote] = useState('');
  const [bring, setBring] = useState('');
  const [replyBy, setReplyBy] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const {ask, node: askNode} = useAsk();

  useEffect(() => {
    let live = true;
    requestApi(`/api/activity-offers?trip=${encodeURIComponent(tripId)}`).then((answer) => {
      if (!live) return;
      setOffer(answer.offer);
      setCounts(answer.counts);
      setAnswers(answer.answers);
      setRemindedToday(Boolean(answer.remindedToday));
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل موافقات الأنشطة', 'Could not load the activity approvals'));
    }).finally(() => {
      if (live) setLoadedKey(key);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, language]);

  const post = (body: Record<string, unknown>) => requestApi('/api/activity-offers', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  async function act(body: Record<string, unknown>, done: (answer: Record<string, number>) => string, fallback: string) {
    setBusy(true); setError(''); setMessage('');
    try {
      const answer = await post(body);
      setMessage(done(answer));
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : fallback);
    } finally {
      setBusy(false);
      reload();
    }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    await act({op: 'send', tripId, price, paymentNote, bring, replyBy}, (answer) => {
      setPrice(''); setPaymentNote(''); setBring(''); setReplyBy('');
      const missing = answer.noPhone ? t(` وعدد ${answer.noPhone} طالب بلا رقم ولي أمر صالح، يبقى لهم النموذج الورقي.`, ` ${answer.noPhone} child(ren) have no usable parent number: the paper form stays for them.`) : '';
      return t(`أُرسل الطلب إلى أولياء أمور ${answer.sent} طالب.${missing}`, `Sent to the parents of ${answer.sent} child(ren).${missing}`);
    }, t('تعذر الإرسال', 'Could not send'));
  }
  const reason = (a: Answer) => a.answer !== 'declined' ? '' : `${DECLINE_LABELS[a.declineKind as DeclineKind]?.[language] ?? ''}${a.declineNote ? ` — ${a.declineNote}` : ''}`;
  const stateLabel = (value: string) => value === 'approved' ? t('وافق', 'Approved') : value === 'declined' ? t('اعتذر', 'Declined') : t('بانتظار الرد', 'Waiting');

  const canSend = !locked && !readOnly && eventDate > today;
  return <Card tone="teal" icon={<BusFront size={18}/>} title={t('إرسال لأولياء الأمور للموافقة', 'Send to parents for approval')}
    description={t('بدل الورقة المطبوعة: يصل ولي الأمر إشعار بالتفاصيل والتكلفة، ويوافق أو يعتذر مع ذكر السبب.', 'Instead of the printed paper: the parent gets a notification with the details and the cost, and approves or declines with a reason.')}
    actions={<button type="button" className="secondary" disabled={loading} onClick={() => { reload(); onChanged?.(); }}><RefreshCw size={14}/> {t('تحديث', 'Refresh')}</button>}>
    {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
    {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}
    {!offer && !loading && (canSend
      ? <form className="kx-grid" onSubmit={send}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('التكلفة بالريال (0 = مجاني)', 'Cost in riyals (0 = free)')}
            <input className="kx-input" inputMode="decimal" dir="ltr" required value={price} placeholder="0" onChange={(e) => setPrice(e.target.value)}/>
          </label>
          <label className="kx-field">{t('الرد المطلوب قبل (اختياري)', 'Answer wanted by (optional)')}
            <input className="kx-input" type="date" dir="ltr" value={replyBy} min={today || undefined} max={eventDate} onChange={(e) => setReplyBy(e.target.value)}/>
          </label>
          <label className="kx-field" style={{gridColumn: '1 / -1'}}>{t('طريقة الدفع (اختياري)', 'How to pay (optional)')}
            <input className="kx-input" maxLength={ACTIVITY_LIMITS.paymentNote} value={paymentNote} placeholder={t('مثال: تُسلَّم للمعلم المشرف نقدًا قبل الرحلة', 'For example: cash to the supervising teacher before the trip')} onChange={(e) => setPaymentNote(e.target.value)}/>
          </label>
          <label className="kx-field" style={{gridColumn: '1 / -1'}}>{t('ما يحضره الطالب (اختياري)', 'What the child brings (optional)')}
            <textarea className="kx-input" rows={2} maxLength={ACTIVITY_LIMITS.bring} value={bring} placeholder={t('مثال: وجبة خفيفة، قبعة، زجاجة ماء', 'For example: a snack, a hat, a water bottle')} onChange={(e) => setBring(e.target.value)}/>
          </label>
        </div>
        <p className="muted small">{t('المكان وأوقات التجمع والانطلاق والعودة والمشرف والتفاصيل تؤخذ من بيانات الرحلة أعلاه.', 'The place, the meeting, departure and return times, the supervisor and the details come from the trip above.')}</p>
        <div className="kx-btn-row"><button className="primary" disabled={busy}><Send size={16}/> {t('إرسال لأولياء الأمور', 'Send to parents')}</button></div>
      </form>
      : <p className="muted">{readOnly ? t('عرض فقط.', 'View only.') : locked ? t('الرحلة مغلقة أو منفذة. أعد فتحها قبل الإرسال.', 'The trip is closed or done. Reopen it before sending.') : t('جاء يوم النشاط، فلا يمكن إرساله لأولياء الأمور.', 'The day has come: it can no longer be sent to parents.')}</p>)}
    {offer && counts && <>
      <div className="kx-btn-row">
        <Badge tone="amber">{t(`بانتظار الرد ${counts.pending}`, `Waiting ${counts.pending}`)}</Badge>
        <Badge tone="green">{t(`وافق ${counts.approved}`, `Approved ${counts.approved}`)}</Badge>
        <Badge tone="red">{t(`اعتذر ${counts.declined}`, `Declined ${counts.declined}`)}</Badge>
        {counts.declined > 0 && <span className="muted small">{t(`السعر ${counts.price} • نوع النشاط ${counts.type} • أخرى ${counts.other}`, `Price ${counts.price} • Kind of activity ${counts.type} • Other ${counts.other}`)}</span>}
      </div>
      <p className="muted small">{t(`التكلفة: ${formatPrice(offer.priceHalalas)}`, `Cost: ${formatPrice(offer.priceHalalas, 'en')}`)}{offer.replyBy ? ` • ${t('الرد قبل', 'Answer by')} ${offer.replyBy}` : ''}</p>
      <div className="table-wrap"><table><thead><tr><th>{t('الطالب', 'Student')}</th><th>{t('الصف', 'Class')}</th><th>{t('الرد', 'Answer')}</th><th>{t('السبب', 'Reason')}</th></tr></thead><tbody>
        {answers.map((a) => <tr key={a.id}><td>{a.studentName}</td><td>{a.grade} / {a.classroom}</td><td><Badge tone={TONE[a.answer] || 'slate'}>{stateLabel(a.answer)}</Badge></td><td>{reason(a)}</td></tr>)}
      </tbody></table></div>
      {!readOnly && <div className="kx-btn-row">
        <button type="button" className="secondary" disabled={busy || counts.pending === 0 || remindedToday || eventDate <= today} onClick={() => void act({op: 'remind', offerId: offer.id}, (answer) => t(`أُرسل تذكير إلى ${answer.reminded} من أولياء الأمور.`, `A reminder went to ${answer.reminded} parent(s).`), t('تعذر إرسال التذكير', 'Could not send the reminder'))}>{remindedToday ? t('أُرسل تذكير اليوم', 'Reminder sent today') : t('تذكير من لم يرد', 'Remind those who have not answered')}</button>
        <button type="button" className="ghost" disabled={busy} onClick={() => ask({
          message: t('إلغاء الإرسال؟ سيُبلَّغ أولياء الأمور، وتُمسح الردود التي وصلت عبر التطبيق، ويمكنك إرساله من جديد بسعر أو تفاصيل أخرى.', 'Cancel the sending? Parents are told, the answers that came through the app are cleared, and you can send it again with another price or details.'),
          yes: t('نعم، ألغِ الإرسال', 'Yes, cancel it'), no: t('رجوع', 'Back'), danger: true,
          run: () => { void act({op: 'cancel', offerId: offer.id}, () => t('أُلغي الإرسال وأُبلغ أولياء الأمور.', 'The sending was cancelled and parents were told.'), t('تعذر الإلغاء', 'Could not cancel')); },
        })}>{t('إلغاء الإرسال', 'Cancel the sending')}</button>
      </div>}
    </>}
    {loading && !offer && <p className="muted">{t('جارٍ التحميل…', 'Loading…')}</p>}
    {askNode}
  </Card>;
}
