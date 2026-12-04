// Media library (audio, images, 2.4: secondary videos): import, list, drag to the timeline.
import { useRef, useState } from 'react';
import { Upload, Plus, Trash, Play, Square, Replace, AlertTriangle, Film, Layers } from 'lucide-react';
import { useEditor } from '../state/store';
import { usePlayback } from '../state/playback';
import { useAssets, AUDIO_ACCEPT, IMAGE_ACCEPT, VIDEO_ACCEPT } from '../media/assets';
import { ASSET_DND_TYPE, addAssetAtPlayhead, addOverlayAt, importAssets, insertImageOnMainTrack, relinkAssetWithFile, removeAssetFromProject } from '../state/assetActions';
import { formatBytes, formatDuration } from '../core/format';
import type { MediaAsset } from '../core/types';

const ACCEPT: Record<MediaAsset['kind'], string> = { audio: AUDIO_ACCEPT, image: IMAGE_ACCEPT, video: VIDEO_ACCEPT };

export function AssetLibrary({ kind }: { kind: 'audio' | 'image' | 'video' }) {
  const allAssets = useEditor((s) => s.doc.assets);
  const assets = allAssets.filter((a) => a.kind === kind);
  const rts = useAssets((s) => s.map);
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const isAudio = kind === 'audio';
  const isVideo = kind === 'video';

  const preview = (a: MediaAsset) => {
    audioRef.current?.pause();
    if (playing === a.id) {
      setPlaying(null);
      return;
    }
    const url = rts[a.id]?.url;
    if (!url) return;
    const el = new Audio(url);
    el.onended = () => setPlaying(null);
    void el.play();
    audioRef.current = el;
    setPlaying(a.id);
  };

  return (
    <div data-testid={`library-${kind}`}>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept={ACCEPT[kind]}
        style={{ display: 'none' }}
        data-testid={`${kind}-input`}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) void importAssets(files);
          e.target.value = '';
        }}
      />
      <div
        className={`dropzone ${over ? 'over' : ''}`}
        onClick={() => inputRef.current?.click()}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            e.preventDefault();
            setOver(true);
          }
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOver(false);
          const files = Array.from(e.dataTransfer.files ?? []);
          if (files.length) void importAssets(files);
        }}
      >
        <Upload size={18} />
        <div style={{ fontWeight: 600, marginTop: 4 }}>{isAudio ? 'Tải âm thanh lên' : isVideo ? 'Thêm video phụ' : 'Tải ảnh lên'}</div>
        <div className="hint">{isAudio ? 'MP3, WAV, M4A/AAC, OGG/Opus, FLAC' : isVideo ? 'Quay màn hình, B-roll: MP4, MOV, WebM (HEVC: app desktop tạo bản proxy)' : 'PNG, JPG, WebP, GIF, SVG (logo, hình minh họa)'}</div>
      </div>
      {assets.length > 0 && (
        <div className="hint" style={{ margin: '8px 0 4px' }}>
          Kéo xuống timeline
          {isAudio ? ' (thả vào làn Âm thanh gốc để thay thế, làn Âm thanh thêm để trộn chung)' : isVideo ? ' (làn Video phủ: nằm trên hình chính, có khung, bo góc, keyframe)' : ' (thả vào làn Video để chèn giữa video, làn Video phủ để có khung và keyframe, làn Ảnh để phủ lên hình)'} hoặc bấm "+".
        </div>
      )}
      <div className={isAudio ? 'asset-list' : 'asset-grid'}>
        {assets.map((a) => {
          const rt = rts[a.id];
          const bad = rt && (rt.status === 'missing' || rt.status === 'error');
          return (
            <div
              key={a.id}
              className={`asset ${bad ? 'missing' : ''}`}
              draggable={!bad}
              onDragStart={(e) => {
                e.dataTransfer.setData(ASSET_DND_TYPE, JSON.stringify({ id: a.id, kind: a.kind }));
                e.dataTransfer.effectAllowed = 'copy';
              }}
              data-testid="asset"
              title={a.name}
            >
              {isAudio ? (
                <button className="btn ghost icon tiny" disabled={!rt?.url} onClick={() => preview(a)} title="Nghe thử">
                  {playing === a.id ? <Square size={12} /> : <Play size={12} />}
                </button>
              ) : isVideo ? (
                <div className="asset-thumb video">{rt?.thumb ? <img src={rt.thumb} alt="" draggable={false} /> : bad ? <AlertTriangle size={16} /> : <Film size={16} />}</div>
              ) : (
                <div className="asset-thumb">{rt?.url ? <img src={rt.url} alt="" draggable={false} /> : <AlertTriangle size={16} />}</div>
              )}
              <div className="asset-info">
                <div className="asset-name">{a.name}</div>
                <div className="hint">
                  {bad
                    ? rt.status === 'missing'
                      ? 'Thiếu file — chọn lại'
                      : rt.error
                    : isAudio
                      ? `${formatDuration(a.duration ?? 0)} · ${formatBytes(a.size)}`
                      : isVideo
                        ? `${a.width}×${a.height} · ${formatDuration(a.duration ?? 0)}${a.hasAudio ? '' : ' · không tiếng'}${rt?.proxy ? ' · proxy H.264' : ''}`
                        : `${a.width}×${a.height} · ${formatBytes(a.size)}`}
                </div>
              </div>
              <div className="asset-actions">
                {bad ? (
                  <RelinkButton asset={a} />
                ) : (
                  <>
                    <button className="btn ghost icon tiny" onClick={() => addAssetAtPlayhead(a.id)} title={isVideo ? 'Thêm vào làn Video phủ tại kim phát' : 'Thêm vào timeline tại kim phát'} data-testid="asset-add">
                      <Plus size={13} />
                    </button>
                    {isAudio && (
                      <button className="btn ghost icon tiny" onClick={() => addAssetAtPlayhead(a.id, true)} title="Thay âm thanh gốc (tắt tiếng gốc, thêm âm thanh này)" data-testid="asset-replace">
                        <Replace size={13} />
                      </button>
                    )}
                    {kind === 'image' && (
                      <button className="btn ghost icon tiny" onClick={() => addOverlayAt(a, usePlayback.getState().time)} title="Thêm vào làn Video phủ (khung điện thoại / cửa sổ, keyframe)" data-testid="asset-add-overlay">
                        <Layers size={13} />
                      </button>
                    )}
                    {kind === 'image' && (
                      <button
                        className="btn ghost icon tiny"
                        onClick={() => insertImageOnMainTrack(a, usePlayback.getState().time)}
                        title="Chèn vào làn video tại kim phát (ảnh thành một đoạn giữa video)"
                        data-testid="asset-insert-main"
                      >
                        <Film size={13} />
                      </button>
                    )}
                  </>
                )}
                <button className="btn ghost icon tiny" onClick={() => removeAssetFromProject(a.id)} title="Xóa khỏi thư viện">
                  <Trash size={13} />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function RelinkButton({ asset }: { asset: MediaAsset }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={ref}
        type="file"
        accept={ACCEPT[asset.kind]}
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void relinkAssetWithFile(asset, f);
          e.target.value = '';
        }}
      />
      <button className="btn tiny" onClick={() => ref.current?.click()}>
        Chọn lại
      </button>
    </>
  );
}
