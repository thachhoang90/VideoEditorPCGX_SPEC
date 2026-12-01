import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal(props: { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number; testId?: string }) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" style={props.width ? { width: `min(${props.width}px, calc(100vw - 32px))` } : undefined} data-testid={props.testId} role="dialog">
        <header>
          <span>{props.title}</span>
          <button className="btn ghost icon" onClick={props.onClose} aria-label="Đóng">
            <X size={16} />
          </button>
        </header>
        <div className="body">{props.children}</div>
        {props.footer && <footer>{props.footer}</footer>}
      </div>
    </div>
  );
}
