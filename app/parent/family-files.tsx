'use client';
// The files a parent attaches in the Parent Portal to a note (a medical report), to the custody record (the deed) and to a complaint (a photo): one PDF or JPG
// of at most 2 MB each, up to three to a subject. A big JPG is made smaller first (excuse-file.ts, the same as the absence excuse); a PDF cannot be.
// lib/family-portal.ts holds the rules, app/api/parent/family/file the route. The server decides; this only says what is wrong early.
import {useRef, useState} from 'react';
import {Paperclip, Trash2} from 'lucide-react';
import {requestApi} from '../../lib/client-api';
import {FAMILY_PORTAL_LIMITS} from '../../lib/family-portal';
import type {FileSubject} from '../../lib/family-portal';
import {excuseSizeLabel, prepareExcuseFile} from './excuse-file';

export type PortalFile = {id: string; kind: string; subjectId: string; name: string; mime: string; size: number; at: string};

/** Sends one file to a subject. Throws with the server's own words when it is refused. */
export async function uploadFamilyFile(kind: FileSubject, id: string, file: File) {
  const form = new FormData();
  form.append('kind', kind);
  form.append('id', id);
  form.append('file', file);
  return requestApi('/api/parent/family/file', {method: 'POST', body: form});
}
/** What is wrong with a chosen file in words, or '' when it can be sent (a JPG over 2 MB is shrunk, the file returned is the one to send). */
export async function chooseFamilyFile(picked: File, language: 'ar' | 'en'): Promise<{file: File} | {problem: string}> {
  const prepared = await prepareExcuseFile(picked);
  if (prepared.ok) return {file: prepared.file};
  return {problem: prepared.reason === 'type'
    ? (language === 'en' ? 'The attachment must be a PDF or a JPG file' : 'المرفق يجب أن يكون ملف PDF أو JPG')
    : (language === 'en' ? 'The attachment can be 2 MB at most' : 'الحد الأقصى للمرفق 2 ميجابايت')};
}
export const familyFileUrl = (id: string) => `/api/parent/family/file?id=${encodeURIComponent(id)}`;

/** The files of one subject with the buttons to attach and to take off. `disabled` keeps it as a list only (a closed complaint). */
export function FamilyFiles({kind, id, files, language, label, disabled, onChanged}: {
  kind: FileSubject; id: string; files: readonly PortalFile[]; language: 'ar' | 'en'; label?: string; disabled?: boolean; onChanged: () => void;
}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const picker = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const mine = files.filter((file) => file.kind === kind && file.subjectId === id);
  const full = mine.length >= FAMILY_PORTAL_LIMITS.filesPerSubject;

  async function attach(picked: File | undefined) {
    if (!picked) return;
    setBusy(true); setError('');
    try {
      const chosen = await chooseFamilyFile(picked, language);
      if ('problem' in chosen) { setError(chosen.problem); return; }
      await uploadFamilyFile(kind, id, chosen.file);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر رفع المرفق', 'Could not attach the file'));
    } finally {
      setBusy(false);
      if (picker.current) picker.current.value = '';
    }
  }
  async function remove(file: PortalFile) {
    setBusy(true); setError('');
    try {
      await requestApi('/api/parent/family/file', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({op: 'remove', id: file.id})});
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('تعذر حذف المرفق', 'Could not remove the file'));
    } finally {
      setBusy(false);
    }
  }

  return <div className="parent-files" style={{display: 'grid', gap: 6}}>
    {label && <strong>{label}</strong>}
    {mine.length > 0 && <ul className="kx-list" style={{margin: 0}}>
      {mine.map((file) => <li key={file.id} style={{display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap'}}>
        <a href={familyFileUrl(file.id)}><Paperclip size={13}/> {file.name}</a>
        <span className="parent-small-time" dir="ltr">{excuseSizeLabel(file.size)}</span>
        {!disabled && <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} aria-label={t(`حذف المرفق ${file.name}`, `Remove the file ${file.name}`)} onClick={() => void remove(file)}><Trash2 size={13}/></button>}
      </li>)}
    </ul>}
    {!disabled && <div className="kx-btn-row">
      <input ref={picker} type="file" hidden accept="application/pdf,image/jpeg" onChange={(e) => { void attach(e.target.files?.[0]); }}/>
      <button type="button" className="kx-btn is-small" disabled={busy || full} onClick={() => picker.current?.click()}><Paperclip size={14}/> {full ? t('اكتمل عدد الملفات', 'The files are full') : t('إرفاق ملف', 'Attach a file')}</button>
      <span className="parent-small-time">{t(`ملف PDF أو JPG حتى 2 ميجابايت (حتى ${FAMILY_PORTAL_LIMITS.filesPerSubject} ملفات).`, `A PDF or JPG up to 2 MB (up to ${FAMILY_PORTAL_LIMITS.filesPerSubject} files).`)}</span>
    </div>}
    {error && <span className="parent-small-time" role="alert" style={{color: '#b42318'}}>{error}</span>}
  </div>;
}
