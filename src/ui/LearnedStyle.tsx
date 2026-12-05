// 2.4 E (việc 0): "AI học phong cách" inside the tabs AI short video and AI
// edit Video. A collapsible section: the style chosen for the project, learn a
// new one / open a saved .style.json, and the parts to apply by themselves
// after the tab's AI button. No "Nhịp cắt": every talk is different, so cutting
// at the shot length of the reference would stop a sentence half-way.
import { useRef } from 'react';
import { GraduationCap, FolderOpen, Wand2, X } from 'lucide-react';
import { useEditor } from '../state/store';
import { openStyleLearn } from '../state/styleActions';
import { applyLearnedStyleNow, clearLearnedStyle, openStyleFileForProject, pendingStyleParts, setStyleAuto } from '../state/learnedStyleActions';
import { STYLE_AUTO_KEYS, STYLE_AUTO_LABEL, styleAvailability } from '../core/styleApply';
import { mainClips } from '../core/timeline';
import { LearnedKitBox } from './LearnedKitBox';

const AFTER: Record<'short' | 'edit', string> = {
  short: 'Chuyển Short bằng AI',
  edit: 'Tối ưu video có thoại bằng AI',
};

/** The parts to apply (shared by the tabs and the result of the learning window). */
export function LearnedStyleOptions({ testPrefix }: { testPrefix: string }) {
  const ls = useEditor((s) => s.doc.learnedStyle);
  const assets = useEditor((s) => s.doc.assets);
  if (!ls) return null;
  const avail = styleAvailability(ls.formula, { images: assets.filter((a) => a.kind === 'image'), audios: assets.filter((a) => a.kind === 'audio') });
  return (
    <div className="style-auto-grid">
      {STYLE_AUTO_KEYS.map((k) => (
        <label key={k} className={`row small ${avail[k].ok ? '' : 'muted'}`} title={avail[k].note}>
          <input type="checkbox" disabled={!avail[k].ok} checked={ls.auto[k] && avail[k].ok} onChange={(e) => setStyleAuto(k, e.target.checked)} data-testid={`${testPrefix}-${k}`} />
          <b>{STYLE_AUTO_LABEL[k]}</b>
          <span className="muted">— {avail[k].note}</span>
        </label>
      ))}
    </div>
  );
}

export function LearnedStyleSection({ where }: { where: 'short' | 'edit' }) {
  const ls = useEditor((s) => s.doc.learnedStyle);
  const doc = useEditor((s) => s.doc);
  const hasVideo = !!doc.source && mainClips(doc).length > 0;
  const parts = pendingStyleParts(doc);
  const fileRef = useRef<HTMLInputElement>(null);
  return (
    <details className="advanced learned-style" data-testid={`style-section-${where}`}>
      <summary>
        <GraduationCap size={13} /> AI học phong cách
        {ls && (
          <span className="style-tag" title={`Đang dùng phong cách "${ls.formula.name}"`} data-testid={`style-name-${where}`}>
            {ls.formula.name}
          </span>
        )}
      </summary>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        data-testid={`style-file-${where}`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void openStyleFileForProject(f);
        }}
      />
      <p className="hint" style={{ marginTop: 0 }}>
        Học phong cách dựng từ một video mẫu (link YouTube hoặc file trên máy), hoặc mở công thức <b>.style.json</b> đã lưu. Tích các mục bên dưới: khi bấm <b>{AFTER[where]}</b>, app tự áp dụng hiệu ứng, chuyển cảnh, kiểu phụ đề… của phong cách đó lên video vừa dựng.
      </p>
      <div className="row wrap" style={{ marginBottom: 6 }}>
        <button className="btn small" onClick={openStyleLearn} data-testid={`style-learn-${where}`}>
          <GraduationCap size={13} /> Học từ video mẫu…
        </button>
        <button className="btn small ghost" onClick={() => fileRef.current?.click()} data-testid={`style-open-${where}`}>
          <FolderOpen size={13} /> Mở công thức đã lưu…
        </button>
        {ls && (
          <button className="btn small ghost" onClick={clearLearnedStyle} title="Bỏ phong cách này: các nút AI không áp dụng gì thêm" data-testid={`style-clear-${where}`}>
            <X size={13} /> Bỏ
          </button>
        )}
      </div>
      {!ls ? (
        <p className="hint" style={{ marginBottom: 0 }}>
          Chưa chọn phong cách nào.
        </p>
      ) : (
        <>
          <LearnedKitBox testPrefix={`style-${where}`} />
          <LearnedStyleOptions testPrefix={`style-auto-${where}`} />
          <p className="hint" data-testid={`style-plan-${where}`}>
            {parts.length ? `Sau khi bấm "${AFTER[where]}": ${parts.join(', ').toLowerCase()}.` : 'Chưa tích mục nào: nút AI chỉ dựng, không áp dụng phong cách.'} Không cắt theo nhịp của video mẫu (mỗi video lời nói khác nhau nên dễ cắt khi chưa nói hết câu).
          </p>
          <div className="row">
            <span className="grow" />
            <button className="btn small" disabled={!hasVideo || !parts.length} onClick={applyLearnedStyleNow} title={hasVideo ? 'Áp dụng các mục đã tích lên các đoạn đang có trên timeline (Hoàn tác được)' : 'Nạp video trước'} data-testid={`style-apply-now-${where}`}>
              <Wand2 size={13} /> Áp dụng ngay vào video đang dựng
            </button>
          </div>
        </>
      )}
    </details>
  );
}
