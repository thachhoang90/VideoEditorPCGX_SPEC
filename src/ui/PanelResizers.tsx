// Drag handles between the panels (2.3.8): left column | preview | right
// column, and preview | timeline. Double-click a handle to restore its
// default size. Sizes are remembered in localStorage (state/layout.ts).
import { useEffect, useState, type RefObject } from 'react';
import { fitLayout, resetLayout, setLayout, useLayout, type LayoutSizes } from '../state/layout';

/** Window-fitted panel sizes for the .app grid. */
export function useFittedLayout(appRef: RefObject<HTMLDivElement | null>): LayoutSizes {
  const sizes = useLayout();
  const [box, setBox] = useState({ w: typeof window !== 'undefined' ? window.innerWidth : 1600, h: typeof window !== 'undefined' ? window.innerHeight : 900 });
  useEffect(() => {
    const el = appRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [appRef]);
  return fitLayout(sizes, box.w, box.h);
}

type Which = 'left' | 'right' | 'timeline';

export function PanelResizers({ appRef, sizes }: { appRef: RefObject<HTMLDivElement | null>; sizes: LayoutSizes }) {
  const [active, setActive] = useState<Which | null>(null);

  const start = (which: Which) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const app = appRef.current;
    if (!app) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    setActive(which);
    document.body.classList.add(which === 'timeline' ? 'resizing-row' : 'resizing-col');
    const move = (ev: PointerEvent) => {
      const r = app.getBoundingClientRect();
      const cur = useLayout.getState();
      if (which === 'left') setLayout(fitLayout({ ...cur, leftW: ev.clientX - r.left }, r.width, r.height, 'left'));
      else if (which === 'right') setLayout(fitLayout({ ...cur, rightW: r.right - ev.clientX }, r.width, r.height, 'right'));
      else setLayout(fitLayout({ ...cur, timelineH: r.bottom - ev.clientY }, r.width, r.height));
    };
    const up = () => {
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', up);
      handle.removeEventListener('pointercancel', up);
      document.body.classList.remove('resizing-row', 'resizing-col');
      setActive(null);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
    handle.addEventListener('pointercancel', up);
  };

  const reset = (which: Which) => () => resetLayout(which === 'left' ? 'leftW' : which === 'right' ? 'rightW' : 'timelineH');
  const tip = 'Kéo để đổi độ rộng · bấm đúp để về mặc định';
  return (
    <>
      <div
        className={`col-resizer ${active === 'left' ? 'on' : ''}`}
        style={{ left: sizes.leftW - 4, top: 48, bottom: sizes.timelineH }}
        onPointerDown={start('left')}
        onDoubleClick={reset('left')}
        title={tip}
        role="separator"
        aria-orientation="vertical"
        data-testid="resize-left"
      />
      <div
        className={`col-resizer ${active === 'right' ? 'on' : ''}`}
        style={{ right: sizes.rightW - 4, top: 48, bottom: sizes.timelineH }}
        onPointerDown={start('right')}
        onDoubleClick={reset('right')}
        title={tip}
        role="separator"
        aria-orientation="vertical"
        data-testid="resize-right"
      />
      <div
        className={`row-resizer ${active === 'timeline' ? 'on' : ''}`}
        style={{ bottom: sizes.timelineH - 4 }}
        onPointerDown={start('timeline')}
        onDoubleClick={reset('timeline')}
        title="Kéo để đổi chiều cao timeline · bấm đúp để về mặc định"
        role="separator"
        aria-orientation="horizontal"
        data-testid="resize-timeline"
      />
    </>
  );
}
