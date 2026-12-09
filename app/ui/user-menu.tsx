'use client';
import {ChevronDown} from 'lucide-react';
import {ActionMenu, type MenuAction} from './action-menu';
import './user-menu.css';

/**
 * The signed-in person, in the top bar: one button with the picture (first letter) and the name, and under it everything that is
 * about «me» in one list: settings, my e-mail and password, refresh, help, language, sign out. It replaces five separate icons and
 * the three-dot button of the phone. On a phone the button is only the letter; the full name and the e-mail are at the top of the list.
 */
export function UserMenu({name, role, email, label, actions}: {name: string; role: string; email?: string; label: string; actions: MenuAction[]}) {
  const letter = Array.from(name.trim())[0] || '؟';
  return <ActionMenu label={label} className="um-trigger" actions={actions}
    trigger={<>
      <span className="um-avatar" aria-hidden="true">{letter}</span>
      <span className="um-text"><span className="um-name">{name}</span><span className="um-role">{role}</span></span>
      <ChevronDown className="um-caret" size={16} aria-hidden="true"/>
    </>}
    header={<>
      <span className="um-avatar um-avatar-big" aria-hidden="true">{letter}</span>
      <span className="um-who"><b>{name}</b><small>{role}</small>{email && <small className="um-email" dir="ltr">{email}</small>}</span>
    </>}/>;
}
