'use client';
import {Star} from 'lucide-react';
import {LIMITS} from '../../lib/notifications';
import {CATEGORY_TONE, categoryLabel} from './inbox-ui';
import type {Language} from './inbox-ui';

/** One button per kind of notice. The label is always written; the colour only helps. */
export function CategoryPicker({categories, value, onChange, language, legend}: {categories: readonly string[]; value: string; onChange: (id: string) => void; language: Language; legend: string}) {
  return <div className="ibx-section" role="group" aria-label={legend}>
    <h3>{legend}</h3>
    <div className="ibx-picks">
      {categories.map((id) => <button key={id} type="button" className="ibx-pick" data-tone={CATEGORY_TONE[id] || 'slate'} aria-pressed={value === id} onClick={() => onChange(id)}>{categoryLabel(id, language)}</button>)}
    </div>
  </div>;
}

export function PriorityToggle({value, onChange, language}: {value: 'normal' | 'important'; onChange: (value: 'normal' | 'important') => void; language: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  return <label className="kx-check"><input type="checkbox" checked={value === 'important'} onChange={(event) => onChange(event.target.checked ? 'important' : 'normal')}/><Star size={16} aria-hidden="true"/>{t('إشعار مهم (يظهر بعلامة مميزة)', 'Mark as important (shown with a flag)')}</label>;
}

/** The title and the text of a notice, with the length written under each so nobody writes a message that will be refused. */
export function TextFields({title, body, onTitle, onBody, language}: {title: string; body: string; onTitle: (value: string) => void; onBody: (value: string) => void; language: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  return <>
    <label className="kx-field">{t('العنوان', 'Title')}
      <input className="kx-input" value={title} maxLength={LIMITS.title.max} onChange={(event) => onTitle(event.target.value)} required/>
      <span className="ibx-counter" data-over={title.trim().length > 0 && title.trim().length < LIMITS.title.min}>{title.length} / {LIMITS.title.max}</span>
    </label>
    <label className="kx-field">{t('نص الإشعار', 'Message')}
      <textarea className="ibx-textarea" value={body} maxLength={LIMITS.body.max} onChange={(event) => onBody(event.target.value)} required/>
      <span className="ibx-counter" data-over={body.length >= LIMITS.body.max}>{body.length} / {LIMITS.body.max}</span>
    </label>
  </>;
}
