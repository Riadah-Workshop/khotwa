'use client';
// The three lists and the plate of a bus (lib/bus-fleet.ts): make (Toyota, Hyundai …), type (Hiace, Coaster, large bus) and the seats that type is sold with, picked from lists,
// never typed. A bus made before the lists existed has no make and no type: it keeps its own seat number until the manager picks a make and a type for it.
import {BUS_MAKES, BUS_TYPES, MAKE_LABELS, SEAT_OPTIONS, TYPE_LABELS, isType} from '../../lib/bus-fleet';
import type {Language} from '../../lib/bus-client';

export type Fleet = {make: string; type: string; seats: string; plate: string};

/** What is needed to save: both lists chosen with a seat number from the type's list and a plate, or (an old bus) neither with its old number. */
export const fleetReady = (fleet: Fleet): boolean => {
  if (!fleet.make && !fleet.type) return /^\d{1,3}$/.test(fleet.seats) && Number(fleet.seats) > 0;
  return Boolean(fleet.make) && isType(fleet.type) && SEAT_OPTIONS[fleet.type].includes(Number(fleet.seats)) && fleet.plate.trim().length >= 3;
};

/** The fields the bus API takes (make, type, capacity, plate). */
export const fleetBody = (fleet: Fleet): Record<string, unknown> => ({make: fleet.make, type: fleet.type, capacity: Number(fleet.seats), plate: fleet.plate});

export default function FleetFields({fleet, onChange, language}: {fleet: Fleet; onChange: (next: Fleet) => void; language: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const seats = isType(fleet.type) ? SEAT_OPTIONS[fleet.type] : [];
  const pickType = (type: string) => {
    const list = isType(type) ? SEAT_OPTIONS[type] : [];
    onChange({...fleet, type, seats: list.includes(Number(fleet.seats)) ? fleet.seats : String(list[0] ?? fleet.seats)});
  };
  return <>
    <label className="kx-field">{t('الماركة', 'Make')}<select className="kx-select" value={fleet.make} onChange={(event) => onChange({...fleet, make: event.target.value})}>
      <option value="">{t('اختر الماركة', 'Choose the make')}</option>
      {BUS_MAKES.map((make) => <option key={make} value={make}>{MAKE_LABELS[make][language]}</option>)}
    </select></label>
    <label className="kx-field">{t('النوع', 'Type')}<select className="kx-select" value={fleet.type} onChange={(event) => pickType(event.target.value)}>
      <option value="">{t('اختر النوع', 'Choose the type')}</option>
      {BUS_TYPES.map((type) => <option key={type} value={type}>{TYPE_LABELS[type][language]}</option>)}
    </select></label>
    {isType(fleet.type)
      ? <label className="kx-field">{t('عدد المقاعد', 'Seats')}<select className="kx-select" value={fleet.seats} onChange={(event) => onChange({...fleet, seats: event.target.value})}>{seats.map((count) => <option key={count} value={count}>{count}</option>)}</select></label>
      : <label className="kx-field">{t('عدد المقاعد', 'Seats')}<input className="kx-input" inputMode="numeric" value={fleet.seats} onChange={(event) => onChange({...fleet, seats: event.target.value.replace(/\D/g, '').slice(0, 3)})}/></label>}
    <label className="kx-field">{t('رقم اللوحة', 'Plate')}<input className="kx-input" value={fleet.plate} maxLength={20} onChange={(event) => onChange({...fleet, plate: event.target.value})}/></label>
  </>;
}
