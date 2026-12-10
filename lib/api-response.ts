// JSON answers of the API routes (group B5 of docs/DUPLICATES-AUDIT.md). 34 routes each wrote their own `json` with one of three
// header sets; the three sets are kept exactly as they were and each route now names the one it used. Nothing here knows a route.

type Body = unknown;
export type JsonResponder = (body: Body, status?: number) => Response;

/** Private answers (accounts, school data): `Cache-Control: private, no-store`. */
export const jsonPrivate: JsonResponder = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'private, no-store'}});

/** `Cache-Control: no-store`. */
export const jsonNoStore: JsonResponder = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

/** `Cache-Control: no-store` and `X-Content-Type-Options: nosniff` (public forms, the inbox, imports, the recovery export). */
export const jsonNoSniff: JsonResponder = (body, status = 200) => Response.json(body, {status, headers: {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff'}});

/** `fail(error, status, extra?)` answers `{error, ...extra}` through the route's own `json`. */
export const errorResponder = (json: JsonResponder) => (error: string, status: number, extra: Record<string, unknown> = {}): Response => json({error, ...extra}, status);

/** `refuse(problem, status = 400)` answers `{error: <the text of that problem>, problem}`; each route passes its own table of problem texts. */
export const problemResponder = <P extends string>(json: JsonResponder, texts: Readonly<Record<P, string>>) => (problem: P, status = 400): Response => json({error: texts[problem], problem}, status);
