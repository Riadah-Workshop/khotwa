'use client';
import {createContext, useContext, type ReactNode} from 'react';
import {EMPTY_SCHOOL_PROFILE, type SchoolProfile} from '../lib/school-profile';

/**
 * The school's city and stage, supplied once by the workspace so each header (screen, printed report, permit, letter)
 * can show them under the school name without every caller passing them down. Portals keep this value.
 */
const SchoolProfileContext = createContext<SchoolProfile>(EMPTY_SCHOOL_PROFILE);
export function SchoolProfileProvider({value, children}: {value: SchoolProfile; children: ReactNode}) {
  return <SchoolProfileContext.Provider value={value}>{children}</SchoolProfileContext.Provider>;
}
export const useSchoolProfile = () => useContext(SchoolProfileContext);
