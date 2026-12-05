// User settings. API keys: localStorage on the web, safeStorage (encrypted)
// in Electron. Keys are never written to project files, the repo or logs.
import { create } from 'zustand';
import { GEMINI } from '../config/app';
import { electron } from '../platform/electron';

export interface Settings {
  geminiModel: string;
  /** Comma-separated models tried when the main one is overloaded. */
  geminiFallbackModel: string;
  /** 'vi', 'en', … or 'auto' for automatic language detection. */
  transcribeLanguage: string;
  /** Words per minute under which a video is treated as "no speech". */
  noSpeechWpm: number;
  /** Max video length (minutes) allowed for "Phân tích sâu". */
  deepMaxMinutes: number;
  /** Data-sending consent already given (per provider). */
  consent: { elevenlabs: boolean; google: boolean };
  /** 2.4 E: after an export, ask "Mở thư mục" / "Về màn hình dựng". */
  askAfterExport: boolean;
  /** 2.4 E: density of "AI đạo diễn đồ họa" (Ít / Vừa / Dày). */
  directorDensity: 'low' | 'mid' | 'high';
}

export const DEFAULT_SETTINGS: Settings = {
  geminiModel: GEMINI.defaultModel,
  geminiFallbackModel: GEMINI.defaultFallbackModel,
  transcribeLanguage: 'vi',
  noSpeechWpm: 20,
  deepMaxMinutes: 20,
  consent: { elevenlabs: false, google: false },
  askAfterExport: true,
  directorDensity: 'mid',
};

const SETTINGS_KEY = 'pcgx.settings';

export function fallbackModels(s: Settings): string[] {
  return s.geminiFallbackModel
    .split(/[,;\s]+/)
    .map((m) => m.trim())
    .filter(Boolean);
}
const KEY_PREFIX = 'pcgx.key.';

export type KeyName = 'elevenlabs' | 'gemini';

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (raw) return { ...DEFAULT_SETTINGS, ...JSON.parse(raw), consent: { ...DEFAULT_SETTINGS.consent, ...JSON.parse(raw).consent } };
  } catch {
    /* ignore */
  }
  return { ...DEFAULT_SETTINGS };
}

interface SettingsState {
  settings: Settings;
  keys: Record<KeyName, string>;
  keysLoaded: boolean;
  update: (patch: Partial<Settings>) => void;
  setKey: (name: KeyName, value: string) => Promise<void>;
  loadKeys: () => Promise<void>;
}

export const useSettings = create<SettingsState>((set, get) => ({
  settings: loadSettings(),
  keys: { elevenlabs: '', gemini: '' },
  keysLoaded: false,
  update: (patch) => {
    const settings = { ...get().settings, ...patch };
    set({ settings });
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      /* ignore */
    }
  },
  setKey: async (name, value) => {
    const v = value.trim();
    const el = electron();
    if (el) await el.secretSet(name, v);
    else {
      try {
        if (v) localStorage.setItem(KEY_PREFIX + name, v);
        else localStorage.removeItem(KEY_PREFIX + name);
      } catch {
        /* ignore */
      }
    }
    set({ keys: { ...get().keys, [name]: v } });
  },
  loadKeys: async () => {
    const el = electron();
    const keys: Record<KeyName, string> = { elevenlabs: '', gemini: '' };
    for (const name of ['elevenlabs', 'gemini'] as KeyName[]) {
      try {
        keys[name] = el ? await el.secretGet(name) : localStorage.getItem(KEY_PREFIX + name) ?? '';
      } catch {
        keys[name] = '';
      }
    }
    set({ keys, keysLoaded: true });
  },
}));

/** Replace any configured key (and common key-looking query params) with ***. */
export function maskSecrets(text: string): string {
  let out = text;
  const { keys } = useSettings.getState();
  for (const k of Object.values(keys)) {
    if (k && k.length >= 6) out = out.split(k).join('***');
  }
  out = out.replace(/([?&](?:key|api_key|token)=)[^&\s"']+/gi, '$1***');
  out = out.replace(/(x-goog-api-key|xi-api-key)(["']?\s*[:=]\s*["']?)[^"'\s,}]+/gi, '$1$2***');
  return out;
}
