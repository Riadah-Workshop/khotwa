'use client';
// The small pieces the tracking screens share (docs/SCHOOL-BUS.md, «Tracking, history and safe driving»): the badge of a score, the counts of what was found on a trip,
// the way the score is worked out (written from the same numbers the server uses), and the days a period is made of.
import {Badge} from '../ui/kx';
import type {Tone} from '../ui/kx';
import {BAND_TEXT, SAFETY} from '../../lib/bus-safety';
import type {Band} from '../../lib/bus-safety';
import type {Language} from '../../lib/bus-client';

export const BAND_TONE: Record<Band, Tone> = {excellent: 'green', good: 'teal', watch: 'amber', risk: 'red', unknown: 'slate'};

/** «88 • جيد»: the number and the word, never colour alone. */
export function ScoreBadge({score, band, language}: {score: number | null; band: Band; language: Language}) {
  const en = language === 'en';
  return <Badge tone={BAND_TONE[band]}>{score === null ? '—' : score} • {BAND_TEXT[band][en ? 'en' : 'ar']}</Badge>;
}

export type Found = {overspeed: number; severeOverspeed: number; sudden: number; unplannedStop: number; gap: number};

/** What was found, as a few short badges; nothing at all when the trip was clean. */
export function FoundBadges({found, language}: {found: Found; language: Language}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const none = !found.overspeed && !found.sudden && !found.unplannedStop && !found.gap;
  if (none) return <Badge tone="green">{t('لا ملاحظات', 'Nothing to note')}</Badge>;
  return <>
    {found.overspeed > 0 && <Badge tone={found.severeOverspeed ? 'red' : 'amber'}>{t(`سرعة ${found.overspeed}`, `Speeding ${found.overspeed}`)}</Badge>}
    {found.sudden > 0 && <Badge tone="amber">{t(`تغيّر حاد ${found.sudden}`, `Sudden change ${found.sudden}`)}</Badge>}
    {found.unplannedStop > 0 && <Badge tone="amber">{t(`توقف ${found.unplannedStop}`, `Stops ${found.unplannedStop}`)}</Badge>}
    {found.gap > 0 && <Badge tone="slate">{t(`انقطاع ${found.gap}`, `Gaps ${found.gap}`)}</Badge>}
  </>;
}

/** How the score is worked out and what it cannot see: the same figures as lib/bus-safety.ts, so the screen and the server never disagree. */
export function ScoreHelp({language, limitKmh}: {language: Language; limitKmh: number}) {
  const t = (ar: string, en: string) => (language === 'en' ? en : ar);
  const w = SAFETY.weight, c = SAFETY.cap;
  return <details className="trk-help">
    <summary>{t('كيف تُحسب درجة القيادة الآمنة؟', 'How is the safe-driving score worked out?')}</summary>
    <ul>
      <li>{t(`تبدأ كل رحلة من ١٠٠ ثم يُخصم منها. حدّ السرعة الحالي ${limitKmh} كم/س يضبطه مدير النقل.`, `Every trip starts at 100 and loses points. The speed limit is ${limitKmh} km/h, set by the transport manager.`)}</li>
      <li>{t(`سرعة فوق الحد (فترة متواصلة): بسيطة حتى ${SAFETY.overModerateKmh} كم/س فوقه ‎−${w.minor}‎، متوسطة حتى ${SAFETY.overSevereKmh} ‎−${w.moderate}‎، شديدة أكثر من ذلك ‎−${w.severe}‎ (الحد الأقصى ${c.overspeed}).`, `Over the limit (one continuous stretch): minor up to ${SAFETY.overModerateKmh} km/h over −${w.minor}, moderate up to ${SAFETY.overSevereKmh} −${w.moderate}, severe beyond −${w.severe} (at most ${c.overspeed}).`)}</li>
      <li>{t(`تغيّر حاد في السرعة بين نقطتين متتاليتين ‎−${w.sudden}‎ لكل مرة (الحد الأقصى ${c.sudden}).`, `A very sudden change of speed between two points −${w.sudden} each (at most ${c.sudden}).`)}</li>
      <li>{t(`توقف أطول من ${SAFETY.stopMinSec / 60} دقائق بعيدًا عن محطات المسار ‎−${w.unplannedStop}‎ (الحد الأقصى ${c.stops}). إن لم تكن للمحطات مواقع يُعرض التوقف للعلم دون خصم.`, `A stop longer than ${SAFETY.stopMinSec / 60} minutes away from the route's stops −${w.unplannedStop} (at most ${c.stops}). If the stops have no places, the stop is listed with no deduction.`)}</li>
      <li>{t(`انقطاع وصول الموقع أكثر من دقيقتين ‎−${w.gap}‎ (الحد الأقصى ${c.gaps}).`, `No position for more than two minutes −${w.gap} (at most ${c.gaps}).`)}</li>
      <li>{t(`التقدير: ممتاز ${SAFETY.excellentFrom} فأكثر، جيد ${SAFETY.goodFrom}–${SAFETY.excellentFrom - 1}، يحتاج متابعة ${SAFETY.watchFrom}–${SAFETY.goodFrom - 1}، خطر أقل من ${SAFETY.watchFrom}. الرحلة التي وصلت منها نقاط قليلة لا تُقيَّم.`, `Bands: excellent ${SAFETY.excellentFrom}+, good ${SAFETY.goodFrom}–${SAFETY.excellentFrom - 1}, needs follow-up ${SAFETY.watchFrom}–${SAFETY.goodFrom - 1}, at risk below ${SAFETY.watchFrom}. A trip with too few points is not scored.`)}</li>
      <li><strong>{t('حدود القياس:', 'What it cannot see:')}</strong> {t('موقع الهاتف يصل كل عشر ثوانٍ تقريبًا، فلا يُرصد فرملة لحظية. «التغيّر الحاد» علامة تستحق المراجعة وليست إثباتًا، وجودة الإشارة ومكان الهاتف في الحافلة يؤثران. استخدمها للمتابعة والتوجيه قبل أي قرار.', 'The phone\'s position arrives about every ten seconds, so a split-second brake is not seen. A «sudden change» is a flag worth a look, not proof, and the signal and where the phone sits matter. Use it to follow up and coach before any decision.')}</li>
    </ul>
  </details>;
}

/** «YYYY-MM-DD» of today in Riyadh, moved by some days. */
export function riyadhDay(offsetDays = 0, now = Date.now()): string {
  const day = new Date(now + offsetDays * 86_400_000);
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(day);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export const PERIODS = [
  {id: '1', days: 1, ar: 'اليوم', en: 'Today'},
  {id: '7', days: 7, ar: 'آخر ٧ أيام', en: 'Last 7 days'},
  {id: '30', days: 30, ar: 'آخر ٣٠ يومًا', en: 'Last 30 days'},
  {id: '92', days: 92, ar: 'آخر ٩٢ يومًا', en: 'Last 92 days'},
] as const;
export type PeriodId = (typeof PERIODS)[number]['id'];

/** The first and last day of a preset period, ending today. */
export const periodDays = (id: PeriodId): {from: string; to: string} => ({from: riyadhDay(1 - (PERIODS.find((period) => period.id === id)?.days ?? 7)), to: riyadhDay(0)});
