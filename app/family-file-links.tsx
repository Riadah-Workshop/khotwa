'use client';
// The links to the files a parent attached (a deed, a medical report, a photo), as Student Affairs and the school manager see them: a download of the school's own file
// (/api/family/file, or /api/manager/family/file for the manager). The file's own name and size; never where it is stored. docs/FAMILY-PORTAL.md.
import {Paperclip} from 'lucide-react';

export type StaffFile = {id: string; kind: string; subjectId: string; name: string; mime: string; size: number; at: string};
export const sizeLabel = (bytes: number) => bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1000))} KB`;

export function FileLinks({files, mode = 'school'}: {files: readonly StaffFile[]; mode?: 'school' | 'manager'}) {
  const base = mode === 'manager' ? '/api/manager/family/file' : '/api/family/file';
  return <>{files.map((file) => <a key={file.id} href={`${base}?id=${encodeURIComponent(file.id)}`} style={{display: 'inline-flex', gap: 4, alignItems: 'center', marginInlineEnd: 10}}><Paperclip size={13}/> {file.name} <small className="muted" dir="ltr">({sizeLabel(file.size)})</small></a>)}</>;
}
