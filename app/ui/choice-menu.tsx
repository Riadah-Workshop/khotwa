'use client';
import {useCallback, useEffect, useId, useLayoutEffect, useRef, useState} from 'react';
import type {KeyboardEvent as ReactKeyboardEvent, ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {nextIndex, placeMenu} from './action-menu-logic';
import {badgeText, triggerLabel, triggerText, typeAheadIndex, waitingElsewhere} from './choice-menu-logic';
import './choice-menu.css';

export type Choice = {id: string; label: string; count?: number; icon?: ReactNode; disabled?: boolean};
/** A row that does something instead of choosing (for example «register a late arrival»); drawn after a divider. */
export type ChoiceExtra = {label: string; icon?: ReactNode; onSelect: () => void; disabled?: boolean};

/**
 * One button that says what is chosen now; press it and the other choices open as a short list. It replaces a row of buttons
 * (tabs, filters, modes) so a screen shows one control instead of many, and the rest stays hidden until it is wanted.
 *
 * - Arrow keys move through the rows, Home/End jump, a typed letter jumps to a row, Enter or Space picks, Escape closes
 *   and returns to the button, Tab closes.
 * - The chosen row is marked (aria-checked); a count on a row (things waiting) is also on the closed button when it is in another row.
 * - The list is drawn into <body> so a card with overflow:hidden cannot cut it off; it closes on scroll, resize or an outside press.
 */
/** Several rows can be on at once (grades, classes): the list stays open while rows are switched, and the button says what is on. */
export type MultiChoice = {selected: string[]; onToggle: (id: string) => void; summary: string; onClear?: () => void; clearLabel?: string};

export function ChoiceMenu({label, value, choices, onChange, extras, extrasLabel, waitingWord = 'Waiting', placeholder, className, tourId, disabled, multi, showWaiting = true}: {
  label: string; value: string; choices: Choice[]; onChange: (id: string) => void;
  extras?: ChoiceExtra[]; extrasLabel?: string; waitingWord?: string; placeholder?: string; className?: string; tourId?: string; disabled?: boolean; multi?: MultiChoice; showWaiting?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const typed = useRef({text: '', at: 0});
  const id = useId();
  const extraRows = extras || [];
  const current = multi ? multi.summary : triggerText(choices, value, placeholder);
  const waiting = multi || !showWaiting ? 0 : waitingElsewhere(choices, value);

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) trigger.current?.focus();
  }, []);
  const rows = useCallback(() => Array.from(panel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') || []), []);
  const usable = useCallback(() => rows().map((row) => !(row as HTMLButtonElement).disabled), [rows]);

  // Under the button, the list's start edge on the button's start edge (placeMenu lines up the END edge, so the direction is flipped).
  useLayoutEffect(() => {
    if (!open || !panel.current || !trigger.current) return;
    const el = panel.current;
    const put = () => {
      const box = trigger.current!.getBoundingClientRect();
      const direction = getComputedStyle(trigger.current!).direction;
      el.setAttribute('dir', direction);
      const lang = trigger.current!.closest('[lang]')?.getAttribute('lang');
      if (lang) el.setAttribute('lang', lang);
      el.style.minWidth = Math.ceil(box.width) + 'px';
      const at = placeMenu({top: box.top, bottom: box.bottom, left: box.left, right: box.right}, {width: el.offsetWidth, height: el.scrollHeight}, {width: window.innerWidth, height: window.innerHeight}, direction !== 'rtl');
      el.style.top = at.top + 'px'; el.style.left = at.left + 'px'; el.style.maxHeight = at.maxHeight + 'px'; el.style.visibility = 'visible';
    };
    put();
    const watch = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(put);
    watch?.observe(el);
    return () => watch?.disconnect();
  }, [open]);

  // The chosen row (else the first) takes the focus when the list opens.
  useEffect(() => {
    if (!open) return;
    const list = rows();
    const chosen = list.findIndex((row) => row.getAttribute('aria-checked') === 'true');
    const start = chosen >= 0 && usable()[chosen] ? chosen : nextIndex(-1, 'ArrowDown', usable());
    if (start >= 0) list[start]?.focus();
  }, [open, rows, usable]);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (panel.current?.contains(target) || trigger.current?.contains(target)) return;
      close(false);
    };
    const away = (event: Event) => { if (panel.current && event.target instanceof Node && panel.current.contains(event.target)) return; close(false); };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('scroll', away, true);
    window.addEventListener('resize', away);
    return () => { document.removeEventListener('pointerdown', outside, true); window.removeEventListener('scroll', away, true); window.removeEventListener('resize', away); };
  }, [open, close]);

  if (!choices.length && !extraRows.length) return null;

  const settle = () => window.requestAnimationFrame(() => {
    const el = trigger.current;
    if (el && el.isConnected && (!document.activeElement || document.activeElement === document.body)) el.focus();
  });
  const pick = (choice: Choice) => {
    if (choice.disabled) return;
    if (multi) { multi.onToggle(choice.id); return; }
    close(false); if (choice.id !== value) onChange(choice.id); settle();
  };
  const act = (extra: ChoiceExtra) => { if (extra.disabled) return; close(false); extra.onSelect(); settle(); };
  const onTriggerKey = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); setOpen(true); }
  };
  const onPanelKey = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); return; }
    if (event.key === 'Tab') { close(false); return; }
    const list = rows();
    const at = list.findIndex((row) => row === document.activeElement);
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault();
      list[nextIndex(at, event.key, usable())]?.focus();
      return;
    }
    if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey && event.key !== ' ') {
      const now = Date.now();
      const text = now - typed.current.at < 700 ? typed.current.text + event.key : event.key;
      typed.current = {text, at: now};
      const hit = typeAheadIndex(list.map((row) => row.textContent || ''), usable(), text, at);
      if (hit >= 0) { event.preventDefault(); list[hit]?.focus(); }
    }
  };

  const total = waiting > 0 ? badgeText(waiting) : '';
  return <>
    <button ref={trigger} type="button" className={'cm-trigger' + (className ? ' ' + className : '')} data-tour={tourId} disabled={disabled}
      aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={triggerLabel(label, current, waiting, waitingWord)}
      onClick={() => (open ? close(false) : setOpen(true))} onKeyDown={onTriggerKey}>
      <span className="cm-current">{current}</span>
      {total && <b className="cm-badge" aria-hidden="true">{total}</b>}
      <svg className="cm-chevron" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </button>
    {open && createPortal(<div ref={panel} id={id} className="am-menu cm-menu" role="menu" aria-label={label} style={{visibility: 'hidden'}} onKeyDown={onPanelKey}>
      {choices.map((choice) => {
        const checked = multi ? multi.selected.includes(choice.id) : choice.id === value;
        const badge = badgeText(choice.count);
        return <div key={choice.id} className="am-row">
          <button type="button" role={multi ? 'menuitemcheckbox' : 'menuitemradio'} aria-checked={checked} tabIndex={-1} className="am-item cm-item" disabled={choice.disabled} onClick={() => pick(choice)}>
            {choice.icon}<span>{choice.label}</span>{badge && <b className="cm-badge" aria-label={String(choice.count)}>{badge}</b>}
            <svg className="cm-check" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/></svg>
          </button>
        </div>;
      })}
      {multi?.onClear && multi.selected.length > 0 && <><div className="am-sep" role="separator"/><div className="am-row"><button type="button" role="menuitem" tabIndex={-1} className="am-item cm-extra" onClick={() => multi.onClear?.()}><span>{multi.clearLabel}</span></button></div></>}
      {extraRows.length > 0 && <div className="am-sep" role="separator"/>}
      {extraRows.length > 0 && extrasLabel && <div className="cm-caption" aria-hidden="true">{extrasLabel}</div>}
      {extraRows.map((extra, index) => <div key={'x' + index} className="am-row">
        <button type="button" role="menuitem" tabIndex={-1} className="am-item cm-extra" disabled={extra.disabled} onClick={() => act(extra)}>{extra.icon}<span>{extra.label}</span></button>
      </div>)}
    </div>, document.body)}
  </>;
}
