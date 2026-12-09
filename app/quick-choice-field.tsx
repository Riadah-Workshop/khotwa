'use client';
import {useLocale} from './locale';

import {fieldTone} from '../lib/field-colors';
/**
 * A choice among a few or many options, as a drop-down list (a native select, so it keeps required validation, keyboard and
 * screen-reader behaviour and the form's change events). Nothing is chosen until the person chooses it: the first row is an
 * empty «اختر». A stored value that is not among the choices is kept as a row of its own so it is never silently lost.
 * It replaced a row of buttons, so a form shows one control per question instead of every answer.
 */
export default function QuickChoiceField({label,value,choices,onChange,required=false,disabled=false,compact=false,translateChoices=false}:{label:string;value:string;choices:string[];onChange:(value:string)=>void;required?:boolean;disabled?:boolean;compact?:boolean;translateChoices?:boolean}){const {ui}=useLocale();
 const shown=value&&!choices.includes(value)?[value,...choices]:choices;
 return <label className={'field quick-choice-field is-select '+(compact?'compact-choice':'')} data-field-tone={fieldTone(label)}><span>{ui(String(label))}{required?' *':''}</span><select value={value} required={required} disabled={disabled} onChange={event=>{if(!disabled)onChange(event.target.value)}}><option value="">{ui('اختر')}</option>{shown.map(choice=><option key={choice} value={choice}>{translateChoices?ui(choice):choice}</option>)}</select></label>;
}
