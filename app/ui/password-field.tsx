'use client';
import {useId, useState} from 'react';
import {Eye, EyeOff} from 'lucide-react';
import {PASSWORD_MIN, PASSWORD_PROBLEM_TEXT, PASSWORD_STRENGTH_TEXT, checkPassword, type PasswordContext} from '../../lib/password-policy';
import './password-field.css';

/**
 * A password box that follows NIST SP 800-63B: the person can see what they typed (show/hide), a paste is allowed (so password
 * managers work), a caps-lock warning appears, and a new password gets a length bar and the exact reasons it is refused. There is no
 * «needs a capital and a symbol» rule; the server (lib/password-policy.ts) is what decides, the bar only explains. The only limit on
 * what is typed is the alphabet: English letters, digits and symbols (no Arabic or other scripts), so the box is left-to-right English.
 */
export function PasswordField({label, value, onChange, autoComplete, disabled, strength, context, name, hint}: {
  label: string; value: string; onChange: (value: string) => void; autoComplete: 'current-password' | 'new-password';
  disabled?: boolean; strength?: boolean; context?: PasswordContext; name?: string; hint?: string;
}) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const [caps, setCaps] = useState(false);
  const check = strength && value ? checkPassword(value, context) : null;
  const length = Array.from(value).length;
  const score = check ? check.score : length >= PASSWORD_MIN ? 1 : 0;
  const width = !strength || !length ? 0 : Math.max(8, Math.min(100, length * 5));
  return <div className="pwf">
    <label htmlFor={id}>{label}</label>
    <div className="pwf-box">
      <input id={id} name={name} type={shown ? 'text' : 'password'} value={value} disabled={disabled} dir="ltr" required
        autoComplete={autoComplete} autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={1024} lang="en" inputMode="text"
        aria-describedby={strength ? id + '-help' : undefined} aria-invalid={check ? !check.ok : undefined}
        onChange={(event) => onChange(event.target.value)}
        onKeyUp={(event) => setCaps(event.getModifierState?.('CapsLock') === true)} onBlur={() => setCaps(false)}/>
      <button type="button" className="pwf-toggle" onClick={() => setShown(!shown)} aria-pressed={shown} aria-label={shown ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'} title={shown ? 'إخفاء' : 'إظهار'} disabled={disabled}>
        {shown ? <EyeOff size={18}/> : <Eye size={18}/>}
      </button>
    </div>
    {caps && <p className="pwf-caps" role="status">⚠ زر الحروف الكبيرة (Caps Lock) يعمل</p>}
    {strength && <div id={id + '-help'} aria-live="polite">
      <div className="pwf-meter" aria-hidden="true"><i data-score={score} style={{width: width + '%'}}/></div>
      <p className="pwf-hint">{check
        ? check.ok ? <b className="pwf-good">{'كلمة المرور ' + PASSWORD_STRENGTH_TEXT[check.score].ar}</b> : <b className="pwf-bad">{PASSWORD_PROBLEM_TEXT[check.problems[0]].ar}</b>
        : hint || `${PASSWORD_MIN} حرفًا على الأقل، بحروف إنجليزية وأرقام ورموز فقط. العبارة من عدة كلمات أفضل من الرموز المعقدة.`}</p>
    </div>}
  </div>;
}
