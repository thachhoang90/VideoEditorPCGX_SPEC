// Settings dialog (API keys etc. are completed in G3).
import { Modal } from './Modal';
import { setDialog } from '../state/store';

export function SettingsDialog() {
  return (
    <Modal title="Cài đặt" onClose={() => setDialog('settings', false)}>
      <p className="hint">Các mục cài đặt API sẽ có ở giai đoạn G3.</p>
    </Modal>
  );
}
