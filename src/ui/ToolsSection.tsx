// 2.4 — Cài đặt → "Công cụ" (FFmpeg, ffprobe, yt-dlp) and "Cập nhật ứng dụng".
// Desktop only: the web build shows one line saying these live in the app.
import { useEffect, useState } from 'react';
import { Download, ExternalLink, FolderOpen, RefreshCw, RotateCw, Wrench } from 'lucide-react';
import { electron, type ToolInfo, type ToolsStatus } from '../platform/electron';
import { toast } from '../state/store';
import { setUpdateState, useAppUpdate } from '../state/appUpdate';

const ORIGIN: Record<NonNullable<ToolInfo['origin']>, string> = {
  env: 'Biến môi trường (chế độ thử)',
  bundled: 'Đi kèm bản cài đặt',
  data: 'Thư mục dữ liệu của app',
  system: 'PATH của hệ thống',
};

const LABEL: Record<ToolInfo['name'], string> = { ffmpeg: 'FFmpeg', ffprobe: 'ffprobe', 'yt-dlp': 'yt-dlp' };

/** yt-dlp versions are dates: 2025.11.12 or 2025.11.12.1. */
function newerYtdlp(latest: string | null, current: string | null): boolean {
  if (!latest) return false;
  if (!current) return true;
  const a = latest.split('.').map(Number);
  const b = current.split('.').map(Number);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d > 0;
  }
  return false;
}

export function ToolsSection() {
  const el = electron();
  if (!el || typeof el.toolsStatus !== 'function') {
    return (
      <>
        <h3 className="row settings-h">
          <Wrench size={15} /> Công cụ
        </h3>
        <p className="hint" data-testid="tools-web-note">
          FFmpeg, yt-dlp, tạo proxy H.264, chuẩn hóa âm lượng, lọc ồn và tự cập nhật chỉ có trong ứng dụng desktop (Windows). Bản web dùng bộ giải mã của trình duyệt.
        </p>
      </>
    );
  }
  return (
    <>
      <Tools />
      <AppUpdate />
    </>
  );
}

