'use client';
// The "Emergency contacts and notes" section of the Parent Portal: the people the school may call about the chosen child (mother, father, other family
// members) and notes the school should know (health, allergy, diet, mental or learning needs, social or family circumstances). A note is seen by
// Student Affairs; the cafeteria's agent sees it only when the parent ticks «share with the cafeteria» on that note.
// lib/family-info.ts holds the rules, app/api/parent/child-info the route. The server decides; the form only says what is wrong early.
import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {Check, ContactRound, HeartPulse, Pencil, Phone, Plus, Trash2, UtensilsCrossed, X} from 'lucide-react';
import {Badge, Card, Empty, Notice} from '../ui/kx';
import {requestApi} from '../../lib/client-api';
import {CATEGORY_LABELS, CONTACT_RELATIONS, FAMILY_LIMITS, FOOD_CATEGORIES, NOTE_CATEGORIES, RELATION_LABELS, contactPhone} from '../../lib/family-info';
import type {ContactRelation, NoteCategory} from '../../lib/family-info';
import {FamilyFiles} from './family-files';
import type {PortalFile} from './family-files';

export type FamilyChild = {key: string; schoolId: string; schoolName: string; id: string; name: string; grade: string; classroom: string};
type Contact = {id: string; schoolId: string; studentId: string; name: string; relation: ContactRelation; relationText: string; phone: string};
type Note = {id: string; schoolId: string; studentId: string; category: NoteCategory; text: string; share: boolean; seen: boolean};

