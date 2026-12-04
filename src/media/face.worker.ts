/// <reference lib="webworker" />
// 2.4 C — faces on one picture (the preview frame), for "tránh mặt". Same
// MediaPipe face model and loader as the analysis worker; offline.
import type { NormBox } from '../graphics/types';

declare const self: DedicatedWorkerGlobalScope;

export type FaceIn = { type: 'detect'; req: number; baseUrl: string; image: ImageBitmap };
/** error 'no-webgl': the machine has no WebGL (GPU off or blocked), MediaPipe cannot read pictures. */
export type FaceOut = { type: 'faces'; req: number; faces: NormBox[] | null; error?: string };

type Detector = { detect: (img: TexImageSource) => { detections: Array<{ boundingBox?: { originX: number; originY: number; width: number; height: number } }> } };

let det: Promise<Detector | null> | null = null;
let hasGL: boolean | null = null;

/** MediaPipe uploads every picture through WebGL, even with the CPU delegate. */
function webglAvailable(): boolean {
  try {
    const c = new OffscreenCanvas(1, 1);
    return !!(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

async function load(baseUrl: string): Promise<Detector | null> {
  const root = new URL(baseUrl, self.location.href).href.replace(/\/?$/, '/');
  const { FaceDetector } = await import('@mediapipe/tasks-vision');
  for (const delegate of ['CPU', 'GPU'] as const) {
    try {
      return await FaceDetector.createFromOptions(
        { wasmLoaderPath: `${root}mediapipe/vision_wasm_module_internal.js?task=face-probe`, wasmBinaryPath: `${root}mediapipe/vision_wasm_module_internal.wasm` },
        { baseOptions: { modelAssetPath: `${root}models/blaze_face_full_range.tflite`, delegate }, runningMode: 'IMAGE', minDetectionConfidence: 0.5 },
      );
    } catch {
      /* next delegate */
    }
  }
  return null;
}

self.onmessage = async (e: MessageEvent<FaceIn>) => {
  const m = e.data;
  if (m?.type !== 'detect') return;
  try {
    hasGL ??= webglAvailable();
    if (!hasGL) {
      m.image.close();
      self.postMessage({ type: 'faces', req: m.req, faces: null, error: 'no-webgl' } satisfies FaceOut);
      return;
    }
    det ??= load(m.baseUrl);
    const d = await det;
    if (!d) {
      self.postMessage({ type: 'faces', req: m.req, faces: null, error: 'không tải được mô hình nhận diện mặt' } satisfies FaceOut);
      return;
    }
    const W = m.image.width;
    const H = m.image.height;
    const res = d.detect(m.image);
    m.image.close();
    const faces: NormBox[] = [];
    for (const x of res.detections) {
      const b = x.boundingBox;
      if (b && b.width > 0 && b.height > 0) faces.push({ x: b.originX / W, y: b.originY / H, w: b.width / W, h: b.height / H });
    }
    self.postMessage({ type: 'faces', req: m.req, faces } satisfies FaceOut);
  } catch (err) {
    self.postMessage({ type: 'faces', req: m.req, faces: null, error: err instanceof Error ? err.message : String(err) } satisfies FaceOut);
  }
};
