import { Modal } from './Modal';
import { useChoice } from '../state/choice';

export function ChoiceDialog() {
  const p = useChoice((s) => s.pending);
  if (!p) return null;
  return (
    <Modal
      title={p.title}
      onClose={() => p.resolve(p.cancelId)}
      width={p.width ?? 460}
      testId={p.testId ?? 'choice-dialog'}
      footer={
        <>
          {p.options.map((o) => (
            <button key={o.id} className={`btn ${o.kind === 'primary' ? 'primary' : o.kind === 'danger' ? 'danger' : ''}`} onClick={() => p.resolve(o.id)} data-testid={`choice-${o.id}`}>
              {o.label}
            </button>
          ))}
        </>
      }
    >
      <p style={{ marginTop: 0 }}>{p.message}</p>
      {p.detail && (
        <p className="hint" style={{ marginBottom: 0, whiteSpace: 'pre-line' }}>
          {p.detail}
        </p>
      )}
    </Modal>
  );
}
