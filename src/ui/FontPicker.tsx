// 2.4 B — font picker: every bundled font (checked for Vietnamese) and the
// fonts the user imported, each shown in its own face with a Vietnamese
// sentence. "Nhập font…" adds a .ttf / .otf / .woff / .woff2 file.
import { useEffect, useRef, useState } from 'react';
import { ChevronDown, X } from 'lucide-react';
import { ensureDocumentFamily, loadUserFonts, pickerGroups, PREVIEW_SENTENCE, removeUserFont, useFonts, isKnownFamily } from '../fonts/library';
import { FontImportButton } from './MyFonts';

export function FontPicker({ value, onChange, testId, label = 'Font' }: { value: string; onChange: (family: string) => void; testId?: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const user = useFonts((s) => s.user);
  const boxRef = useRef<HTMLDivElement>(null);
  const groups = pickerGroups();

  useEffect(() => {
    void loadUserFonts().then(() => ensureDocumentFamily(value));
  }, [value]);

  useEffect(() => {
    if (!open) return;
    for (const g of groups) for (const f of g.families) void ensureDocumentFamily(f);
    boxRef.current?.querySelector('.font-menu')?.scrollIntoView({ block: 'nearest' });
    const close = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, user.length]);

  return (
    <div className="field font-picker" ref={boxRef}>
      <span className="field-label">{label}</span>
      <button className="btn font-picker-btn" onClick={() => setOpen(!open)} data-testid={testId} aria-expanded={open} style={{ fontFamily: `"${value}", "Be Vietnam Pro", sans-serif` }}>
        <span className="grow">{value}</span>
        {!isKnownFamily(value) && <span className="hint warn small"> (thiếu)</span>}
        <ChevronDown size={13} />
      </button>
      {open && (
        <div className="font-menu" role="listbox" data-testid="font-menu">
          <div className="font-menu-head">
            <FontImportButton
              testId="font-import"
              onFont={(f) => {
                onChange(f.family);
                setOpen(false);
              }}
            />
          </div>
          {groups.map((g) => (
            <div key={g.group}>
              <div className="font-group">{g.group}</div>
              {g.families.map((f) => {
                const mine = user.find((u) => u.family === f);
                return (
                  <div key={f} className={`font-item ${f === value ? 'on' : ''}`} role="option" aria-selected={f === value}>
                    <button
                      className="font-item-main"
                      onClick={() => {
                        onChange(f);
                        setOpen(false);
                      }}
                      data-testid={`font-${f}`}
                    >
                      <span className="font-name">{f}</span>
                      <span className="font-sample" style={{ fontFamily: `"${f}", sans-serif` }}>
                        {PREVIEW_SENTENCE}
                      </span>
                    </button>
                    {mine && (
                      <button className="btn ghost icon tiny" title={`Xóa font "${f}" khỏi app`} onClick={() => void removeUserFont(mine.hash)}>
                        <X size={12} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
