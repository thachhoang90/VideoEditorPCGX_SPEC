// 2.4 C — faces in the frame shown by the preview (output frame, 0..1),
// detected in a small worker. Tests replace the detector with `faceProbe.override`.
import type { NormBox } from '../graphics/types';
import type { FaceIn, FaceOut } from './face.worker';

let worker: Worker | null = null;
let req = 0;
const waiting = new Map<number, (f: NormBox[] | null, error?: string) => void>();

/** `error` explains the last null: 'no-webgl', 'timeout', or the detector's message. */
export const faceProbe: { override: ((canvas: HTMLCanvasElement) => NormBox[] | null) | null; last: NormBox[] | null; error: string | null } = {
  override: null,
  last: null,
  error: null,
};

function getWorker(): Worker {
  if (worker) return worker;
  worker = new Worker(new URL('./face.worker.ts', import.meta.url), { type: 'module', name: 'face-probe' });
  worker.onmessage = (e: MessageEvent<FaceOut>) => {
    const m = e.data;
    if (m?.type !== 'faces') return;
    if (m.error) console.warn('[tránh mặt]', m.error);
    waiting.get(m.req)?.(m.faces, m.error);
    waiting.delete(m.req);
  };
  worker.onerror = () => {
    for (const fn of waiting.values()) fn(null);
    waiting.clear();
    worker?.terminate();
    worker = null;
  };
  return worker;
}

/** Faces in the preview canvas, or null when there is no picture or no detector. */
export async function facesInPreview(timeoutMs = 8000): Promise<NormBox[] | null> {
  faceProbe.error = null;
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="preview-canvas"]');
  if (!canvas || !canvas.width || !canvas.height) return null;
  if (faceProbe.override) return (faceProbe.last = faceProbe.override(canvas));
  let image: ImageBitmap;
  try {
    image = await createImageBitmap(canvas);
  } catch {
    return null;
  }
  const id = ++req;
  const faces = await new Promise<NormBox[] | null>((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      faceProbe.error = 'timeout';
      resolve(null);
    }, timeoutMs);
    waiting.set(id, (f, error) => {
      clearTimeout(timer);
      if (error) faceProbe.error = error;
      resolve(f);
    });
    getWorker().postMessage({ type: 'detect', req: id, baseUrl: import.meta.env.BASE_URL, image } satisfies FaceIn, [image]);
  });
  faceProbe.last = faces;
  return faces;
}