function Tools() {
  const el = electron()!;
  const [st, setSt] = useState<ToolsStatus | null>(null);
  const [yt, setYt] = useState<{ current: string | null; latest: string | null; error?: string } | null>(null);
  const [busy, setBusy] = useState<'check' | 'update' | null>(null);
  const load = () => void el.toolsStatus().then(setSt).catch((e) => toast('error', 'Không đọc được trạng thái công cụ', (e as Error).message));
  useEffect(load, []);

  const ytdlp = st?.tools.find((t) => t.name === 'yt-dlp');
  const ffmpeg = st?.tools.find((t) => t.name === 'ffmpeg');
  const check = async () => {
    setBusy('check');
    try {
      const r = await el.toolsCheckYtdlp();
      setYt(r);
      if (r.error) toast('warning', r.error);
    } finally {
      setBusy(null);
    }
  };
  const update = async () => {
    setBusy('update');
    try {
      const r = await el.toolsUpdateYtdlp();
      toast(r.ok ? 'success' : 'error', r.message);
      setYt((y) => (y ? { ...y, current: r.version } : y));
      load();
    } finally {
      setBusy(null);
    }
  };

  return (
    <section data-testid="tools-section">
      <h3 className="row settings-h">
        <Wrench size={15} /> Công cụ
      </h3>
      <p className="hint" style={{ marginTop: 0 }} data-testid="tools-edition">
        {st?.edition === 'full'
          ? 'Bản cài đặt: FFmpeg và yt-dlp đi kèm, yt-dlp tự cập nhật mỗi tuần vào thư mục dữ liệu của app.'
          : 'Bản portable rút gọn: không kèm FFmpeg. Chép ffmpeg.exe và ffprobe.exe vào thư mục công cụ (nút bên dưới), hoặc dùng bản cài đặt đầy đủ.'}
      </p>
      <table className="tools-table">
        <thead>
          <tr>
            <th>Công cụ</th>
            <th>Phiên bản</th>
            <th>Nguồn</th>
            <th>Giấy phép</th>
          </tr>
        </thead>
        <tbody>
          {(st?.tools ?? []).map((t) => (
            <tr key={t.name} data-testid={`tool-row-${t.name}`} className={t.path ? '' : 'missing'}>
              <td>{LABEL[t.name]}</td>
              <td data-testid={`tool-version-${t.name}`}>{t.version ?? (t.path ? 'không rõ' : 'Chưa có')}</td>
              <td title={t.path ?? ''}>{t.origin ? ORIGIN[t.origin] : '—'}</td>
              <td>
                <button className="link-btn" onClick={() => void el.openExternal(t.sourceUrl)} title={`Mã nguồn: ${t.sourceUrl}`}>
                  {t.license} <ExternalLink size={11} />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {st && !ffmpeg?.path && (
        <p className="hint warn" data-testid="tools-no-ffmpeg">
          Chưa có FFmpeg: tạo proxy cho video khó đọc, chuẩn hóa âm lượng, lọc ồn và ghép hình + tiếng khi tải YouTube sẽ không dùng được.
        </p>
      )}
      {yt && (
        <p className="hint" data-testid="tools-ytdlp-check">
          yt-dlp đang dùng: {yt.current ?? 'chưa có'} · bản mới nhất: {yt.latest ?? 'không rõ'}
          {yt.latest && !newerYtdlp(yt.latest, yt.current) ? ' — đã là bản mới nhất.' : ''}
        </p>
      )}
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <button className="btn small" disabled={busy !== null} onClick={() => void check()} data-testid="tools-check-ytdlp">
          <RefreshCw size={13} /> {busy === 'check' ? 'Đang kiểm tra…' : 'Kiểm tra bản mới yt-dlp'}
        </button>
        <button
          className="btn small"
          disabled={busy !== null || ytdlp?.origin === 'env' || (!!yt && !newerYtdlp(yt.latest, yt.current) && !!ytdlp?.path)}
          onClick={() => void update()}
          data-testid="tools-update-ytdlp"
          title="Tải bản yt-dlp mới nhất vào thư mục dữ liệu của app"
        >
          <Download size={13} /> {busy === 'update' ? 'Đang cập nhật…' : ytdlp?.path ? 'Cập nhật yt-dlp' : 'Tải yt-dlp'}
        </button>
        <button className="btn ghost small" onClick={() => void el.toolsOpenFolder()} data-testid="tools-open-folder" title={st?.dataDir}>
          <FolderOpen size={13} /> Mở thư mục công cụ
        </button>
      </div>
    </section>
  );
}

function AppUpdate() {
  const el = electron()!;
  const s = useAppUpdate((x) => x.s);
  useEffect(() => {
    if (!s) void el.updateState().then(setUpdateState);
  }, []);
  if (!s) return null;
  const run = async (fn: () => Promise<unknown>) => {
    const r = (await fn()) as typeof s | undefined;
    if (r && typeof r === 'object' && 'state' in r) setUpdateState(r);
  };
  const busy = s.state === 'checking' || s.state === 'downloading';
  const msg: Record<typeof s.state, string> = {
    idle: '',
    checking: 'Đang kiểm tra…',
    none: `Đang dùng bản mới nhất${s.version ? ` (${s.version})` : ''}.`,
    available: `Có bản mới ${s.version ?? ''}.${s.canInstall ? '' : ' Bản portable không tự thay được: tải bản mới từ trang phát hành.'}`,
    downloading: `Đang tải bản ${s.version ?? 'mới'}… ${Math.round((s.pct ?? 0) * 100)}%`,
    ready: `Đã tải bản ${s.version ?? 'mới'}. Bấm "Cài đặt và khởi động lại", hoặc bản mới tự cài khi đóng app.`,
    error: s.message ?? 'Không kiểm tra được bản mới.',
    unsupported: s.message ?? 'Bản này không tự cập nhật.',
  };
  return (
    <section data-testid="update-section">
      <h3 className="row settings-h">
        <RotateCw size={15} /> Cập nhật ứng dụng
      </h3>
      <p className="hint" style={{ marginTop: 0 }}>
        Phiên bản đang dùng: <b data-testid="app-version">{s.current}</b>
        {msg[s.state] && (
          <>
            {' · '}
            <span data-testid="update-message" className={s.state === 'error' ? 'text-danger' : ''}>
              {msg[s.state]}
            </span>
          </>
        )}
      </p>
      <div className="row wrap" style={{ marginBottom: 14 }}>
        <button className="btn small" disabled={busy || s.state === 'ready'} onClick={() => void run(() => el.updateCheck())} data-testid="update-check">
          <RefreshCw size={13} /> Kiểm tra bản mới
        </button>
        {s.state === 'available' && (
          <button className="btn primary small" onClick={() => void run(() => el.updateDownload())} data-testid="update-download">
            <Download size={13} /> {s.canInstall ? 'Tải bản mới' : 'Mở trang tải'}
          </button>
        )}
        {s.state === 'ready' && (
          <button className="btn primary small" onClick={() => void el.updateInstall()} data-testid="update-install">
            Cài đặt và khởi động lại
          </button>
        )}
      </div>
    </section>
  );
}
