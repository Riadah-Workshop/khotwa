'use client';
import {useEffect, useRef, useState, type FormEvent} from 'react';
import {LIMITS, TAKE_STUDENT_REASON, VISIT_REASONS, VISIT_REASONS_EN, isPortalToken} from '../../lib/visits';

// What the public route answers; every field is checked before use because the answer is never trusted blindly.
type Answer = {code?: unknown; school?: unknown; reasons?: unknown; ref?: unknown};

type Language = 'ar' | 'en';
type Phase = 'loading' | 'ready' | 'invalid' | 'sent';
type Info = {school: string; reasons: string[]};

const LANGUAGE_KEY = 'khotwa:visit-language:v1';
const MESSAGES: Record<string, [string, string]> = {
  not_found: ['هذا الرابط غير صالح أو متوقف. اطلب الرمز الحالي من مسؤول البوابة.', 'This link is not valid or has been switched off. Please ask the school for the current QR code.'],
  slow_down: ['أرسلت طلبات كثيرة. انتظر دقائق ثم حاول مرة أخرى.', 'Too many attempts. Please wait a few minutes and try again.'],
  busy: ['المدرسة تستقبل طلبات كثيرة الآن. يرجى مراجعة مسؤول البوابة مباشرة.', 'The school is receiving many requests right now. Please speak to the staff at the gate.'],
  name: ['اكتب اسمك (حرفان على الأقل).', 'Please write your name (at least two letters).'],
  phone: ['اكتب رقم جوال صحيح.', 'Please write a valid mobile number.'],
  reason: ['اختر سبب الزيارة.', 'Please choose the reason for your visit.'],
  child: ['اكتب اسم الطالب.', 'Please write the student’s name.'],
  format: ['بيانات غير صحيحة. راجع الحقول ثم أعد المحاولة.', 'Something in the form is not right. Please check it and try again.'],
  forbidden: ['تعذر إرسال الطلب من هذه الصفحة. افتح الرمز من جديد.', 'The request could not be sent from this page. Please scan the code again.'],
  error: ['تعذر تسجيل الطلب. حاول مرة أخرى أو راجع مسؤول البوابة.', 'The request could not be registered. Please try again or speak to the staff at the gate.'],
  network: ['لا يوجد اتصال بالإنترنت. تحقق من الاتصال ثم حاول مرة أخرى.', 'No internet connection. Please check it and try again.'],
};
const FIELD_OF: Record<string, string> = {name: 'vp-name', phone: 'vp-phone', reason: 'vp-reason', child: 'vp-child'};

