// A file a parent attached (a deed, a medical report, a photo), shown to the school manager (docs/FAMILY-PORTAL.md). Read only, and only this school's.
//
//   GET   ?id=<file>[&view=1]   the file, as a download (a photo may be shown inline with view=1)
import {env} from 'cloudflare:workers';
import {getKhotwaAccess} from '../../../../chatgpt-auth';
import {FAMILY_PORTAL_PROBLEMS} from '../../../../../lib/family-portal';
import type {FileRow} from '../../../../../lib/family-portal';
import {fileStoreOf} from '../../../../../lib/family-files';
import {privateFileResponse} from '../../../../../lib/private-file';
import {jsonPrivate as json, problemResponder} from '../../../../../lib/api-response';

export const dynamic = 'force-dynamic';
const refuse = problemResponder(json, FAMILY_PORTAL_PROBLEMS);

export async function GET(request: Request) {
  const access = await getKhotwaAccess();
  if (!access || (access.role !== 'manager' && access.role !== 'main_admin') || access.schoolId === 'default') return json({error: 'Access denied'}, 403);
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
