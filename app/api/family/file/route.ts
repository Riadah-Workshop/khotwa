// A file a parent attached to a note, to the custody record or to a complaint, the school's side (lib/family-portal.ts, docs/FAMILY-PORTAL.md).
//
//   GET   ?id=<file>[&view=1]   the file, as a download (a photo may be shown inline with view=1)
//
// The Student Affairs Agent and the system administrator (inside a school) only. The school is the signed session's: a file of another school is simply not there.
// The type is the one read from the file's own first bytes when it was stored; the browser is told not to sniff it or run it.
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../chatgpt-auth';
import {FAMILY_PORTAL_PROBLEMS} from '../../../../lib/family-portal';
import type {FileRow} from '../../../../lib/family-portal';
import {fileStoreOf} from '../../../../lib/family-files';
import {privateFileResponse} from '../../../../lib/private-file';
import {jsonPrivate as json, problemResponder} from '../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, FAMILY_PORTAL_PROBLEMS);

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || (access.role !== 'main_admin' && access.role !== 'deputy')) return json({error: 'يرجى تسجيل الدخول'}, 401);
  try {
    const url = new URL(request.url);
    const id = url.searchParams.get('id') ?? '';
    if (!id || id.length > 80) return refuse('not_found', 404);
    const row = await env.DB!.prepare('SELECT * FROM khotwa_family_files WHERE id = ? AND school_id = ?').bind(id, access.schoolId).first<FileRow>();
    if (!row) return refuse('not_found', 404);
    const object = await fileStoreOf(env)?.get(row.file_key);
    if (!object) return refuse('not_found', 404);
    return privateFileResponse(object.body, row.file_name, row.file_mime, url.searchParams.get('view') === '1');
  } catch {
    return json({error: 'تعذر تنزيل المرفق'}, 503);
  }
}
