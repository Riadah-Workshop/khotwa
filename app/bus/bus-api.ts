// The bus screens' calls to /api/bus. Unlike the shared helper it keeps the server's «problem» word and tells a lost connection from an answer, because a scan
// made without a signal is kept on the phone and one the server refused is not.
import {isNetworkFailure} from '../../lib/bus-client';

export type BusAnswer<T> = {ok: boolean; status: number; json: T | null; error: string; problem: string; network: boolean};

async function call<T>(url: string, init: RequestInit): Promise<BusAnswer<T>> {
  try {
    const response = await fetch(url, {...init, credentials: 'same-origin', cache: 'no-store', headers: {Accept: 'application/json', ...(init.headers ?? {})}});
    let json: (T & {error?: unknown; problem?: unknown}) | null = null;
    try { json = (await response.json()) as T & {error?: unknown; problem?: unknown}; } catch { json = null; }
    const reauth = response.status === 401 || (response.redirected && /login|signin/.test(response.url));
    return {
      ok: response.ok && !reauth, status: response.status, json,
      error: reauth ? 'انتهت جلسة الدخول. سجّل الدخول من جديد.' : typeof json?.error === 'string' ? json.error : response.ok ? '' : 'تعذر تنفيذ الطلب. أعد المحاولة.',
      problem: typeof json?.problem === 'string' ? json.problem : '', network: false,
    };
  } catch (error) {
    return {ok: false, status: 0, json: null, error: 'لا يوجد اتصال بالإنترنت.', problem: '', network: isNetworkFailure(error)};
  }
}

export const busGet = <T,>(query = ''): Promise<BusAnswer<T>> => call<T>(`/api/bus${query}`, {method: 'GET'});
export const busPost = <T,>(body: Record<string, unknown>): Promise<BusAnswer<T>> => call<T>('/api/bus', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
/** The papers of the school's buses and drivers (app/api/bus/documents/route.ts): the list, an upload (multipart: the file is sent as it is, no JSON), and the JSON steps. */
export const papersGet = <T,>(): Promise<BusAnswer<T>> => call<T>('/api/bus/documents', {method: 'GET'});
export const papersUpload = <T,>(form: FormData): Promise<BusAnswer<T>> => call<T>('/api/bus/documents', {method: 'POST', body: form});
export const papersPost = <T,>(body: Record<string, unknown>): Promise<BusAnswer<T>> => call<T>('/api/bus/documents', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
/** A driver's own digital papers (app/api/bus/my-documents/route.ts): his list, and one scan (multipart: the file is sent as it is, no JSON). */
export const myPapersGet = <T,>(): Promise<BusAnswer<T>> => call<T>('/api/bus/my-documents', {method: 'GET'});
export const myPapersUpload = <T,>(form: FormData): Promise<BusAnswer<T>> => call<T>('/api/bus/my-documents', {method: 'POST', body: form});
/** The day's plan of one automatic route: today's, or (`next`) the next school day's. */
export const planGet = <T,>(routeId: string, next = false): Promise<BusAnswer<T>> => call<T>(`/api/bus?plan=${encodeURIComponent(routeId)}${next ? '&day=next' : ''}`, {method: 'GET'});
export const schoolGet = <T,>(query = ''): Promise<BusAnswer<T>> => call<T>(`/api/bus-school${query}`, {method: 'GET'});
export const schoolPost = <T,>(body: Record<string, unknown>): Promise<BusAnswer<T>> => call<T>('/api/bus-school', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
/**
 * A tracking question to the endpoint of one of the offices that may look at a school's buses (/api/bus for the transport manager, /api/bus-school for Student Affairs,
 * /api/manager/bus for the school manager, /api/admin/bus-tracking?school=… for the system administrator): `track` says what is asked, the rest narrows it (lib/bus-tracking.ts).
 */
export const trackGet = <T,>(endpoint: string, track: 'live' | 'history' | 'replay' | 'ranking' | 'samples', params: Record<string, string> = {}): Promise<BusAnswer<T>> =>
  call<T>(`${endpoint}${endpoint.includes('?') ? '&' : '?'}${new URLSearchParams({track, ...params}).toString()}`, {method: 'GET'});
/** The owner's page for his transport company (app/api/bus/company/route.ts) and the system administrator's companies (app/api/admin/bus-companies/route.ts). */
export const companyGet = <T,>(): Promise<BusAnswer<T>> => call<T>('/api/bus/company', {method: 'GET'});
export const companyPost = <T,>(body: Record<string, unknown>): Promise<BusAnswer<T>> => call<T>('/api/bus/company', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
export const staffGet = <T,>(): Promise<BusAnswer<T>> => call<T>('/api/bus-staff', {method: 'GET'});
export const staffPost = <T,>(body: Record<string, unknown>): Promise<BusAnswer<T>> => call<T>('/api/bus-staff', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

export const parentBusPost = <T,>(body: Record<string, unknown>): Promise<BusAnswer<T>> => call<T>('/api/parent/bus', {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

export const newRequestId = (): string => globalThis.crypto.randomUUID();

/** The phone's place, once, if the person allows it and it answers soon; otherwise null. A stop's place and a child's pick-up place are captured this way, once; the bus's own position is sent by bus-tracker.ts while a trip is open. */
export function currentPlace(): Promise<{lat: number; lng: number} | null> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) { resolve(null); return; }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({lat: position.coords.latitude, lng: position.coords.longitude}),
      () => resolve(null),
      {enableHighAccuracy: false, timeout: 5000, maximumAge: 60_000},
    );
  });
}
