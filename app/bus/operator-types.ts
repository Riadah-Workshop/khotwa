// What the operator's tabs share: the home data, the language, and the one function that makes a call, shows what went wrong, and reloads.
import type {BusAnswer} from './bus-api';
import type {Home} from './bus-types';
import type {Language} from '../../lib/bus-client';
import type {PrintItem} from './print-sheet';

export type Act = <T = Record<string, never>>(body: Record<string, unknown>, done?: string) => Promise<BusAnswer<T>>;
export type OperatorProps = {home: Home; language: Language; act: Act; busy: boolean; showPrint: (kind: 'cards' | 'stickers', items: PrintItem[]) => void};
