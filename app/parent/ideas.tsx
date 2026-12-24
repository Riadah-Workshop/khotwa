'use client';
// The "Ideas and contact" section of the Parent Portal («الأفكار والتواصل»): a parent sends the school an idea or a suggestion (about the school, its transport,
// its cafeteria or its activities) or asks to talk to it, and reads the reply of Student Affairs here, on the same card. An idea the school has not looked at yet can
// be taken back. lib/family-portal.ts holds the rules, app/api/parent/family the route. The server decides; the form only says what is wrong early.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, Lightbulb, Plus, RefreshCw, Send, Trash2, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {useAsk} from '../ui/ask';
import {requestApi} from '../../lib/client-api';
import {AREA_LABELS, FAMILY_PORTAL_LIMITS, IDEA_AREAS, IDEA_STATUS_LABELS} from '../../lib/family-portal';
import type {IdeaArea, IdeaStatus} from '../../lib/family-portal';
import type {FamilyChild} from './child-info';

type Idea = {id: string; schoolId: string; studentId: string; area: IdeaArea; title: string; details: string; status: IdeaStatus; reply: string; repliedBy: string; repliedAt: string; unread: boolean; createdAt: string};
type Tone = 'amber' | 'blue' | 'green' | 'slate';
const STATUS_TONE: Record<IdeaStatus, Tone> = {new: 'amber', review: 'blue', adopted: 'green', declined: 'slate'};
const dayOf = (stamp: string) => stamp.slice(0, 10);

