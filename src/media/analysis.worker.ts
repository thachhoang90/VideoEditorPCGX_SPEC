/// <reference lib="webworker" />
// Background analysis: thumbnails, waveform, scene cuts, silences and subject
// tracking (MediaPipe face/person + motion). Runs entirely offline.
import { AudioSampleSink, VideoSampleSink } from 'mediabunny';
import { ANALYSIS } from '../config/app';
import { AudioAccumulator, detectSilences, estimateSpeech, meanEnergy } from '../core/audioAnalysis';
import { u8ToBase64 } from '../core/bytes';
import { baseCropSize } from '../core/crop';
import { chooseSubjects, pathToKeyframes, smoothPath, wideIntervals, type Box, type RawTrackSample } from '../core/reframe';
import { annotateScenes, detectCuts, frameDistance, motionBetween, rgbHistogram, scenesFromCuts, toGray, toHsv, type SceneSample } from '../core/vision';
import { openInput } from './source';
import type { AnalysisJob, AnalysisOut, AnalysisStats } from './analysisTypes';
import type { AudioAnalysis } from '../core/types';

declare const self: DedicatedWorkerGlobalScope;

function post(msg: AnalysisOut): void {
  self.postMessage(msg);
}

self.onmessage = (e: MessageEvent<{ type: 'start'; job: AnalysisJob }>) => {
  if (e.data?.type === 'start') {
    run(e.data.job).catch((err) => post({ type: 'error', message: err instanceof Error ? err.message : String(err) }));
  }
};

// ---------------- MediaPipe ----------------

interface Detectors {
  face: { detect: (img: TexImageSource) => { detections: Array<{ boundingBox?: { originX: number; originY: number; width: number; height: number }; categories: Array<{ score: number; categoryName?: string }> }> } } | null;
  person: { detect: (img: TexImageSource) => { detections: Array<{ boundingBox?: { originX: number; originY: number; width: number; height: number }; categories: Array<{ score: number; categoryName?: string }> }> } } | null;
  label: string;
}

async function loadDetectors(baseUrl: string): Promise<Detectors> {
  const root = new URL(baseUrl, self.location.href).href.replace(/\/?$/, '/');
  const { FaceDetector, ObjectDetector } = await import('@mediapipe/tasks-vision');
  // The ES-module wasm loader registers its factory only once per module
  // instance, so every task gets its own loader URL (query string).
  let n = 0;
  const fileset = () => ({
    wasmLoaderPath: `${root}mediapipe/vision_wasm_module_internal.js?task=${++n}`,
    wasmBinaryPath: `${root}mediapipe/vision_wasm_module_internal.wasm`,
  });
  // CPU (XNNPACK) first: predictable in workers on every machine; GPU as fallback.
  const tryCreate = async <T>(fn: (delegate: 'GPU' | 'CPU') => Promise<T>): Promise<{ v: T; d: string } | null> => {
    for (const d of ['CPU', 'GPU'] as const) {
      try {
        return { v: await fn(d), d };
      } catch {
        /* try next delegate */
      }
    }
    return null;
  };
  const face = await tryCreate((delegate) =>
    FaceDetector.createFromOptions(fileset(), {
      baseOptions: { modelAssetPath: `${root}models/blaze_face_full_range.tflite`, delegate },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.5,
    }),
  );
  const person = await tryCreate((delegate) =>
    ObjectDetector.createFromOptions(fileset(), {
      baseOptions: { modelAssetPath: `${root}models/efficientdet_lite0.tflite`, delegate },
      runningMode: 'IMAGE',
      scoreThreshold: 0.4,
      maxResults: 5,
      categoryAllowlist: ['person'],
    }),
  );
  return {
    face: face?.v ?? null,
    person: person?.v ?? null,
    label: `mặt: ${face ? face.d : 'không tải được'}, người: ${person ? person.d : 'không tải được'}`,
  };
}

