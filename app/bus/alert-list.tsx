'use client';
// The alerts of the school's buses and how an alert is settled (docs/SCHOOL-BUS.md): a child who was still on the bus when a trip was about to close, a child nobody
// accounted for, a child on the wrong bus, a trip closed without the sticker behind the bus. Settling takes the words of the person who read it. Used by the operator
// and by Student Affairs; `resolve` is the call each of them makes.
import {useState} from 'react';
import {Check, ShieldAlert, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {timeText, say} from '../../lib/bus-client';
import type {Language} from '../../lib/bus-client';
import {ALERT_LABELS} from '../../lib/bus-rules';
import type {AlertOut} from './bus-types';

export default function AlertList({alerts, language, resolve}: {alerts: AlertOut[]; language: Language; resolve: (alertId: string, resolution: string) => Promise<string>}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [open, setOpen] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function settle(id: string) {
    setBusy(true); setError('');
    const problem = await resolve(id, text);
    setBusy(false);
    if (problem) setError(problem); else { setOpen(''); setText(''); }
  }

  return <Card tone={alerts.length ? 'red' : 'green'} icon={<ShieldAlert size={18}/>} title={t('التنبيهات', 'Alerts')}
    description={t('تنبيه لم يُعالج بعد. اكتب ما تم بشأنه ليُغلق.', 'Alerts nobody has settled yet. Write what was done to settle one.')}>
    {alerts.length === 0 && <Empty icon={<Check size={24}/>}>{t('لا توجد تنبيهات مفتوحة.', 'No open alerts.')}</Empty>}
    {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error}</Notice>}
    <ul className="bus-list">
      {alerts.map((alert) => <li key={alert.id} className="bus-row" data-due="true">
        <div>
          <span className="bus-name">{say(ALERT_LABELS[alert.kind], language)}</span>
          <span className="bus-sub">{alert.studentName && `${alert.studentName} • `}{alert.detail} • {timeText(alert.createdAt)}</span>
          {open === alert.id && <div className="bus-form">
            <label className="kx-field">{t('ماذا تم بشأنه؟', 'What was done about it?')}<input className="kx-input" value={text} maxLength={200} onChange={(event) => setText(event.target.value)}/></label>
            <div className="kx-btn-row">
              <button type="button" className="kx-btn is-solid" disabled={busy || text.trim().length < 3} onClick={() => { void settle(alert.id); }}><Check size={18}/><span className="kx-btn-text">{t('إغلاق التنبيه', 'Settle')}</span></button>
              <button type="button" className="kx-btn" onClick={() => { setOpen(''); setText(''); }}><X size={18}/><span className="kx-btn-text">{t('إلغاء', 'Cancel')}</span></button>
            </div>
          </div>}
        </div>
        <div className="bus-actions">
          <Badge tone="red">{alert.kind === 'unexpected_rider' ? t('باص خطأ', 'Wrong bus') : alert.kind === 'off_school' ? t('بعيد عن المدرسة', 'Away from school') : t('عاجل', 'Urgent')}</Badge>
          {open !== alert.id && <button type="button" className="kx-btn is-small" onClick={() => { setOpen(alert.id); setText(''); setError(''); }}><Check size={16}/><span className="kx-btn-text">{t('معالجة', 'Settle')}</span></button>}
        </div>
      </li>)}
    </ul>
  </Card>;
}
