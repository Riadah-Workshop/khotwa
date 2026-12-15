// A stored attachment sent back to its owner: always a download (a photo may be shown inline only when asked), never run or sniffed by the browser.
import {evidenceFileName} from './evidence-files';

export function privateFileResponse(body: BodyInit | null, name: string, mime: string, inline = false): Response {
  const show = inline && mime.startsWith('image/');
  return new Response(body, {
    headers: {
      'Content-Type': mime || 'application/octet-stream',
      'Content-Disposition': `${show ? 'inline' : 'attachment'}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(evidenceFileName(name))}`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "sandbox; default-src 'none'",
    },
  });
}
