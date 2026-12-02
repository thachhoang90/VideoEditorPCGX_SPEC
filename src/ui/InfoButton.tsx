// Small "i" button that opens an explanation popup.
import { useState, type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Modal } from './Modal';

export function InfoButton({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="info-btn"
        aria-label={`Giải thích: ${title}`}
        title="Bấm để xem giải thích"
        data-testid={testId}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Info size={14} />
      </button>
      {open && (
        <Modal
          title={
            <span className="row">
              <Info size={18} color="var(--accent)" /> {title}
            </span>
          }
          onClose={() => setOpen(false)}
          width={520}
          testId={testId ? `${testId}-popup` : undefined}
          footer={
            <button className="btn primary" onClick={() => setOpen(false)}>
              Đã hiểu
            </button>
          }
        >
          <div className="info-body">{children}</div>
        </Modal>
      )}
    </>
  );
}
