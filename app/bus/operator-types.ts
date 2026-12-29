// What the operator's tabs share: the home data, the language, and the one function that makes a call, shows what went wrong, and reloads.
import type {BusAnswer} from './bus-api';
import type {Home} from './bus-types';
import type {Language} from '../../lib/bus-client';
import type {PrintItem} from './print-sheet';
import type {PapersOut} from '../../lib/bus-documents';

export type Act = <T = Record<string, never>>(body: Record<string, unknown>, done?: string) => Promise<BusAnswer<T>>;
/** Opens the page of one bus or one driver (and brings a part of it into view: 'papers', 'crew', 'sticker', 'readers', 'password', 'buses'). */
export type OpenTarget = (kind: 'bus' | 'driver', id: string, section?: string) => void;
/** The bus or the driver whose own page is open in the office's screen (kind '' = none, the list is shown) and the part of it to bring into view. */
export type Editing = {kind: 'bus' | 'driver' | ''; id: string; section: string};
export type OperatorProps = {
  home: Home; language: Language; act: Act; busy: boolean; showPrint: (kind: 'cards' | 'stickers', items: PrintItem[]) => void;
  editing: Editing; setEditing: (value: Editing) => void; open: OpenTarget;
  /** Tells the page that something changed (a paper, say), so its counts are fetched again. */
  changed: () => void;
  /** The papers of every bus and driver (null until fetched): the lists flag the ones that need attention, the «Papers» tab shows them all. */
  papers: PapersOut | null;
};
