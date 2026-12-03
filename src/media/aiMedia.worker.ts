/// <reference lib="webworker" />
// Media preparation for the AI flow: mono AAC audio (~64 kbps), a 360p proxy
// for "Phân tích sâu", and one thumbnail per scene for the no-speech branch.
import {
  AdtsOutputFormat,
  AudioSample,
  AudioSampleSource,
  BufferTarget,
  Conversion,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSampleSink,
  canEncodeAudio,
} from 'mediabunny';
import { registerAacEncoder } from '@mediabunny/aac-encoder';
import { u8ToBase64 } from '../core/bytes';
import { openInput, type SourceRef } from './source';
import { packPlanar, renderMix } from './audioMix';
import type { Clip } from '../core/types';
import { clipDuration } from '../core/timeline';

declare const self: DedicatedWorkerGlobalScope;

export type AiMediaIn =
  | { type: 'audio'; source: SourceRef }
  | { type: 'proxy'; source: SourceRef }
  | { type: 'sceneThumbs'; source: SourceRef; times: number[] }
  | { type: 'timelineAudio'; source: SourceRef; clips: Clip[] };

export type AiMediaOut =
  | { type: 'progress'; value: number }
  | { type: 'audio'; data: ArrayBuffer; mime: string }
  | { type: 'proxy'; data: ArrayBuffer; mime: string }
  | { type: 'sceneThumbs'; images: string[] }
  | { type: 'timelineAudio'; data: ArrayBuffer; mime: string; duration: number }
  | { type: 'error'; message: string };

function post(m: AiMediaOut, transfer: Transferable[] = []): void {
  self.postMessage(m, transfer);
}

let aacReady = false;
async function ensureAac(channels: number, sampleRate: number): Promise<void> {
  if (aacReady) return;
  if (!(await canEncodeAudio('aac', { numberOfChannels: channels, sampleRate, quality: new Quality({ bitrate: 64_000 }) }))) registerAacEncoder();
  aacReady = true;
}

self.onmessage = (e: MessageEvent<AiMediaIn>) => {
  handle(e.data).catch((err) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
};

async function handle(m: AiMediaIn): Promise<void> {
  const input = openInput(m.source);
  try {
    if (m.type === 'audio') {
      const a = await input.getPrimaryAudioTrack();
      if (!a) throw new Error('Video không có âm thanh');
      const sr = await a.getSampleRate();
      await ensureAac(1, sr);
      const output = new Output({ format: new AdtsOutputFormat(), target: new BufferTarget() });
      const conv = await Conversion.init({
        input,
        output,
        video: { discard: true },
        audio: { codec: 'aac', numberOfChannels: 1, quality: new Quality({ bitrate: 64_000 }), forceTranscode: true },
      });
      if (!conv.isValid) throw new Error('Không tách được âm thanh từ video');
      conv.onProgress = (p) => post({ type: 'progress', value: p });
      await conv.execute();
      const buf = output.target.buffer!;
      post({ type: 'audio', data: buf, mime: 'audio/aac' }, [buf]);
    } else if (m.type === 'proxy') {
      await ensureAac(1, 48000);
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
      const conv = await Conversion.init({
        input,
        output,
        video: { width: 640, height: 360, fit: 'contain', codec: 'avc', frameRate: 10, quality: new Quality({ bitrate: 450_000 }), forceTranscode: true },
        audio: { codec: 'aac', numberOfChannels: 1, quality: new Quality({ bitrate: 48_000 }), forceTranscode: true },
      });
      if (!conv.isValid) throw new Error('Không tạo được bản proxy 360p');
      conv.onProgress = (p) => post({ type: 'progress', value: p });
      await conv.execute();
      const buf = output.target.buffer!;
      post({ type: 'proxy', data: buf, mime: 'video/mp4' }, [buf]);
    } else if (m.type === 'timelineAudio') {
      // Speech of the edited timeline only (cheaper than sending the whole source).
      const a = await input.getPrimaryAudioTrack();
      if (!a) throw new Error('Video không có âm thanh');
      const sr = await a.getSampleRate();
      await ensureAac(1, sr);
      // the timeline's end (gaps included); detached audio may reach a little further
      const duration = m.clips.reduce((acc, c) => Math.max(acc, c.start + Math.max(0, c.audioOffset ?? 0) + clipDuration(c)), 0);
      const output = new Output({ format: new AdtsOutputFormat(), target: new BufferTarget() });
      const src = new AudioSampleSource({ codec: 'aac', quality: new Quality({ bitrate: 64_000 }) });
      output.addAudioTrack(src);
      await output.start();
      const clips = m.clips.map((c) => ({ ...c, volume: c.kind === 'image' ? 0 : 1 }));
      for await (const block of renderMix({ main: m.source, clips, mainMuted: false, music: [], musicMuted: true, outRate: sr, channels: 1, duration })) {
        const sample = new AudioSample({ data: packPlanar(block.planes), format: 'f32-planar', numberOfChannels: 1, sampleRate: sr, timestamp: block.start });
        await src.add(sample);
        sample.close();
        post({ type: 'progress', value: Math.min(1, block.start / Math.max(0.1, duration)) });
      }
      src.close();
      await output.finalize();
      const buf = output.target.buffer!;
      post({ type: 'timelineAudio', data: buf, mime: 'audio/aac', duration }, [buf]);
    } else if (m.type === 'sceneThumbs') {
      const v = await input.getPrimaryVideoTrack();
      if (!v) throw new Error('Không có track video');
      const sink = new VideoSampleSink(v);
      const c = new OffscreenCanvas(320, 180);
      const ctx = c.getContext('2d')!;
      const images: string[] = [];
      let i = 0;
      for await (const s of sink.samplesAtTimestamps(m.times)) {
        if (s) {
          s.draw(ctx, 0, 0, 320, 180);
          s.close();
        } else {
          ctx.fillStyle = '#000';
          ctx.fillRect(0, 0, 320, 180);
        }
        const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.7 });
        images.push(u8ToBase64(new Uint8Array(await blob.arrayBuffer())));
        i++;
        post({ type: 'progress', value: i / m.times.length });
      }
      post({ type: 'sceneThumbs', images });
    }
  } finally {
    input.dispose();
  }
}
