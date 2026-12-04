// 2.4 B — preview of the "Đồ họa" lane and of the HTML subtitle presets: a
// sandboxed iframe (scripts only, opaque origin) over the preview canvas,
// running the graphics runtime. Scene and fonts go in by postMessage; every
// change of the playhead seeks it.
import { useEffect, useMemo, useRef } from 'react';
import { useEditor } from '../state/store';
import { usePlayback } from '../state/playback';
import { hostHtml } from '../graphics/host';
import { docScene, sceneSize } from '../graphics/docScene';
import { sceneFamilies } from '../graphics/model';
import { sceneFonts, useFonts } from '../fonts/library';
import type { NormBox, RuntimeIn, RuntimeOut, Scene } from '../graphics/types';

/** Last messages of the runtime (read by E2E tests). */
export const graphicsPreviewState = { ready: false, active: 0, errors: [] as string[], sceneItems: 0, t: -1, seeks: 0 };

// 2.4 C — box of an item in the preview (for "tránh mặt"): asked to the runtime.
let frameWin: Window | null = null;
let boxReq = 0;
const boxWaiting = new Map<number, (b: NormBox | null) => void>();

/** Visible box of graphic `id` at time t (0..1 of the frame); null if not shown or no preview. */
export function graphicBoxAt(id: string, t: number, timeoutMs = 1500): Promise<NormBox | null> {
  if (!frameWin || !graphicsPreviewState.ready) return Promise.resolve(null);
  const req = ++boxReq;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      boxWaiting.delete(req);
      resolve(null);
    }, timeoutMs);
    boxWaiting.set(req, (b) => {
      clearTimeout(timer);
      resolve(b);
    });
    frameWin!.postMessage({ type: 'bounds', req, id, t } satisfies RuntimeIn, '*');
  });
}

export function GraphicsLayer({ boxW, boxH }: { boxW: number; boxH: number }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const sentFamilies = useRef(new Set<string>());
  const srcDoc = useMemo(() => hostHtml(), []);
  const doc = useEditor((s) => s.doc);
  const transcript = useEditor((s) => s.transcript);
  const userFonts = useFonts((s) => s.user);
  const size = sceneSize(doc);
  const scene: Scene = docScene(doc, transcript, size.w, size.h);
  const hasItems = scene.items.length > 0;

  const send = (m: RuntimeIn) => ref.current?.contentWindow?.postMessage(m, '*');

  const pushFonts = (s: Scene) => {
    const fams = sceneFamilies(s).filter((f) => !sentFamilies.current.has(f));
    if (!fams.length) return;
    for (const f of fams) sentFamilies.current.add(f);
    void sceneFonts(fams, 'bytes').then(({ fonts }) => {
      if (fonts.length) send({ type: 'fonts', fonts });
    });
  };

  useEffect(() => {
    const onMsg = (e: MessageEvent<RuntimeOut>) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return;
      const m = e.data;
      if (m?.type === 'ready') {
        ready.current = true;
        graphicsPreviewState.ready = true;
        frameWin = ref.current.contentWindow;
        sentFamilies.current.clear();
        const st = useEditor.getState();
        const sz = sceneSize(st.doc);
        const s = docScene(st.doc, st.transcript, sz.w, sz.h);
        pushFonts(s);
        send({ type: 'view', width: ref.current.clientWidth, height: ref.current.clientHeight });
        send({ type: 'scene', scene: s });
        send({ type: 'seek', t: usePlayback.getState().time });
      } else if (m?.type === 'seeked') {
        graphicsPreviewState.active = m.active;
        graphicsPreviewState.t = m.t;
        graphicsPreviewState.seeks++;
      } else if (m?.type === 'bounds') {
        boxWaiting.get(m.req)?.(m.box);
        boxWaiting.delete(m.req);
      } else if (m?.type === 'error') {
        graphicsPreviewState.errors.push(m.message);
        console.warn('[đồ họa]', m.message);
      }
    };
    window.addEventListener('message', onMsg);
    frameWin = ref.current?.contentWindow ?? null;
    return () => {
      window.removeEventListener('message', onMsg);
      frameWin = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // scene and fonts follow the project
  useEffect(() => {
    graphicsPreviewState.sceneItems = scene.items.length;
    if (!ready.current) return;
    pushFonts(scene);
    send({ type: 'scene', scene });
    send({ type: 'seek', t: usePlayback.getState().time });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, userFonts]);

  useEffect(() => {
    if (ready.current) send({ type: 'view', width: Math.round(boxW), height: Math.round(boxH) });
  }, [boxW, boxH]);

  // seek on every playhead change (one message per animation frame)
  useEffect(() => {
    let raf = 0;
    let want = usePlayback.getState().time;
    const unsub = usePlayback.subscribe((s) => {
      want = s.time;
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (ready.current) send({ type: 'seek', t: want });
      });
    });
    return () => {
      unsub();
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <iframe
      ref={ref}
      className="graphics-layer"
      title="Lớp đồ họa"
      sandbox="allow-scripts"
      srcDoc={srcDoc}
      data-testid="graphics-layer"
      data-items={scene.items.length}
      style={{ width: boxW, height: boxH, visibility: hasItems ? 'visible' : 'hidden' }}
      tabIndex={-1}
      aria-hidden
    />
  );
}