function toBoxes(res: ReturnType<NonNullable<Detectors['face']>['detect']>, w: number, h: number): Box[] {
  const out: Box[] = [];
  for (const d of res.detections) {
    const b = d.boundingBox;
    if (!b) continue;
    out.push({
      x: (b.originX + b.width / 2) / w,
      y: (b.originY + b.height / 2) / h,
      w: b.width / w,
      h: b.height / h,
      score: d.categories[0]?.score ?? 0,
    });
  }
  return out;
}

// ---------------- main ----------------

async function run(job: AnalysisJob): Promise<void> {
  const t0 = performance.now();
  const stats: AnalysisStats = {
    frames: 0,
    sceneSamples: 0,
    trackSamples: 0,
    faceSamples: 0,
    personSamples: 0,
    motionSamples: 0,
    audioSeconds: 0,
    videoSeconds: 0,
    detector: '',
  };
  const input = openInput(job.source);
  const duration = Math.max(0.001, job.limit ? Math.min(job.duration, job.limit) : job.duration);
  const audioShare = job.hasAudio && !job.skipAudio ? 0.12 : 0;

  // ---------- audio ----------
  let audio: AudioAnalysis | null = null;
  let energyArr: Uint8Array | null = null;
  // 2.3.8: the sound may come from its own file (YouTube picture and sound downloaded apart)
  const audioInput = job.audioSource ? openInput(job.audioSource) : null;
  const aTrack = job.hasAudio ? await (audioInput ?? input).getPrimaryAudioTrack() : null;
  if (aTrack && !job.skipAudio) {
    const ta = performance.now();
    post({ type: 'progress', value: 0, stage: 'Đang phân tích âm thanh…' });
    const acc = new AudioAccumulator(ANALYSIS.audioRate);
    const sink = new AudioSampleSink(aTrack);
    let lastP = 0;
    for await (const s of job.limit ? sink.samples(0, duration) : sink.samples()) {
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
        const p = s.timestamp / duration;
        if (p - lastP > 0.02) {
          lastP = p;
          post({ type: 'progress', value: p * audioShare, stage: 'Đang phân tích âm thanh…' });
        }
      } finally {
        s.close();
      }
    }
    const { peaks, energy } = acc.finish(duration);
    energyArr = energy;
    const silences = detectSilences(energy, ANALYSIS.audioRate);
    const speech = estimateSpeech(energy, ANALYSIS.audioRate);
    audio = {
      rate: ANALYSIS.audioRate,
      peaks: u8ToBase64(peaks),
      energy: u8ToBase64(energy),
      silences,
      speechLikely: speech.speechLikely,
      speechRatio: speech.ratio,
    };
    post({ type: 'audio', audio });
    stats.audioSeconds = (performance.now() - ta) / 1000;
  }

  // ---------- video ----------
  const tv = performance.now();
  const vTrack = await input.getPrimaryVideoTrack();
  if (!vTrack) throw new Error('Không có track video');
  post({ type: 'progress', value: audioShare, stage: 'Đang tải mô hình nhận diện…' });
  let det: Detectors = { face: null, person: null, label: 'không có' };
  try {
    det = await loadDetectors(job.baseUrl);
  } catch (e) {
    post({ type: 'warning', message: `Không tải được MediaPipe, chỉ dùng vùng chuyển động: ${(e as Error).message}` });
  }
  stats.detector = det.label;

  const CW = ANALYSIS.canvasW;
  const CH = ANALYSIS.canvasH;
  const small = new OffscreenCanvas(CW, CH);
  const sctx = small.getContext('2d', { willReadFrequently: false })!;
  const detC = new OffscreenCanvas(ANALYSIS.detectW, ANALYSIS.detectH);
  const dctx = detC.getContext('2d')!;
  const thumbC = new OffscreenCanvas(ANALYSIS.thumbW, ANALYSIS.thumbH);
  const tctx = thumbC.getContext('2d')!;

  const sceneStep = 1 / Math.min(ANALYSIS.sceneFps, Math.max(1, job.fps));
  const trackStep = 1 / ANALYSIS.trackFps;
  const thumbInterval = Math.max(1, Math.ceil((duration / 900) * 2) / 2);
  const thumbCount = Math.ceil(duration / thumbInterval) + 1;

  const sceneSamples: SceneSample[] = [];
  const motionSamples: Array<{ t: number; m: number }> = [];
  const raw: RawTrackSample[] = [];
  const grays: Array<{ t: number; g: Uint8Array }> = [];
  let gw = 0;
  let gh = 0;
  let prevHist: Float32Array | null = null;
  let prevHsv: Uint8Array | null = null;
  let lastSceneT = -1;
  const timing = { draw: 0, face: 0, person: 0, thumb: 0, wait: 0 };
  let tWait = performance.now();
  let lastCutT = -Infinity;
  let nextScene = 0;
  let nextTrack = 0;
  let nextThumb = 0;
  let nextPerson = 0;
  let thumbUpdates: Array<[number, string]> = [];
  let lastPost = performance.now();
  let lastProgress = 0;

  const sink = new VideoSampleSink(vTrack);
  for await (const sample of job.limit ? sink.samples(0, duration) : sink.samples()) {
    timing.wait += performance.now() - tWait;
    try {
      stats.frames++;
      const t = sample.timestamp;
      const eps = 1e-4;
      const isTrack = t + eps >= nextTrack;
      const hasDet = !!(det.face || det.person);
      if (isTrack && hasDet) {
        const td = performance.now();
        sample.draw(dctx, 0, 0, ANALYSIS.detectW, ANALYSIS.detectH);
        timing.draw += performance.now() - td;
      }
      if (t + eps >= nextScene) {
        const td = performance.now();
        // Re-use the detection canvas when it was just painted (cheap downscale).
        if (isTrack && hasDet) sctx.drawImage(detC, 0, 0, CW, CH);
        else sample.draw(sctx, 0, 0, CW, CH);
        const img = sctx.getImageData(0, 0, CW, CH).data;
        const hist = rgbHistogram(img);
        const hsv = toHsv(img, CW, CH, 4);
        const dist = prevHist && prevHsv ? frameDistance(prevHist, hist, prevHsv, hsv) : 0;
        prevHist = hist;
        prevHsv = hsv;
        timing.draw += performance.now() - td;
        sceneSamples.push({ t, dist });
        if (dist > 0.28) lastCutT = t;
        const g = toGray(img, CW, CH, 2);
        gw = g.w;
        gh = g.h;
        const prev = grays[grays.length - 1];
        if (prev && dist <= 0.28) {
          let s = 0;
          for (let i = 0; i < g.data.length; i++) s += Math.abs(g.data[i] - prev.g[i]);
          motionSamples.push({ t, m: s / g.data.length / 255 });
        }
        grays.push({ t, g: g.data });
        if (grays.length > 16) grays.shift();
        while (nextScene <= t + eps) nextScene += sceneStep;
        lastSceneT = t;
        stats.sceneSamples++;
      }
      if (isTrack) {
        let faces: Box[] = [];
        let persons: Box[] | null = null;
        const tf = performance.now();
        if (det.face) {
          try {
            faces = toBoxes(det.face.detect(detC), ANALYSIS.detectW, ANALYSIS.detectH);
          } catch {
            faces = [];
          }
        }
        const tp = performance.now();
        timing.face += tp - tf;
        if (!faces.length && det.person && t >= nextPerson) {
          try {
            persons = toBoxes(det.person.detect(detC), ANALYSIS.detectW, ANALYSIS.detectH);
          } catch {
            persons = [];
          }
          nextPerson = t + 1 / ANALYSIS.personFps;
          timing.person += performance.now() - tp;
        }
        // motion vs. a frame ~0.3 s earlier in the same scene
        let motion: RawTrackSample['motion'] = null;
        const cur = grays[grays.length - 1];
        const ref = [...grays].reverse().find((x) => x.t <= t - 0.25);
        if (cur && ref && ref.t >= lastCutT && cur.t > ref.t) {
          const m = motionBetween(ref.g, cur.g, gw, gh);
          motion = { x: m.x, y: m.y, amount: m.amount };
          if (m.x !== null) stats.motionSamples++;
        }
        if (faces.length) stats.faceSamples++;
        if (persons && persons.length) stats.personSamples++;
        raw.push({ t, faces, persons, motion });
        while (nextTrack <= t + eps) nextTrack += trackStep;
        stats.trackSamples++;
      }
      if (t + eps >= nextThumb) {
        const tt = performance.now();
        // small canvas holds this frame when it was a scene sample; otherwise paint it
        if (lastSceneT !== t) sample.draw(sctx, 0, 0, CW, CH);
        tctx.drawImage(small, 0, 0, ANALYSIS.thumbW, ANALYSIS.thumbH);
        const blob = await thumbC.convertToBlob({ type: 'image/jpeg', quality: 0.6 });
        const b64 = u8ToBase64(new Uint8Array(await blob.arrayBuffer()));
        const idx = Math.round(t / thumbInterval);
        thumbUpdates.push([idx, `data:image/jpeg;base64,${b64}`]);
        timing.thumb += performance.now() - tt;
        while (nextThumb <= t + eps) nextThumb += thumbInterval;
      }
    } finally {
      sample.close();
    }
    tWait = performance.now();
    const now = performance.now();
    if (now - lastPost > 800) {
      lastPost = now;
      if (thumbUpdates.length) {
        post({ type: 'thumbs', interval: thumbInterval, width: ANALYSIS.thumbW, height: ANALYSIS.thumbH, count: thumbCount, updates: thumbUpdates });
        thumbUpdates = [];
      }
      const p = audioShare + (1 - audioShare) * 0.98 * Math.min(1, sampleTime(raw, sceneSamples) / duration);
      if (p - lastProgress > 0.002) {
        lastProgress = p;
        post({ type: 'progress', value: p, stage: 'Đang phân tích hình ảnh (cảnh, chủ thể, thumbnail)…' });
      }
    }
  }
  if (thumbUpdates.length) {
    post({ type: 'thumbs', interval: thumbInterval, width: ANALYSIS.thumbW, height: ANALYSIS.thumbH, count: thumbCount, updates: thumbUpdates });
  }

  // ---------- post-processing ----------
  post({ type: 'progress', value: 0.99, stage: 'Đang tính khung theo chủ thể…' });
  const cuts = detectCuts(sceneSamples);
  const intervals = scenesFromCuts(cuts, duration);
  const energyMean = (a: number, b: number) => (energyArr ? meanEnergy(energyArr, ANALYSIS.audioRate, a, b) : 0);
  const scenes = annotateScenes(intervals, motionSamples, energyMean);
  const subjects = chooseSubjects(raw, intervals);
  const paths = smoothPath(subjects, intervals, { deadZone: ANALYSIS.deadZone, maxSpeed: ANALYSIS.maxPanSpeed, window: 1 });
  const keyframes = pathToKeyframes(paths, intervals);
  const cropW = baseCropSize(job.width, job.height, 9, 16).w / job.width;
  const wide = wideIntervals(subjects, cropW, ANALYSIS.wideMinDuration);
  post({ type: 'video', scenes, reframe: { keyframes, wideIntervals: wide, samples: subjects }, detector: det.label });
  stats.videoSeconds = (performance.now() - tv) / 1000;
  stats.timing = Object.fromEntries(Object.entries(timing).map(([k, v]) => [k, Math.round(v) / 1000]));
  input.dispose();
  audioInput?.dispose();
  post({ type: 'done', elapsed: (performance.now() - t0) / 1000, stats });
}

function sampleTime(raw: RawTrackSample[], scenes: SceneSample[]): number {
  return Math.max(raw[raw.length - 1]?.t ?? 0, scenes[scenes.length - 1]?.t ?? 0);
}
