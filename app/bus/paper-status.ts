// How a paper's state is worded and coloured on the bus screens (the office's «المستندات» tab and the driver's «مستنداتي الرقمية»).
import type {DocStatus} from '../../lib/bus-fleet';

export const STATUS_TEXT: Record<DocStatus, {ar: string; en: string}> = {
  valid: {ar: 'ساري', en: 'Valid'}, soon: {ar: 'قارب على الانتهاء', en: 'Ends soon'}, expired: {ar: 'منتهٍ', en: 'Expired'}, missing: {ar: 'غير مرفوع', en: 'Not uploaded'},
};
export const STATUS_TONE: Record<DocStatus, 'green' | 'amber' | 'red' | 'slate'> = {valid: 'green', soon: 'amber', expired: 'red', missing: 'slate'};