export default function ChildInfo({child, siblings, language}: {child: FamilyChild; siblings: FamilyChild[]; language: 'ar' | 'en'}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [notes, setNotes] = useState<Note[]>([]);
  // The files on the notes (a medical report): they come from the family route and a failure there leaves the notes working.
  const [files, setFiles] = useState<PortalFile[]>([]);
  const [tick, setTick] = useState(0);
  const [loadedTick, setLoadedTick] = useState(-1);
  const loading = loadedTick !== tick;
  const reload = () => setTick((n) => n + 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const others = siblings.filter((entry) => entry.key !== child.key);

  // The contact form: a new contact, or the one being changed (editingContact = its id).
  const [editingContact, setEditingContact] = useState('');
  const [name, setName] = useState('');
  const [relation, setRelation] = useState<ContactRelation>('mother');
  const [relationText, setRelationText] = useState('');
  const [phone, setPhone] = useState('');
  const [alsoContact, setAlsoContact] = useState<string[]>([]);
  // The note form.
  const [editingNote, setEditingNote] = useState('');
  const [category, setCategory] = useState<NoteCategory>('health');
  const [text, setText] = useState('');
  const [share, setShare] = useState(false);
  const [alsoNote, setAlsoNote] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    Promise.all([requestApi('/api/parent/child-info'), requestApi('/api/parent/family').catch(() => ({files: []}))]).then(([answer, family]) => {
      if (!live) return;
      setContacts(answer.contacts);
      setNotes(answer.notes);
      setFiles(family.files ?? []);
      setLoadError('');
    }).catch((e: unknown) => {
      if (live) setLoadError(e instanceof Error ? e.message : t('تعذر تحميل البيانات', 'Could not load the information'));
    }).finally(() => {
      if (live) setLoadedTick(tick);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, language]);

  const post = (body: Record<string, unknown>) => requestApi('/api/parent/child-info', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
  const targets = (extra: string[]) => [{schoolId: child.schoolId, studentId: child.id}, ...others.filter((entry) => extra.includes(entry.key)).map((entry) => ({schoolId: entry.schoolId, studentId: entry.id}))];
  async function run(work: () => Promise<string>, fallback: string) {
    setBusy(true); setError(''); setMessage('');
    try { setMessage(await work()); } catch (e) { setError(e instanceof Error ? e.message : fallback); } finally { setBusy(false); reload(); }
  }
  const resetContact = () => { setEditingContact(''); setName(''); setRelation('mother'); setRelationText(''); setPhone(''); setAlsoContact([]); };
  const resetNote = () => { setEditingNote(''); setCategory('health'); setText(''); setShare(false); setAlsoNote([]); };

  async function saveContact(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const body = {name, relation, relationText, phone};
      if (editingContact) await post({op: 'contact_update', id: editingContact, ...body});
      else {
        const made = await post({op: 'contact_add', children: targets(alsoContact), ...body});
        if (made.skipped) setError(t(`أُضيفت لـ ${made.added} وتخطينا ${made.skipped} (مضافة من قبل أو اكتمل العدد).`, `Added for ${made.added}; ${made.skipped} skipped (already there, or full).`));
      }
      resetContact();
      return editingContact ? t('تم تعديل جهة الاتصال.', 'The contact was changed.') : t('تمت إضافة جهة الاتصال. تظهر لوكيل شؤون الطلاب عند الحاجة.', 'The contact was added. Student Affairs sees it when needed.');
    }, t('تعذر حفظ جهة الاتصال', 'Could not save the contact'));
  }
  async function saveNote(e: FormEvent) {
    e.preventDefault();
    await run(async () => {
      const body = {category, text, share};
      if (editingNote) await post({op: 'note_update', id: editingNote, ...body});
      else {
        const made = await post({op: 'note_add', children: targets(alsoNote), ...body});
        if (made.skipped) setError(t(`أُضيفت لـ ${made.added} وتخطينا ${made.skipped} (اكتمل العدد).`, `Added for ${made.added}; ${made.skipped} skipped (full).`));
      }
      resetNote();
      return editingNote ? t('تم تعديل الملاحظة.', 'The note was changed.') : t('وصلت الملاحظة إلى وكيل شؤون الطلاب.', 'The note reached Student Affairs.');
    }, t('تعذر حفظ الملاحظة', 'Could not save the note'));
  }
  const pickCategory = (value: NoteCategory) => { setCategory(value); if (!editingNote) setShare(FOOD_CATEGORIES.includes(value)); };

  const mineContacts = contacts.filter((c) => c.schoolId === child.schoolId && c.studentId === child.id);
  const mineNotes = notes.filter((n) => n.schoolId === child.schoolId && n.studentId === child.id);
  const relationLabel = (c: Contact) => c.relation === 'other' ? c.relationText : RELATION_LABELS[c.relation]?.[language] ?? c.relation;
  const phoneBad = Boolean(phone) && !contactPhone(phone);
  const toggle = (list: string[], set: (next: string[]) => void, key: string) => set(list.includes(key) ? list.filter((k) => k !== key) : [...list, key]);
  const alsoBox = (list: string[], set: (next: string[]) => void) => !editingContact && !editingNote && others.length > 0 && <fieldset className="kx-field" style={{gridColumn: '1 / -1'}}>
    <legend>{t('أضفها أيضًا لأبنائي الآخرين', 'Also add it for my other children')}</legend>
    {others.map((entry) => <label key={entry.key} style={{display: 'inline-flex', gap: 6, marginInlineEnd: 14}}><input type="checkbox" checked={list.includes(entry.key)} onChange={() => toggle(list, set, entry.key)}/>{entry.name}</label>)}
  </fieldset>;

  return <div className="kx-grid">
    {(error || loadError) && <Notice tone="red" icon={<X size={18}/>} role="alert">{error || loadError}</Notice>}
    {message && <Notice tone="green" icon={<Check size={18}/>} role="status">{message}</Notice>}

    <Card tone="blue" icon={<ContactRound size={18}/>} title={t(`جهات الاتصال للطوارئ — ${child.name}`, `Emergency contacts — ${child.name}`)}
      description={t(`الأم والأب وأفراد العائلة الذين يمكن للمدرسة الاتصال بهم عند الحاجة (حتى ${FAMILY_LIMITS.contactsPerChild}).`, `The mother, the father and family members the school may call when needed (up to ${FAMILY_LIMITS.contactsPerChild}).`)}>
      {mineContacts.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('الاسم', 'Name')}</th><th>{t('الصلة', 'Relation')}</th><th>{t('الجوال', 'Phone')}</th><th/></tr></thead><tbody>{mineContacts.map((c) => <tr key={c.id}>
          <td>{c.name}</td><td>{relationLabel(c)}</td><td dir="ltr"><Phone size={13}/> {c.phone}</td>
          <td>
            <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { setEditingContact(c.id); setName(c.name); setRelation(c.relation); setRelationText(c.relationText); setPhone(c.phone); setError(''); setMessage(''); }}><Pencil size={13}/> {t('تعديل', 'Change')}</button>
            <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} onClick={() => void run(async () => { await post({op: 'contact_remove', id: c.id}); return t('حُذفت جهة الاتصال.', 'The contact was removed.'); }, t('تعذر الحذف', 'Could not remove'))}><Trash2 size={13}/> {t('حذف', 'Remove')}</button>
          </td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<ContactRound size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم تضف جهات اتصال للطوارئ بعد', 'You have not added emergency contacts yet')}</Empty>}
      <form className="kx-grid" onSubmit={saveContact}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('الاسم', 'Name')}<input className="kx-input" required maxLength={FAMILY_LIMITS.name.max} value={name} onChange={(e) => setName(e.target.value)}/></label>
          <label className="kx-field">{t('الصلة', 'Relation')}<select className="kx-input" value={relation} onChange={(e) => setRelation(e.target.value as ContactRelation)}>{CONTACT_RELATIONS.map((r) => <option key={r} value={r}>{RELATION_LABELS[r][language]}</option>)}</select></label>
          {relation === 'other' && <label className="kx-field">{t('اكتب الصلة', 'Write the relation')}<input className="kx-input" required maxLength={FAMILY_LIMITS.relationText.max} value={relationText} onChange={(e) => setRelationText(e.target.value)}/></label>}
          <label className="kx-field">{t('رقم الجوال', 'Phone number')}<input className="kx-input" required dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="05xxxxxxxx"/>
            {phoneBad && <span className="parent-small-time" role="alert">{t('اكتب رقمًا صحيحًا (من 8 إلى 15 رقمًا).', 'Write a valid number (8 to 15 digits).')}</span>}</label>
          {alsoBox(alsoContact, setAlsoContact)}
        </div>
        <div className="kx-btn-row">
          <button className="kx-btn is-solid" data-tone="blue" disabled={busy || loading || phoneBad || !name || !phone}><Plus size={18}/>{editingContact ? t('حفظ التعديل', 'Save the change') : t('إضافة جهة اتصال', 'Add a contact')}</button>
          {editingContact && <button type="button" className="kx-btn" disabled={busy} onClick={resetContact}>{t('إلغاء التعديل', 'Stop editing')}</button>}
        </div>
      </form>
    </Card>

    <Card tone="amber" icon={<HeartPulse size={18}/>} title={t(`ملاحظات عن ${child.name}`, `Notes about ${child.name}`)}
      description={t('اكتب ما تريد أن تعرفه المدرسة: حالة صحية أو نفسية أو حساسية أو ظرفًا أسريًا. يراها وكيل شؤون الطلاب. موظف المقصف لا يرى إلا ما تضع عليه علامة «مشاركة مع المقصف».', 'Write what you want the school to know: a health or mental condition, an allergy, a family circumstance. Student Affairs sees it. The cafeteria staff see only what you tick «share with the cafeteria».')}>
      {mineNotes.length
        ? <div className="kx-table-wrap"><table className="kx-table"><thead><tr><th>{t('النوع', 'Kind')}</th><th>{t('الملاحظة', 'Note')}</th><th/></tr></thead><tbody>{mineNotes.map((n) => <tr key={n.id}>
          <td><Badge tone="amber">{CATEGORY_LABELS[n.category]?.[language] ?? n.category}</Badge>{n.share && <span className="parent-small-time"><UtensilsCrossed size={13}/> {t('يراها المقصف', 'Seen by the cafeteria')}</span>}{n.seen && <span className="parent-small-time">{t('اطلعت عليها المدرسة', 'The school has read it')}</span>}</td>
          <td><div style={{whiteSpace: 'pre-wrap'}}>{n.text}</div><FamilyFiles kind="note" id={n.id} files={files} language={language} label={t('المرفقات — تقرير طبي وغيره (لا يراها المقصف)', 'Attachments — a medical report and so on (not shown to the cafeteria)')} onChanged={reload}/></td>
          <td>
            <button type="button" className="kx-btn is-small" disabled={busy} onClick={() => { setEditingNote(n.id); setCategory(n.category); setText(n.text); setShare(n.share); setError(''); setMessage(''); }}><Pencil size={13}/> {t('تعديل', 'Change')}</button>
            <button type="button" className="kx-btn is-small" data-tone="red" disabled={busy} onClick={() => void run(async () => { await post({op: 'note_remove', id: n.id}); return t('حُذفت الملاحظة.', 'The note was removed.'); }, t('تعذر الحذف', 'Could not remove'))}><Trash2 size={13}/> {t('حذف', 'Remove')}</button>
          </td>
        </tr>)}</tbody></table></div>
        : <Empty icon={<HeartPulse size={24}/>}>{loading ? t('جارٍ التحميل…', 'Loading…') : t('لم تكتب ملاحظات بعد', 'You have not written any notes yet')}</Empty>}
      <form className="kx-grid" onSubmit={saveNote}>
        <div className="kx-form-grid">
          <label className="kx-field">{t('نوع الملاحظة', 'Kind of note')}<select className="kx-input" value={category} onChange={(e) => pickCategory(e.target.value as NoteCategory)}>{NOTE_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c][language]}</option>)}</select></label>
          <label className="kx-field" style={{gridColumn: '1 / -1'}}>{t('الملاحظة', 'The note')}
            <textarea className="kx-input" rows={4} required minLength={FAMILY_LIMITS.note.min} maxLength={FAMILY_LIMITS.note.max} value={text} onChange={(e) => setText(e.target.value)}
              placeholder={t('مثال: لديه حساسية من الفول السوداني، ويحمل حقنة إسعاف في حقيبته', 'For example: allergic to peanuts, carries an emergency injection in his bag')}/>
          </label>
          <label className="kx-field" style={{gridColumn: '1 / -1', flexDirection: 'row', alignItems: 'center', gap: 8}}>
            <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)}/>
            <span><UtensilsCrossed size={14}/> {t('مشاركة هذه الملاحظة مع المقصف (يراها موظف المقصف عند بيع الطالب)', 'Share this note with the cafeteria (its staff see it when serving the child)')}</span>
          </label>
          {alsoBox(alsoNote, setAlsoNote)}
        </div>
        <div className="kx-btn-row">
          <button className="kx-btn is-solid" data-tone="amber" disabled={busy || loading || text.trim().length < FAMILY_LIMITS.note.min}><Plus size={18}/>{editingNote ? t('حفظ التعديل', 'Save the change') : t('إرسال الملاحظة للمدرسة', 'Send the note to the school')}</button>
          {editingNote && <button type="button" className="kx-btn" disabled={busy} onClick={resetNote}>{t('إلغاء التعديل', 'Stop editing')}</button>}
        </div>
      </form>
    </Card>
  </div>;
}