export default function VisitForm() {
  const [language, setLanguage] = useState<Language>('ar');
  const [phase, setPhase] = useState<Phase>('loading');
  const [info, setInfo] = useState<Info | null>(null);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const [ref, setRef] = useState('');
  const [form, setForm] = useState({name: '', phone: '', reason: '', target: '', hasChild: false, childName: '', childClass: '', details: '', website: ''});
  const token = useRef('');
  const en = language === 'en';
  const L = (ar: string, english: string) => (en ? english : ar);
  const say = (code: string) => (MESSAGES[code] ?? MESSAGES.error)[en ? 1 : 0];

  // Arabic unless the visitor chose English last time; the choice is kept on their phone.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        const saved = localStorage.getItem(LANGUAGE_KEY);
        if (saved === 'en') setLanguage('en');
      } catch { /* a private window may refuse storage: the form still works */ }
    }, 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      const k = new URLSearchParams(window.location.search).get('k');
      if (!isPortalToken(k)) { setFailure('not_found'); setPhase('invalid'); return; }
      token.current = k;
      try {
        const response = await fetch(`/api/visit?k=${encodeURIComponent(k)}`, {cache: 'no-store', signal: controller.signal});
        const data = (await response.json().catch(() => ({}))) as Answer;
        if (!response.ok) { setFailure(typeof data.code === 'string' ? data.code : 'error'); setPhase('invalid'); return; }
        setInfo({school: String(data.school ?? ''), reasons: Array.isArray(data.reasons) ? data.reasons.filter((r: unknown): r is string => typeof r === 'string') : [...VISIT_REASONS]});
        setPhase('ready');
      } catch {
        if (!controller.signal.aborted) { setFailure('network'); setPhase('invalid'); }
      }
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, []);

  const pick = (next: Language) => {
    setLanguage(next);
    try { localStorage.setItem(LANGUAGE_KEY, next); } catch { /* not important */ }
  };
  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({...current, [key]: value}));
  const takesStudent = form.reason === TAKE_STUDENT_REASON;
  const showChild = form.hasChild || takesStudent;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setFailure('');
    setBusy(true);
    try {
      const response = await fetch('/api/visit', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({k: token.current, ...form, hasChild: showChild})});
      const data = (await response.json().catch(() => ({}))) as Answer;
      if (!response.ok) {
        const code = typeof data.code === 'string' ? data.code : 'error';
        if (code === 'not_found') { setPhase('invalid'); }
        setFailure(code);
        const target = FIELD_OF[code] && document.getElementById(FIELD_OF[code]);
        if (target) target.focus();
        return;
      }
      setRef(String(data.ref ?? ''));
      setPhase('sent');
      window.scrollTo?.({top: 0});
    } catch {
      setFailure('network');
    } finally {
      setBusy(false);
    }
  }

  const reasons = info?.reasons ?? [...VISIT_REASONS];
  const header = (
    <header className="vp-head">
      <div>
        <p className="vp-eyebrow">{L('بوابة الزوار', 'Visitor portal')}</p>
        <h1>{info?.school || L('تسجيل زيارة', 'Visitor registration')}</h1>
      </div>
      <div className="vp-lang" role="group" aria-label={L('اللغة', 'Language')}>
        <button type="button" className={!en ? 'on' : ''} aria-pressed={!en} onClick={() => pick('ar')}>العربية</button>
        <button type="button" className={en ? 'on' : ''} aria-pressed={en} onClick={() => pick('en')}>English</button>
      </div>
    </header>
  );

  return (
    <main className="vp" dir={en ? 'ltr' : 'rtl'} lang={language}>
      <div className="vp-card">
        {header}

        {phase === 'loading' && <p className="vp-status" role="status">{L('جارٍ التحميل…', 'Loading…')}</p>}

        {phase === 'invalid' && (
          <div className="vp-note vp-bad" role="alert">
            <strong>{L('تعذر فتح النموذج', 'The form could not be opened')}</strong>
            <p>{say(failure || 'not_found')}</p>
          </div>
        )}

        {phase === 'sent' && (
          <div className="vp-done" role="status">
            <div className="vp-check" aria-hidden="true">✓</div>
            <h2>{L('تم تسجيل طلبك', 'Your request is registered')}</h2>
            <p>{L('سيراجع مسؤول البوابة طلبك. توجه إلى بوابة المدرسة وأبرز هويتك.', 'The school will review your request. Please go to the school gate and show your ID.')}</p>
            {ref && <p className="vp-ref">{L('رقم الطلب', 'Reference')}: <b dir="ltr">{ref}</b></p>}
            <p className="vp-small">{L('التسجيل لا يعني السماح بالدخول أو بخروج أي طالب. القرار للمدرسة عند البوابة بعد التحقق من الهوية.', 'Registering is not permission to enter or to take a student out. The school decides at the gate after checking your ID.')}</p>
          </div>
        )}

        {phase === 'ready' && (
          <form onSubmit={submit} noValidate>
            <p className="vp-lead">{L('سجّل بياناتك قبل الدخول، وسيصل طلبك إلى شؤون الطلاب.', 'Register your details before you come in. Your request goes straight to Student Affairs.')}</p>

            <label htmlFor="vp-name">{L('الاسم', 'Your name')} <span aria-hidden="true">*</span></label>
            <input id="vp-name" autoComplete="name" required maxLength={LIMITS.name.max} value={form.name} onChange={(e) => set('name', e.target.value)} />

            <label htmlFor="vp-phone">{L('رقم الجوال', 'Mobile number')} <span aria-hidden="true">*</span></label>
            <input id="vp-phone" type="tel" inputMode="tel" autoComplete="tel" dir="ltr" required maxLength={20} placeholder="05xxxxxxxx" value={form.phone} onChange={(e) => set('phone', e.target.value)} />

            <label htmlFor="vp-reason">{L('سبب الزيارة', 'Reason for your visit')} <span aria-hidden="true">*</span></label>
            <select id="vp-reason" required value={form.reason} onChange={(e) => set('reason', e.target.value)}>
              <option value="">{L('اختر…', 'Choose…')}</option>
              {reasons.map((reason) => <option key={reason} value={reason}>{en ? VISIT_REASONS_EN[reason] ?? reason : reason}</option>)}
            </select>

            <label htmlFor="vp-target">{L('من تريد مقابلته (اختياري)', 'Who would you like to meet (optional)')}</label>
            <input id="vp-target" maxLength={LIMITS.target} value={form.target} onChange={(e) => set('target', e.target.value)} />

            <label className="vp-check-row">
              <input type="checkbox" checked={showChild} disabled={takesStudent} onChange={(e) => set('hasChild', e.target.checked)} />
              <span>{L('زيارتي تخص أحد الطلاب', 'My visit is about a student')}</span>
            </label>

            {showChild && (
              <div className="vp-two">
                <div>
                  <label htmlFor="vp-child">{L('اسم الطالب', 'Student’s name')}{takesStudent && <span aria-hidden="true"> *</span>}</label>
                  <input id="vp-child" maxLength={LIMITS.childName} value={form.childName} onChange={(e) => set('childName', e.target.value)} />
                </div>
                <div>
                  <label htmlFor="vp-class">{L('الصف', 'Class')}</label>
                  <input id="vp-class" maxLength={LIMITS.childClass} value={form.childClass} onChange={(e) => set('childClass', e.target.value)} />
                </div>
              </div>
            )}

            <label htmlFor="vp-details">{L('تفاصيل إضافية (اختياري)', 'More details (optional)')}</label>
            <textarea id="vp-details" rows={3} maxLength={LIMITS.details} value={form.details} onChange={(e) => set('details', e.target.value)} />
            <p className="vp-count" aria-hidden="true">{form.details.length}/{LIMITS.details}</p>

            {/* People never see this field. A program that fills in every field does, and its request is dropped. */}
            <div className="vp-trap" aria-hidden="true">
              <label htmlFor="vp-website">Website</label>
              <input id="vp-website" tabIndex={-1} autoComplete="off" value={form.website} onChange={(e) => set('website', e.target.value)} />
            </div>

            {failure && <div className="vp-note vp-bad" role="alert">{say(failure)}</div>}

            <button type="submit" className="vp-send" disabled={busy}>{busy ? L('جارٍ الإرسال…', 'Sending…') : L('إرسال الطلب', 'Send request')}</button>
            <p className="vp-small">{L('يستخدم هذا النموذج لتنظيم الزيارات فقط. التسجيل لا يعني السماح بالدخول أو بخروج أي طالب؛ أبرز هويتك عند البوابة.', 'This form only helps the school organise visits. Registering is not permission to enter or to take a student out; show your ID at the gate.')}</p>
          </form>
        )}
      </div>
    </main>
  );
}
