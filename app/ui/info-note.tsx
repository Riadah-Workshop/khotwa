'use client';
import type {ReactNode} from 'react';
import './info-note.css';

/**
 * A sentence of explanation that most people do not need every time: a small «شرح» / «Info» button shows it when pressed
 * (a native <details>, so the keyboard and screen readers work without any script).
 */
export function InfoNote({label, children, className}: {label: string; children: ReactNode; className?: string}) {
  return <details className={'info-note' + (className ? ' ' + className : '')}>
    <summary>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="2"/><path d="M12 11v5.5M12 7.6v.2" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/></svg>
      <span>{label}</span>
    </summary>
    <div className="info-note-body">{children}</div>
  </details>;
}