export default function Ideas({child, language, onChanged}: {child: FamilyChild; language: 'ar' | 'en'; onChanged?: () => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const {ask, node: askNode} = useAsk();
  const [ideas, setIdeas] = useState<Idea[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== tick;
  const reload = () => { setTick((n) => n + 1); onChanged?.(); };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [area, setArea] = useState<IdeaArea>('school');
  const [title, setTitle] = useState('');
  const [details, setDetails] = useState('');

  useEffect(() => {
    let live = true;
    requestApi('/api/parent/family').then(async (answer) => {
      if (!live) return;
      const all = answer.ideas as Idea[];
      setIdeas(all);
      setLoadError('');
      // Opening the section is reading the school's replies to this child's ideas.
      const unread = all.filter((idea) => idea.unread && idea.schoolId === child.schoolId && idea.studentId === child.id);
      if (unread.length) {
        try {
          for (const idea of unread) await requestApi('/api/parent/family', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'idea_read', id: idea.id})});
          if (live) onChanged?.();
        } catch { /* they stay unread and are marked the next time */ }
      }
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل الأفكار', 'Could not load the ideas'));
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, language]);

  const post = (body: Record<string, unknown>) => requestApi('/api/parent/family', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  async function run(work: () => Promise<string>, fallback: string) {
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await work()); } catch (e) { setError(e instanceof Error ? e.message : fallback); } finally { setBusy(false); reload(); }
  }
  async function send(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      await post({op: 'idea_add', schoolId: child.schoolId, studentId: child.id, area, title, details});
      setTitle(''); setDetails(''); setArea('school');
      return t('وصلت فكرتك إلى وكيل شؤون الطلاب. سيظهر الرد هنا.', 'Your idea reached Student Affairs. The reply will appear here.');
    }, t('تعذر إرسال الفكرة', 'Could not send the idea'));
  }

  const mine = ideas.filter((idea) => idea.schoolId === child.schoolId && idea.studentId === child.id);

  return <div className="kx-grid">
    {askNode}
    {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
    {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}

    <Card tone="amber" icon={<Lightbulb size={18}/>} title={t(`أفكاري ومراسلاتي مع المدرسة — ${child.name}`, `My ideas and messages to the school — ${child.name}`)}
      description={t('اقترح فكرة لتحسين المدرسة أو النقل أو المقصف أو الأنشطة، أو اطلب التواصل مع المدرسة. يقرؤها وكيل شؤون الطلاب ويردّ عليك هنا.', 'Suggest an idea for the school, its transport, its cafeteria or its activities, or ask to talk to the school. Student Affairs reads it and replies here.')}
      actions={<button type="button" className="kx-btn is-small" disabled={loading} onClick={reload}><RefreshCw size={13}/> {t('تحديث', 'Refresh')}</button>}>
      {mine.length
        ? <div className="kx-grid">{mine.map((idea) => <div key={idea.id} style={{padding: '10px 12px', borderRadius: 8, border: '1px solid #d9dee3', background: '#fff'}}>
          <div style={{display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap'}}>
            <strong>{idea.title}</strong>
            <Badge tone="blue">{AREA_LABELS[idea.area]?.[language] ?? idea.area}</Badge>
            <Badge tone={STATUS_TONE[idea.status] ?? 'slate'}>{IDEA_STATUS_LABELS[idea.status]?.[language] ?? idea.status}</Badge>
            <small className="parent-small-time" dir="ltr">{dayOf(idea.createdAt)}</small>
          </div>
          <div style={{whiteSpace: 'pre-wrap', marginBlock: 6}}>{idea.details}</div>
          {idea.reply && <div style={{padding: '8px 10px', borderRadius: 8, background: '#eef6ff'}}>
            <small className="parent-small-time">{idea.repliedBy || t('المدرسة', 'The school')} • {dayOf(idea.repliedAt)}</small>
            <div style={{whiteSpace: 'pre-wrap'}}>{idea.reply}</div>
          </div>}
          {idea.status === 'new' && <div className="kx-btn-row" style={{marginTop: 6}}>
            <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} onClick={() => ask({
              message: t('هل تريد سحب هذه الفكرة؟ لم تنظر فيها المدرسة بعد.', 'Do you want to take this idea back? The school has not looked at it yet.'),
              yes: t('سحب الفكرة', 'Take it back'), no: t('إلغاء', 'Cancel'), danger: true,
              run: () => void run(async () => { await post({op: 'idea_remove', id: idea.id}); return t('سُحبت الفكرة.', 'The idea was taken back.'); }, t('تعذر سحب الفكرة', 'Could not take the idea back')),
            })}><Trash2 size={13}/> {t('سحب الفكرة', 'Take it back')}</button>
          </div>}
        </div>)}</div>
        : <Empty icon={<Lightbulb size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم ترسل أي فكرة بعد', 'You have not sent any idea yet')}</Empty>}
    </Card>

    <Card tone="blue" icon={<Plus size={18}/>} title={t('فكرة أو طلب تواصل جديد', 'A new idea or request to talk')}
      description={t('اختر «طلب تواصل مع المدرسة» إذا كنت تريد أن تتصل بك المدرسة أو تجيب عن سؤال.', 'Choose «A request to talk to the school» if you want the school to call you or answer a question.')}>
      <form className="kx-grid" onSubmit={send}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('الموضوع', 'The subject')}<select className="kx-input" value={area} onChange={(e) => setArea(e.target.value as IdeaArea)}>{IDEA_AREAS.map((v) => <option key={v} value={v}>{AREA_LABELS[v][language]}</option>)}</select></label>
          <label className="kx-field">{t('العنوان', 'Title')}<input className="kx-input" required minLength={FAMILY_PORTAL_LIMITS.idea.title.min} maxLength={FAMILY_PORTAL_LIMITS.idea.title.max} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('مثال: إضافة حافلة صباحية', 'For example: a morning bus')}/></label>
          <label className="kx-field" style={{gridColumn: '1 / -1'}}>{t('الشرح', 'Details')}
            <textarea className="kx-input" rows={4} required minLength={FAMILY_PORTAL_LIMITS.idea.details.min} maxLength={FAMILY_PORTAL_LIMITS.idea.details.max} value={details} onChange={(e) => setDetails(e.target.value)}
              placeholder={t('اشرح فكرتك أو سؤالك، وأفضل وقت للتواصل إن لزم.', 'Explain your idea or question, and the best time to reach you if needed.')}/>
          </label>
        </div>
        <div className="kx-btn-row"><button className="kx-btn is-solid" data-tone="blue" disabled={busy || loading || title.trim().length < FAMILY_PORTAL_LIMITS.idea.title.min || details.trim().length < FAMILY_PORTAL_LIMITS.idea.details.min}><Send size={18}/> {t('إرسال إلى المدرسة', 'Send to the school')}</button></div>
      </form>
    </Card>
  </div>;
}
