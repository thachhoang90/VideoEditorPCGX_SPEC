import { useEffect, useState } from 'react';
import { KeyRound, PlugZap } from 'lucide-react';
import { Modal } from './Modal';
import { APP_NAME, authorLine } from '../config/app';
import { setDialog, toast } from '../state/store';
import { DEFAULT_SETTINGS, maskSecrets, useSettings, type KeyName } from '../storage/settings';
import { testElevenLabsKey } from '../ai/elevenlabs';
import { testGeminiKey } from '../ai/gemini';
import { electron } from '../platform/electron';
import { GEMINI } from '../config/app';
import { ToolsSection } from './ToolsSection';

const LANGS = [
  { id: 'vi', label: 'Tiếng Việt' },
  { id: 'en', label: 'English' },
  { id: 'auto', label: 'Tự nhận ngôn ngữ' },
];

export function SettingsDialog() {
  const { settings, keys, update, setKey } = useSettings();
  const [draft, setDraft] = useState<Record<KeyName, string>>(keys);
  const [show, setShow] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [status, setStatus] = useState<Record<KeyName, { ok: boolean; message: string } | null>>({ elevenlabs: null, gemini: null });
  const [busy, setBusy] = useState<KeyName | null>(null);
  useEffect(() => setDraft(keys), [keys]);
  const close = () => setDialog('settings', false);

  const saveKeys = async () => {
    for (const k of ['elevenlabs', 'gemini'] as KeyName[]) if (draft[k] !== keys[k]) await setKey(k, draft[k]);
  };

  const test = async (name: KeyName) => {
    setBusy(name);
    setStatus((s) => ({ ...s, [name]: null }));
    try {
      await saveKeys();
      if (name === 'elevenlabs') {
        const r = await testElevenLabsKey(draft.elevenlabs.trim());
        setStatus((s) => ({ ...s, elevenlabs: r }));
      } else {
        const r = await testGeminiKey(draft.gemini.trim(), settings.geminiModel);
        setModels(r.models);
        setStatus((s) => ({ ...s, gemini: r }));
      }
    } catch (e) {
      setStatus((s) => ({ ...s, [name]: { ok: false, message: maskSecrets((e as Error).message) } }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal
      title="Cài đặt"
      onClose={() => {
        void saveKeys();
        close();
      }}
      width={600}
      testId="settings-dialog"
      footer={
        <button
          className="btn primary"
          onClick={async () => {
            await saveKeys();
            toast('success', 'Đã lưu cài đặt.');
            close();
          }}
        >
          Lưu và đóng
        </button>
      }
    >
      <h3 className="row" style={{ margin: '0 0 8px', fontSize: 13 }}>
        <KeyRound size={15} /> API key
      </h3>
      <p className="hint" style={{ marginTop: 0 }}>
        {electron()
          ? 'Key được mã hóa bằng safeStorage của Windows và chỉ lưu trên máy này.'
          : 'Key lưu trong localStorage của trình duyệt này, trên máy này. Không ghi vào file dự án, repo hay log.'}{' '}
        Xem README để biết cách lấy key.
      </p>
      {(['elevenlabs', 'gemini'] as KeyName[]).map((name) => (
        <div className="field" key={name}>
          <span className="field-label">{name === 'elevenlabs' ? 'API key ElevenLabs (chép lời, tùy chọn)' : 'API key Gemini (bắt buộc cho nút AI)'}</span>
          <div className="row">
            <input
              className="grow"
              type={show ? 'text' : 'password'}
              autoComplete="off"
              spellCheck={false}
              value={draft[name]}
              onChange={(e) => setDraft({ ...draft, [name]: e.target.value })}
              placeholder={name === 'elevenlabs' ? 'sk_…' : 'AIza…'}
              data-testid={`key-${name}`}
            />
            <button className="btn" disabled={busy !== null || !draft[name].trim()} onClick={() => void test(name)}>
              <PlugZap size={14} /> {busy === name ? 'Đang kiểm tra…' : 'Kiểm tra kết nối'}
            </button>
          </div>
          {status[name] && (
            <span className="hint" style={{ color: status[name]!.ok ? 'var(--success)' : 'var(--danger)' }}>
              {status[name]!.message}
            </span>
          )}
        </div>
      ))}
      <label className="row small" style={{ marginBottom: 14 }}>
        <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Hiện key
      </label>

      <div className="field">
        <span className="field-label">Tên model Gemini (mặc định: {GEMINI.defaultModel})</span>
        <input
          type="text"
          list="gemini-models"
          value={settings.geminiModel}
          onChange={(e) => update({ geminiModel: e.target.value.trim() })}
          data-testid="gemini-model"
        />
        <datalist id="gemini-models">
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <span className="hint">Bấm "Kiểm tra kết nối" của Gemini để tải danh sách model khả dụng vào ô gợi ý.</span>
      </div>
      <div className="field">
        <span className="field-label">Model dự phòng khi quá tải (cách nhau dấu phẩy, mặc định: {GEMINI.defaultFallbackModel})</span>
        <input
          type="text"
          list="gemini-models"
          value={settings.geminiFallbackModel}
          onChange={(e) => update({ geminiFallbackModel: e.target.value })}
          data-testid="gemini-fallback"
        />
        <span className="hint">Khi Gemini báo quá tải (503) hoặc giới hạn lượt gọi (429), app tự thử lại tối đa 4 lần (chờ 2–30 giây) rồi chuyển sang model này.</span>
      </div>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="field grow">
          <span className="field-label">Ngôn ngữ chép lời</span>
          <select value={settings.transcribeLanguage} onChange={(e) => update({ transcribeLanguage: e.target.value })}>
            {LANGS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field grow">
          <span className="field-label">Ngưỡng "không lời" (từ/phút)</span>
          <input type="number" min={0} max={200} value={settings.noSpeechWpm} onChange={(e) => update({ noSpeechWpm: Math.max(0, Number(e.target.value) || 0) })} />
        </div>
        <div className="field grow">
          <span className="field-label">Phân tích sâu: video tối đa (phút)</span>
          <input type="number" min={1} max={120} value={settings.deepMaxMinutes} onChange={(e) => update({ deepMaxMinutes: Math.max(1, Number(e.target.value) || 1) })} />
        </div>
      </div>
      {/* 2.4 E (việc 0) */}
      <label className="row small" style={{ marginBottom: 10 }}>
        <input type="checkbox" checked={settings.askAfterExport} onChange={(e) => update({ askAfterExport: e.target.checked })} data-testid="set-ask-after-export" /> Sau khi xuất video xong, hỏi mở thư mục chứa file hay về màn hình dựng
      </label>
      <div className="row">
        <button
          className="btn ghost small"
          onClick={() => {
            update({ ...DEFAULT_SETTINGS, consent: settings.consent });
            toast('info', 'Đã khôi phục cài đặt mặc định (không đổi key).');
          }}
        >
          Khôi phục mặc định
        </button>
        <button
          className="btn ghost small"
          disabled={!settings.consent.elevenlabs && !settings.consent.google}
          onClick={() => update({ consent: { elevenlabs: false, google: false } })}
          title="Lần gửi tới sẽ hỏi lại xác nhận gửi dữ liệu"
        >
          Hỏi lại xác nhận gửi dữ liệu
        </button>
      </div>
      <hr className="settings-sep" />
      <ToolsSection />
      <div className="author-line" data-testid="settings-author">
        {APP_NAME} · {authorLine()}
      </div>
    </Modal>
  );
}
