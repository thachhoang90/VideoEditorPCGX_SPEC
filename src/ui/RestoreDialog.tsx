import { useEffect, useState } from 'react';
import { Modal } from './Modal';
import { clearSession, loadSession, type SavedSession } from '../storage/autosave';
import { openProjectFromText } from '../state/actions';
import { useEditor } from '../state/store';

export function RestoreDialog() {
  const [session, setSession] = useState<SavedSession | null>(null);
  useEffect(() => {
    if (new URLSearchParams(location.search).has('norestore')) return;
    loadSession()
      .then((s) => {
        if (s && !useEditor.getState().doc.source) setSession(s);
      })
      .catch(() => {});
  }, []);
  if (!session) return null;
  const when = new Date(session.savedAt).toLocaleString('vi-VN');
  const discard = () => {
    void clearSession();
    setSession(null);
  };
  return (
    <Modal
      title="Khôi phục phiên gần nhất?"
      onClose={() => setSession(null)}
      testId="restore-dialog"
      footer={
        <>
          <button className="btn" onClick={discard}>
            Bỏ qua
          </button>
          <button
            className="btn primary"
            onClick={() => {
              setSession(null);
              void openProjectFromText(session.json);
            }}
          >
            Khôi phục
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>
        Tìm thấy phiên làm việc tự lưu lúc <b>{when}</b>: dự án <b>{session.name}</b>
        {session.sourceName ? (
          <>
            {' '}
            (video <b>{session.sourceName}</b>, {session.clipCount} đoạn)
          </>
        ) : null}
        .
      </p>
      <p className="hint">Bản web không giữ được đường dẫn file nên sau khi khôi phục bạn cần chọn lại video nguồn. App sẽ kiểm tra khớp bằng tên, dung lượng và hash.</p>
    </Modal>
  );
}
