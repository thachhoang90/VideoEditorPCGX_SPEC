import { ShieldCheck } from 'lucide-react';
import { Modal } from './Modal';
import { useConsent } from '../state/consent';
import { formatBytes } from '../core/format';

const PROVIDER = { elevenlabs: 'ElevenLabs', google: 'Google (Gemini API)' };

export function ConsentDialog() {
  const pending = useConsent((s) => s.pending);
  if (!pending) return null;
  const total = pending.items.reduce((a, i) => a + i.bytes, 0);
  return (
    <Modal
      title={
        <span className="row">
          <ShieldCheck size={18} /> Xác nhận gửi dữ liệu ra ngoài
        </span>
      }
      onClose={() => pending.resolve(false)}
      testId="consent-dialog"
      footer={
        <>
          <button className="btn" onClick={() => pending.resolve(false)}>
            Không gửi
          </button>
          <button className="btn primary" onClick={() => pending.resolve(true)} data-testid="consent-accept">
            Đồng ý gửi
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>Để chọn đoạn bằng AI, app sẽ gửi các dữ liệu sau (ước tính):</p>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
        <tbody>
          {pending.items.map((i, k) => (
            <tr key={k} style={{ borderBottom: '1px solid var(--border)' }}>
              <td style={{ padding: '6px 4px', fontWeight: 600, whiteSpace: 'nowrap' }}>{PROVIDER[i.provider]}</td>
              <td style={{ padding: '6px 4px' }}>{i.what}</td>
              <td style={{ padding: '6px 4px', textAlign: 'right', whiteSpace: 'nowrap' }}>~{formatBytes(i.bytes)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="hint">
        Tổng tối đa khoảng {formatBytes(total)}. Video gốc không được gửi (trừ khi bật Phân tích sâu: chỉ gửi bản 360p). API key chỉ lưu trên máy này. Hộp này chỉ hiện ở lần đầu cho mỗi nhà cung cấp.
      </p>
    </Modal>
  );
}
