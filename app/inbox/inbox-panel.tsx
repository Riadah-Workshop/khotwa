'use client';
import {useCallback, useEffect, useState} from 'react';
import {ArrowLeft, ArrowRight, Bell, CheckCheck, GraduationCap, Megaphone, RefreshCw, School, Star, X} from 'lucide-react';
import '../ui/kx.css';
import './inbox.css';
import {Badge, Empty, Notice} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {canBackgroundRefresh} from '../../lib/refresh-activity';
import {CATEGORY_TONE, categoryLabel, formatWhen} from './inbox-ui';
import type {InboxItem, Language} from './inbox-ui';

type Props = {
  language?: Language;
  /** The colour of the screen it sits in. */
  accent?: Tone;
  /** Told the new unread number whenever it changes, so a badge elsewhere on the screen stays right. */
  onUnread?: (count: number) => void;
};

/**
 * The inbox every role has: what the school or the administration sent to this account. The list shows a short preview;
 * opening one shows everything and marks it read. The text is shown as plain text, never as HTML.
 */
export default function InboxPanel({language = 'ar', accent = 'green', onUnread}: Props) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const rtl = language === 'ar';
  const [items, setItems] = useState<InboxItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [error, setError] = useState('');
  const [openId, setOpenId] = useState('');
  const [detail, setDetail] = useState<InboxItem | null>(null);
  const [detailError, setDetailError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    try {
      const answer = await requestApi('/api/inbox');
      setItems(Array.isArray(answer.items) ? answer.items : []);
      setError('');
    } catch (problem) {
      setError(problem instanceof Error && problem.message ? problem.message : 'load');
    } finally {
      setLoaded(true);
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    const first = setTimeout(() => { void load(); }, 0);
    const timer = setInterval(() => { if (canBackgroundRefresh()) void load(); }, 60_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [load]);

  const unread = items.filter((item) => !item.read).length;
  // The badge elsewhere on the screen follows this list, whether it changed by reading, by "mark all" or by a refresh.
  useEffect(() => { if (loaded) onUnread?.(unread); }, [loaded, unread, onUnread]);

  async function markRead(ids: string[]) {
    try {
      await requestApi('/api/inbox', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'read', data: {ids}})});
    } catch { return; /* it stays unread and is marked the next time */ }
    setItems((current) => current.map((item) => (ids.includes(item.id) ? {...item, read: true} : item)));
  }

  async function open(id: string) {
    setOpenId(id); setDetail(null); setDetailError('');
    try {
      const answer = await requestApi(`/api/inbox?id=${encodeURIComponent(id)}`);
      setDetail(answer.item as InboxItem);
      if (!(answer.item as InboxItem).read) void markRead([id]);
    } catch (problem) {
      setDetailError(problem instanceof Error ? problem.message : t('تعذر فتح الإشعار', 'Could not open this notification'));
    }
  }

  async function readAll() {
    setBusy(true);
    try {
      await requestApi('/api/inbox', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'read-all', data: {}})});
      setItems((current) => current.map((item) => ({...item, read: true})));
    } catch (problem) {
      setError(problem instanceof Error && problem.message ? problem.message : 'action');
    } finally {
      setBusy(false);
    }
  }

  const shown = unreadOnly ? items.filter((item) => !item.read) : items;
  const Back = rtl ? ArrowRight : ArrowLeft;
  const icon = (item: InboxItem) => (item.kind === 'announcement' ? <Megaphone size={18}/> : <GraduationCap size={18}/>);

  return <div className="kx-scope ibx" data-accent={accent} dir={rtl ? 'rtl' : 'ltr'} lang={language}>
    {openId
      ? <article className="ibx-detail" aria-live="polite">
        <button type="button" className="kx-btn is-small" onClick={() => { setOpenId(''); setDetail(null); }}><Back size={16}/>{t('كل الإشعارات', 'All notifications')}</button>
        {detailError && <Notice tone="red" icon={<X size={18}/>} role="alert">{detailError}</Notice>}
        {!detail && !detailError && <p className="ibx-muted" aria-busy="true">{t('جارٍ الفتح…', 'Opening…')}</p>}
        {detail && <>
          <header className="ibx-detail-head" data-tone={CATEGORY_TONE[detail.category] || 'slate'}>
            <span className="ibx-icon">{icon(detail)}</span>
            <div>
              <h3>{detail.title}</h3>
              <div className="ibx-badges">
                <Badge tone={CATEGORY_TONE[detail.category] || 'slate'}>{categoryLabel(detail.category, language)}</Badge>
                {detail.priority === 'important' && <Badge tone="red" icon={<Star size={13}/>}>{t('مهم', 'Important')}</Badge>}
              </div>
            </div>
          </header>
          <dl className="ibx-facts">
            {detail.studentName && <div><dt>{t('الطالب', 'Student')}</dt><dd>{detail.studentName}</dd></div>}
            {detail.schoolName && <div><dt>{t('المدرسة', 'School')}</dt><dd><School size={14} aria-hidden="true"/> {detail.schoolName}</dd></div>}
            <div><dt>{t('وصل في', 'Received')}</dt><dd>{formatWhen(detail.createdAt, language)}</dd></div>
            {detail.expiresAt && <div><dt>{t('ينتهي في', 'Until')}</dt><dd dir="ltr">{detail.expiresAt}</dd></div>}
          </dl>
          <div className="ibx-body" dir="auto">{detail.body}</div>
        </>}
      </article>
      : <>
        <div className="ibx-bar">
          <div className="ibx-filter" role="group" aria-label={t('عرض', 'Show')}>
            <button type="button" aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>{t('الكل', 'All')} <b>{items.length}</b></button>
            <button type="button" aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>{t('غير المقروء', 'Unread')} <b>{unread}</b></button>
          </div>
          <div className="ibx-actions">
            <button type="button" className="kx-btn is-small" onClick={() => void load()} disabled={busy} aria-label={t('تحديث', 'Refresh')}><RefreshCw size={16} className={busy ? 'kx-spin' : undefined}/>{t('تحديث', 'Refresh')}</button>
            <button type="button" className="kx-btn is-small" onClick={() => void readAll()} disabled={busy || !unread}><CheckCheck size={16}/>{t('تعليم الكل كمقروء', 'Mark all read')}</button>
          </div>
        </div>
        {error && <Notice tone="red" icon={<X size={18}/>} role="alert">{error === 'load' ? t('تعذر تحميل الإشعارات', 'Could not load your notifications') : error === 'action' ? t('تعذر التنفيذ', 'Could not do that') : error}</Notice>}
        {!loaded
          ? <p className="ibx-muted" aria-busy="true">{t('جارٍ التحميل…', 'Loading…')}</p>
          : shown.length === 0
            ? <Empty icon={<Bell size={24}/>}>{unreadOnly ? t('لا توجد إشعارات غير مقروءة', 'Nothing unread') : t('لا توجد إشعارات بعد. ستظهر هنا رسائل المدرسة وإعلانات الإدارة.', 'No notifications yet. Messages from the school and announcements will appear here.')}</Empty>
            : <ul className="ibx-list">
              {shown.map((item) => <li key={item.id}>
                <button type="button" className="ibx-row" data-unread={!item.read} data-tone={CATEGORY_TONE[item.category] || 'slate'} onClick={() => void open(item.id)}>
                  <span className="ibx-icon">{icon(item)}</span>
                  <span className="ibx-row-body">
                    <span className="ibx-row-top">
                      <strong>{item.title}</strong>
                      {!item.read && <span className="ibx-dot" role="img" aria-label={t('غير مقروء', 'Unread')}/>}
                    </span>
                    <span className="ibx-preview">{item.preview}</span>
                    <span className="ibx-row-meta">
                      <Badge tone={CATEGORY_TONE[item.category] || 'slate'}>{categoryLabel(item.category, language)}</Badge>
                      {item.priority === 'important' && <Badge tone="red" icon={<Star size={13}/>}>{t('مهم', 'Important')}</Badge>}
                      {item.studentName && <span>{item.studentName}</span>}
                      <time dateTime={item.createdAt}>{formatWhen(item.createdAt, language)}</time>
                    </span>
                  </span>
                </button>
              </li>)}
            </ul>}
      </>}
  </div>;
}
