// Tab "AI edit Video" (2.3.8): "Tối ưu video có thoại bằng AI", its options,
// smoothing of the jump cuts, the two outline windows (cut script, subtitles
// after the cut) and the cut log. 2.4.x: by default in two steps with a
// review in between (Bước 1 đề xuất → Kịch bản duyệt → Bước 2 cắt); "Cắt
// luôn, không duyệt" keeps the one-step way.
import { useState } from 'react';
import { AudioLines, ListChecks, Wand2, FileText, Captions, Blend, ClipboardCheck, SearchCheck } from 'lucide-react';
import { useEditor, setDialog } from '../state/store';
import { useSettings } from '../storage/settings';
import { applySmoothing, CLEANUP_TASK, cleanupOptions, runSpeechCleanup, sourceToTimeline, summarize } from '../state/cleanupActions';
import { openReview, runReviewStep1, scanTimeline } from '../state/reviewActions';
import { openCutText } from '../state/cutEditActions';
import { jumpCutCount, REASON_LABEL, SMOOTH_LABEL } from '../core/speechCleanup';
import { formatTime } from '../core/format';
import { mainClips } from '../core/timeline';
import { items } from '../core/tracks';
import { mockMode } from '../ai/mock';
import { engine } from '../media/player';
import { hideTip, showTip } from './tooltip';
import { InfoButton } from './InfoButton';
import { LearnedStyleSection } from './LearnedStyle';
import { GraphicsDirector } from './GraphicsDirector';
import type { ShortSettings, SmoothKind } from '../core/types';

