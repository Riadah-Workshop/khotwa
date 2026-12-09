'use client';
import {useState} from 'react';
import {Bell, Inbox, Send} from 'lucide-react';
import '../ui/kx.css';
import './inbox.css';
import {Notice, TabPanel, Tabs} from '../ui/kx';
import InboxPanel from './inbox-panel';
import StudentComposer from './student-composer';
import type {ComposerStudent} from './student-composer';
import type {Language} from './inbox-ui';

/**
 * The Student Affairs page for notifications: write to the parents of chosen students, and read what the
 * administration announced to the school. A view-only account only reads; the system administrator, who has no
 * inbox of his own, only writes.
 */
export default function NotificationsTab({students, language = 'ar', readOnly = false, mainAdmin = false, unread = 0, onUnread}: {students: ComposerStudent[]; language?: Language; readOnly?: boolean; mainAdmin?: boolean; unread?: number; onUnread?: (count: number) => void}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const canSend = !readOnly || mainAdmin;
  const hasInbox = !mainAdmin;
  const [section, setSection] = useState<'send' | 'inbox'>(canSend ? 'send' : 'inbox');
  const items = [
    ...(canSend ? [{id: 'send', label: t('إشعار لأولياء الأمور', 'Notify parents'), icon: <Send size={18}/>, tone: 'teal' as const}] : []),
    ...(hasInbox ? [{id: 'inbox', label: t('صندوق الوارد', 'Inbox'), icon: <Inbox size={18}/>, tone: 'blue' as const, badge: unread}] : []),
  ];
  return <div className="kx-scope ibx" data-accent="teal" dir={language === 'en' ? 'ltr' : 'rtl'} lang={language}>
    {readOnly && !mainAdmin && <Notice tone="slate" icon={<Bell size={18}/>}>{t('حسابك للمشاهدة فقط: يمكنك قراءة الإشعارات دون إرسالها.', 'Your account is view-only: you can read notifications but not send them.')}</Notice>}
    {items.length > 1 && <Tabs menu idPrefix="ntf" label={t('أقسام الإشعارات', 'Notification sections')} value={section} onChange={(id) => setSection(id as 'send' | 'inbox')} rtl={language !== 'en'} items={items}/>}
    {/* The writing page stays mounted while the inbox is open, so a half-written notice is not lost. */}
    {canSend && <div role={items.length > 1 ? 'tabpanel' : undefined} id="ntf-panel-send" aria-labelledby={items.length > 1 ? 'ntf-tab-send' : undefined} hidden={items.length > 1 && section !== 'send'}><StudentComposer students={students} language={language}/></div>}
    {hasInbox && <TabPanel idPrefix="ntf" id="inbox" active={section === 'inbox' || (items.length === 1 && !canSend)}>
      <InboxPanel language={language} accent="teal" onUnread={onUnread}/>
    </TabPanel>}
  </div>;
}
