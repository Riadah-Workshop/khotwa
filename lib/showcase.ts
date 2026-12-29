/**
 * The public presentation and the simulations (docs/SHOWCASE.md).
 *
 *   /presentation                  the slides of the Khotwa and Fushati deck, one at a time
 *   /simulation                    how the simulations work, with a card for each
 *   /simulation/fushati            Fushati: the parent and the cafeteria employee
 *   /simulation/fushati-admin      Fushati: the cafeteria manager and the employee (adding products)
 *   /simulation/agent              the Student Affairs agent's day, with the parent
 *   /simulation/bus                the school bus: parent, driver and transport manager
 *   /simulation/tracking           live tracking, history and safe driving: driver, transport manager, school and administrator
 *   /bus-solution                  the whole school transport in one simulation: school management, the transport company manager, the operations
 *                                  manager, the drivers and the parent, on one trip
 *   /bus-solution/presentation     the slides of the school transport solution (the same story, for the people who decide)
 *
 * They open for everybody, signed in or not, in Arabic (default) and English (?lang=en). They hold only made-up data: the simulations run in
 * the browser and send nothing. The pages are built from showcase/ by scripts/build-showcase.mjs into lib/showcase-pages.generated.ts (loaded on
 * first use), and every page carries a Content-Security-Policy that allows only its own inline style and script, by hash.
 */

export const SHOWCASE_PATHS = ['/presentation', '/simulation', '/simulation/fushati', '/simulation/fushati-admin', '/simulation/agent', '/simulation/bus', '/simulation/tracking', '/bus-solution', '/bus-solution/presentation'] as const;
export type ShowcasePath = (typeof SHOWCASE_PATHS)[number];

/** The page an address stands for, or null. One trailing slash is accepted. */
export function showcasePath(pathname: string): ShowcasePath | null {
 const clean = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
 return (SHOWCASE_PATHS as readonly string[]).includes(clean) ? (clean as ShowcasePath) : null;
}

export const SHOWCASE_HEADERS: Readonly<Record<string, string>> = {
 'Content-Type': 'text/html; charset=utf-8',
 'Cache-Control': 'public, max-age=300',
 'X-Content-Type-Options': 'nosniff',
 'X-Robots-Tag': 'noindex',
 'Referrer-Policy': 'no-referrer',
};

/** GET and HEAD give the page (Arabic, or English with ?lang=en); anything else is refused. */
export async function showcaseResponse(request: Request, path: ShowcasePath): Promise<Response> {
 if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method Not Allowed', {status: 405, headers: {Allow: 'GET, HEAD', 'Cache-Control': 'no-store'}});
 const lang = new URL(request.url).searchParams.get('lang') === 'en' ? 'en' : 'ar';
 const {SHOWCASE_PAGES} = await import('./showcase-pages.generated.ts');
 const page = SHOWCASE_PAGES[path]?.[lang];
 if (!page) return new Response('Not Found', {status: 404, headers: {'Cache-Control': 'no-store'}});
 return new Response(request.method === 'HEAD' ? null : page.html, {status: 200, headers: {...SHOWCASE_HEADERS, 'Content-Security-Policy': page.csp, 'Content-Language': lang}});
}
