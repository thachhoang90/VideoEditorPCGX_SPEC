// 2.4 C — "Font của tôi": the fonts the user imported, shown at the top of the
// "Đồ họa" tab (stage B put the import button at the end of the font list,
// where users did not find it). Import, preview, remove.
import { useEffect, useRef } from 'react';
import { Type, Upload, X } from 'lucide-react';
import { FontImportError, importUserFont, loadUserFonts, PREVIEW_SENTENCE, removeUserFont, useFonts, type UserFont } from '../fonts/library';
import { toast } from '../state/store';

/** Import a font file with the usual messages; resolves to the font or null. */
export async function importFontWithToast(f: File): Promise<UserFont | null> {
  try {
    const font = await importUserFont(f);
    toast('success', `Đã nhập font "${font.family}". Xem câu mẫu tiếng Việt: font nhập không được kiểm tra dấu tự động.`, undefined, 9000);
    return font;
  } catch (e) {
    toast('error', e instanceof FontImportError ? e.message : `Không nhập được font: ${(e as Error).message}`);
    return null;
  }
}

/** Hidden file input + button opening it. */
export function FontImportButton({ testId, onFont, label = 'Nhập font (.ttf, .otf, .woff2)…' }: { testId: string; onFont?: (f: UserFont) => void; label?: string }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button className="btn small" onClick={() => ref.current?.click()} data-testid={testId}>
        <Upload size={13} /> {label}
      </button>
      <input
        ref={ref}
        type="file"
        accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2"
        style={{ display: 'none' }}
        data-testid={`${testId}-file`}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void importFontWithToast(f).then((font) => font && onFont?.(font));
        }}
      />
    </>
  );
}

export function MyFonts() {
  const user = useFonts((s) => s.user);
  useEffect(() => {
    void loadUserFonts();
  }, []);
  return (
    <div className="my-fonts" data-testid="my-fonts">
      <div className="row my-fonts-head">
        <span className="sub-title" style={{ margin: 0 }}>
          <Type size={13} /> Font của tôi {user.length > 0 && <span className="hint">({user.length})</span>}
        </span>
        <span className="grow" />
        <FontImportButton testId="myfonts-import" label="Nhập font…" />
      </div>
      {user.length === 0 ? (
        <p className="hint small" style={{ margin: '4px 0 0' }}>
          Nhập file .ttf, .otf hoặc .woff2. Font được giữ trên máy này và hiện trong mọi ô chọn font.
        </p>
      ) : (
        <ul className="my-fonts-list">
          {user.map((f, i) => (
            <li key={f.hash} data-testid={`myfont-${i}`}>
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="font-name">{f.family}</div>
                <div className="font-sample" style={{ fontFamily: `"${f.family}", sans-serif` }}>
                  {PREVIEW_SENTENCE}
                </div>
              </div>
              <button className="btn ghost icon tiny" title={`Xóa font "${f.family}" khỏi app`} onClick={() => void removeUserFont(f.hash)} data-testid={`myfont-del-${i}`}>
                <X size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