export function CleanupPanel() {
  const ready = useEditor((s) => s.sourceStatus === 'ready' && !!s.doc.source?.hasAudio);
  const busy = useEditor((s) => s.tasks.some((t) => t.label === CLEANUP_TASK));
  const log = useEditor((s) => s.doc.cleanupLog);
  const doc = useEditor((s) => s.doc);
  const draft = useEditor((s) => s.review);
  const hasWords = useEditor((s) => !!s.transcript?.words.length);
  const keys = useSettings((s) => s.keys);
  const opts = cleanupOptions(doc);
  const cuts = jumpCutCount(mainClips(doc));
  const nSubs = items(doc, 'subtitle').length;
  const [smooth, setSmooth] = useState<SmoothKind>(opts.smooth);
  const [dur, setDur] = useState(opts.smoothDur);
  const noKey = !mockMode() && !keys.elevenlabs && !keys.gemini;
  const setOpt = (patch: NonNullable<ShortSettings['cleanup']>) =>
    useEditor.getState().commit('Đổi tùy chọn tối ưu', (d) => ({ ...d, short: { ...d.short, cleanup: { ...(d.short.cleanup ?? {}), ...patch } } }));
  const hint = noKey ? 'Cần API key ElevenLabs và Gemini (Cài đặt).' : !ready ? 'Nạp video có tiếng nói trước.' : '';
  const num = (v: number) => String(v).replace('.', ',');
  const off = !ready || busy || noKey;
  const tipProps = { onMouseMove: (e: React.MouseEvent) => hint && showTip(e, hint), onMouseLeave: hideTip, onClick: () => noKey && setDialog('settings', true) };
  return (
    <div className="section cleanup-box">
      <h3>
        <Wand2 size={14} /> AI edit Video
      </h3>
      <p className="hint" style={{ marginTop: 0 }}>
        Tự cắt khoảng lặng, tiếng đệm (à, ừ, ừm), lặp từ, nói vấp, câu nói lại và lời hậu trường; đặt điểm cắt vào chỗ lặng nhất; làm mượt các điểm cắt.
      </p>
      <div className="cleanup-mode" role="radiogroup" aria-label="Cách làm">
        <label>
          <input type="radio" name="cleanup-mode" checked={opts.review} onChange={() => setOpt({ review: true })} data-testid="cleanup-mode-review" />
          <span>
            <b>Có duyệt (2 bước)</b>: AI đề xuất thành Kịch bản duyệt, bạn sửa rồi mới cắt.
          </span>
        </label>
        <label>
          <input type="radio" name="cleanup-mode" checked={!opts.review} onChange={() => setOpt({ review: false })} data-testid="cleanup-mode-direct" />
          <span>Cắt luôn, không duyệt.</span>
        </label>
      </div>
      {opts.review ? (
        <div className="review-steps">
          <div className="row disabled-wrap" {...tipProps}>
            <button className="btn big cleanup" disabled={off} onClick={() => void runReviewStep1()} data-testid="review-step1" style={!ready || noKey ? { pointerEvents: 'none' } : undefined}>
              <span className="step-no">1</span> <AudioLines size={16} /> Bước 1: Chép lời + AI đề xuất
            </button>
          </div>
          <button className="btn big" disabled={!draft || busy} onClick={openReview} data-testid="review-step2" title={draft ? 'Mở Kịch bản duyệt: sửa, rà từ đệm, rồi cắt' : 'Chạy Bước 1 trước'}>
            <span className="step-no">2</span> <ClipboardCheck size={16} /> Bước 2: Duyệt và cắt
          </button>
          {draft && (
            <div className="review-draft" data-testid="review-draft">
              Kịch bản duyệt lúc {new Date(draft.createdAt).toLocaleString('vi-VN')}: {draft.cuts.length} chỗ đề xuất cắt
              {draft.voice.length ? `, ${draft.voice.length} chỗ tiếng không có chữ` : ''}
              {draft.appliedAt ? ' · đã cắt' : draft.text !== draft.original ? ' · đang sửa' : ' · chưa duyệt'}.
            </div>
          )}
        </div>
      ) : (
        <div className="row disabled-wrap" {...tipProps}>
          <button className="btn big cleanup" disabled={off} onClick={() => void runSpeechCleanup()} data-testid="cleanup-run" style={!ready || noKey ? { pointerEvents: 'none' } : undefined}>
            <AudioLines size={16} /> Tối ưu video có thoại bằng AI (cắt luôn)
          </button>
        </div>
      )}
      <details className="advanced">
        <summary>Tùy chọn tối ưu</summary>
        <label className="row wrap" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.silence} onChange={(e) => setOpt({ silence: e.target.checked })} /> Cắt khoảng lặng dài hơn
          <input type="number" min={0.3} max={5} step={0.1} style={{ width: 54, height: 24 }} defaultValue={opts.maxPause} key={`mp${opts.maxPause}`} onBlur={(e) => setOpt({ maxPause: Math.min(5, Math.max(0.3, Number(e.target.value) || 0.6)) })} data-testid="cleanup-maxpause" /> giây
        </label>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.fillers} onChange={(e) => setOpt({ fillers: e.target.checked })} /> Cắt tiếng đệm à, ừ, ừm, ờ
        </label>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.repeats} onChange={(e) => setOpt({ repeats: e.target.checked })} /> Cắt lặp từ, nói vấp
        </label>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.retakes} onChange={(e) => setOpt({ retakes: e.target.checked })} /> Câu nói lại: giữ lần nói sau cùng
        </label>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.offscript} onChange={(e) => setOpt({ offscript: e.target.checked })} data-testid="cleanup-offscript" /> Cắt lời hậu trường, trao đổi kịch bản (Gemini)
        </label>
        <label className="row" style={{ marginBottom: 4 }}>
          <input type="checkbox" checked={opts.regenSubs} onChange={(e) => setOpt({ regenSubs: e.target.checked })} data-testid="cleanup-regen-subs" /> Tạo lại phụ đề theo lời sau cắt
        </label>
        <label className="row wrap" style={{ marginBottom: 4 }}>
          Tìm tiếng nói không có chữ dài từ
          <input type="number" min={0.05} max={1} step={0.05} style={{ width: 54, height: 24 }} defaultValue={opts.voiceMin} key={`vm${opts.voiceMin}`} onBlur={(e) => setOpt({ voiceMin: Math.min(1, Math.max(0.05, Number(e.target.value) || 0.15)) })} data-testid="cleanup-voicemin" /> giây
        </label>
        <label className="row wrap" style={{ marginBottom: 4 }}>
          Không cắt khoảng lặng ngắn hơn
          <input type="number" min={0.1} max={2} step={0.05} style={{ width: 54, height: 24 }} defaultValue={opts.minCut} key={`mc${opts.minCut}`} onBlur={(e) => setOpt({ minCut: Math.min(2, Math.max(0.1, Number(e.target.value) || 0.3)) })} data-testid="cleanup-mincut" /> giây
        </label>
        <p className="hint" style={{ marginBottom: 0 }}>
          Giữ {num(opts.pad)} giây quanh lời nói khi cắt khoảng lặng cho tự nhiên. Điểm cắt được dời vào chỗ âm thanh lặng nhất gần đó, không cắt vào giữa từ. Có thể Hoàn tác (Ctrl+Z) sau khi cắt. Tiếng nói không có chữ (thường là ừm, ờ mà bản chép lời bỏ sót) được tìm theo mức âm thanh.
        </p>
      </details>
      <LearnedStyleSection where="edit" />
      <GraphicsDirector />

      <div className="field smooth-box">
        <span className="field-label row">
          <Blend size={13} /> Làm mượt điểm cắt (jump cut)
          <InfoButton title="Làm mượt điểm cắt" testId="smooth-info">
            <p>
              Khi cắt bỏ chỗ nói vấp trong cùng một cảnh quay, người nói ở hai bên điểm cắt đứng hơi lệch nhau nên hình bị <b>giật</b> (jump cut). App có ba cách xử lý:
            </p>
            <ul>
              <li>
                <b>Morph cut – nội suy chuyển động</b>: app đo chuyển động giữa khung cuối của đoạn trước và khung đầu của đoạn sau (optical flow), rồi trong khoảng 0,2–0,3 giây đầu đoạn sau, uốn (warp) hai khung về phía nhau và hòa
                trộn, nên đầu và vai người nói trượt mượt về vị trí mới thay vì nhảy. Giống "Morph Cut" của Premiere, hợp nhất với video một người nói, máy quay đứng yên. Nếu hai khung khác cảnh hẳn (đổi góc máy), app tự chuyển sang hòa trộn.
              </li>
              <li>
                <b>Hòa trộn nhanh</b>: khung cũ mờ dần vào khung mới (cross-dissolve). Đơn giản, chắc chắn, nhưng có thể thấy bóng mờ hai lớp trong tích tắc.
              </li>
              <li>
                <b>Đổi cỡ khung xen kẽ</b>: đoạn sau mỗi điểm cắt được phóng to 112 % rồi trở lại 100 %, kiểu "zoom cut" của YouTuber: người xem hiểu đó là đổi cỡ cảnh có chủ ý nên không thấy giật.
              </li>
            </ul>
            <p style={{ marginBottom: 0 }}>Chuyển cảnh nằm trong đầu đoạn sau, không làm đổi thời lượng hay lệch tiếng. Xem trước và file xuất dùng cùng cách vẽ.</p>
          </InfoButton>
        </span>
        <select value={smooth} onChange={(e) => setSmooth(e.target.value as SmoothKind)} data-testid="smooth-kind">
          {(Object.keys(SMOOTH_LABEL) as SmoothKind[]).map((k) => (
            <option key={k} value={k}>
              {SMOOTH_LABEL[k]}
            </option>
          ))}
        </select>
        <div className="row wrap" style={{ marginTop: 6 }}>
          {(smooth === 'morph' || smooth === 'dissolve') && (
            <label className="row small">
              Dài
              <input type="number" min={0.1} max={0.8} step={0.02} style={{ width: 58, height: 24 }} value={dur} onChange={(e) => setDur(Math.min(0.8, Math.max(0.1, Number(e.target.value) || 0.24)))} data-testid="smooth-dur" />
              giây
            </label>
          )}
          <span className="grow" />
          <button className="btn small smooth-apply" onClick={() => applySmoothing(smooth, dur)} disabled={!cuts && smooth !== 'none'} data-testid="smooth-apply" title="Áp dụng cho mọi điểm cắt giữa hai đoạn video liền nhau">
            Áp dụng cho {cuts} điểm cắt
          </button>
        </div>
        <span className="hint">Lần tối ưu tiếp theo cũng dùng cách này.</span>
      </div>

      {(log || nSubs > 0) && (
        <div className="row wrap cut-tools">
          <button className="btn" onClick={() => openCutText('script')} disabled={!log} data-testid="open-script" title={log ? 'Xem / sửa kịch bản cắt, áp dụng lại vào video' : 'Chạy Tối ưu video có thoại trước'}>
            <FileText size={14} /> Tóm tắt kịch bản cắt
          </button>
          <button className="btn" onClick={() => openCutText('srt')} disabled={!nSubs} data-testid="open-srt" title="Xem / sửa toàn bộ phụ đề của bản cắt">
            <Captions size={14} /> Phụ đề sau cắt
          </button>
          {log && hasWords && (
            <button className="btn" onClick={() => void scanTimeline()} disabled={busy} data-testid="scan-timeline" title="Tìm từ đệm và tiếng nói không có chữ còn trên timeline sau khi cắt">
              <SearchCheck size={14} /> Rà từ đệm còn sót
            </button>
          )}
        </div>
      )}

      {log && (
        <div className="cleanup-log" data-testid="cleanup-log">
          <div className="row small" style={{ marginBottom: 4 }}>
            <ListChecks size={13} />
            <b>Nhật ký tối ưu</b>
            <span className="grow" />
            <span className="muted">{new Date(log.at).toLocaleString('vi-VN')}</span>
          </div>
          <div className="small" style={{ marginBottom: 6 }} data-testid="cleanup-summary">
            Đã cắt {log.cuts.length} đoạn, bớt {log.removed.toFixed(1).replace('.', ',')} giây: {summarize(log.cuts)}. Nguồn: {log.source}.
            {log.smooth && log.smooth.kind !== 'none' ? ` Làm mượt: ${SMOOTH_LABEL[log.smooth.kind].split(' (')[0].toLowerCase()}.` : ''}
          </div>
          <div className="cleanup-rows">
            {log.cuts.map((c, i) => (
              <button
                key={i}
                className={`cleanup-row r-${c.reason}`}
                data-testid="cleanup-row"
                data-reason={c.reason}
                title="Bấm để nhảy tới chỗ đã cắt"
                onClick={() => {
                  const t = sourceToTimeline(useEditor.getState().doc, c.end);
                  if (t !== null) engine.seek(t);
                }}
              >
                <span className="t">
                  {formatTime(c.start)}–{formatTime(c.end)}
                </span>
                <span className="tag">{REASON_LABEL[c.reason]}</span>
                <span className="d">{(c.end - c.start).toFixed(1).replace('.', ',')}s</span>
                {c.text && <span className="txt">“{c.text}”</span>}
                {c.by === 'gemini' && <span className="by">AI</span>}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
