// Controls shared by the properties panels (RightPanel, OverlayEditor).
import { useEffect, useState } from 'react';
import { Gauge, RotateCcw } from 'lucide-react';
import { useEditor } from '../state/store';
import { formatTime } from '../core/format';

const SPEEDS = [0.5, 1, 1.5, 2, 3];

/** Collapsible group of controls with an optional reset button (CapCut "Cơ bản", "Điều chỉnh"…). */
export function PropSection({ title, children, onReset, testId }: { title: string; children: React.ReactNode; onReset?: () => void; testId?: string }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="prop-section" data-testid={testId}>
      <div className="prop-section-head">
        <button className="btn ghost tiny" onClick={() => setOpen(!open)} aria-expanded={open}>
          {open ? '▾' : '▸'} {title}
        </button>
        <div className="grow" />
        {onReset && (
          <button className="btn ghost icon tiny" onClick={onReset} title="Đặt lại">
            <RotateCcw size={12} />
          </button>
        )}
      </div>
      {open && <div className="prop-section-body">{children}</div>}
    </div>
  );
}

export function SliderField(props: { label: string; min: number; max: number; step: number; value: number; onLive: (v: number) => void; commitLabel: string; testId?: string }) {
  return (
    <div className="field">
      <span className="field-label">{props.label}</span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        data-testid={props.testId}
        onPointerDown={() => useEditor.getState().beginGesture()}
        onPointerUp={() => useEditor.getState().endGesture(props.commitLabel)}
        onKeyDown={() => useEditor.getState().beginGesture()}
        onKeyUp={() => useEditor.getState().endGesture(props.commitLabel)}
        onChange={(e) => {
          if (!useEditor.getState().gestureBase) useEditor.getState().beginGesture();
          props.onLive(Number(e.target.value));
        }}
        onBlur={() => useEditor.getState().endGesture(props.commitLabel)}
      />
    </div>
  );
}

export function SpeedControl({ value, mixed, onCommit, note }: { value: number; mixed?: boolean; onCommit: (v: number, live: boolean) => void; note?: string }) {
  return (
    <div className="field">
      <span className="field-label row">
        <Gauge size={13} /> Tốc độ: {mixed ? 'khác nhau' : `${String(Math.round(value * 100) / 100).replace('.', ',')}×`}
      </span>
      <input
        type="range"
        min={Math.log(0.25)}
        max={Math.log(4)}
        step={0.01}
        value={Math.log(value)}
        data-testid="speed-slider"
        onPointerDown={() => useEditor.getState().beginGesture()}
        onPointerUp={() => useEditor.getState().endGesture('Đổi tốc độ')}
        onChange={(e) => {
          if (!useEditor.getState().gestureBase) useEditor.getState().beginGesture();
          onCommit(Math.round(Math.exp(Number(e.target.value)) * 100) / 100, true);
        }}
      />
      <div className="chips">
        {SPEEDS.map((s) => (
          <button key={s} className={`chip ${!mixed && Math.abs(value - s) < 0.001 ? 'on' : ''}`} onClick={() => onCommit(s, false)} data-testid={`speed-${s}`}>
            {String(s).replace('.', ',')}×
          </button>
        ))}
      </div>
      {note && <span className="hint">{note}</span>}
    </div>
  );
}

export function TimeField({ label, value, fps, onCommit, testId }: { label: string; value: number; fps: number; onCommit: (v: number) => void; testId?: string }) {
  const [draft, setDraft] = useState(value.toFixed(2));
  useEffect(() => setDraft(value.toFixed(2)), [value]);
  const commit = () => {
    const v = parseTimeInput(draft);
    if (v === null) setDraft(value.toFixed(2));
    else if (Math.abs(v - value) > 1e-4) onCommit(v);
  };
  return (
    <div className="field grow">
      <span className="field-label" title={formatTime(value, true, fps)}>
        {label} (giây)
      </span>
      <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} data-testid={testId} />
    </div>
  );
}

/** Accepts "12.5", "12,5", "1:02.5", "1:02:03". */
export function parseTimeInput(s: string): number | null {
  const parts = s.trim().replace(',', '.').split(':');
  if (parts.some((p) => p === '' || isNaN(Number(p)))) return null;
  return parts.reduce((acc, p) => acc * 60 + Number(p), 0);
}
