/// <reference lib="webworker" />
// 2.3.8: audio level of the source at 100 values per second (RMS in dB), so
// "AI edit Video" can move each cut to the quietest point instead of trusting
// the word timings alone. Nothing leaves the computer.
import { AudioSampleSink } from 'mediabunny';
import { AudioAccumulator } from '../core/audioAnalysis';
import { openInput, type SourceRef } from './source';

export interface EnergyJob {
  source: SourceRef;
  duration: number;
  rate: number;
}

export type EnergyOut = { type: 'progress'; value: number } | { type: 'done'; rate: number; energy: Uint8Array } | { type: 'error'; message: string };

declare const self: DedicatedWorkerGlobalScope;

self.onmessage = (e: MessageEvent<{ type: 'start'; job: EnergyJob }>) => {
  if (e.data?.type === 'start') run(e.data.job).catch((err) => self.postMessage({ type: 'error', message: err instanceof Error ? err.message : String(err) } satisfies EnergyOut));
};

async function run(job: EnergyJob): Promise<void> {
  const input = openInput(job.source);
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) throw new Error('Video không có âm thanh');
    const acc = new AudioAccumulator(job.rate);
    const sink = new AudioSampleSink(track);
    let lastP = 0;
    for await (const s of sink.samples()) {
      try {
        const n = s.numberOfFrames;
        const ch = s.numberOfChannels;
        const mono = new Float32Array(n);
        const plane = new Float32Array(n);
        for (let c = 0; c < ch; c++) {
          s.copyTo(plane, { planeIndex: c, format: 'f32-planar' });
          for (let i = 0; i < n; i++) mono[i] += plane[i] / ch;
        }
        acc.push(mono, s.sampleRate, s.timestamp);
        const p = s.timestamp / Math.max(0.001, job.duration);
        if (p - lastP > 0.02) {
          lastP = p;
          self.postMessage({ type: 'progress', value: Math.min(1, p) } satisfies EnergyOut);
        }
      } finally {
        s.close();
      }
    }
    const { energy } = acc.finish(job.duration);
    self.postMessage({ type: 'done', rate: job.rate, energy } satisfies EnergyOut, [energy.buffer]);
  } finally {
    input.dispose();
  }
}
