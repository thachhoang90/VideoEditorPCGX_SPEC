// 2.4 E — providers of "AI đạo diễn đồ họa". The app talks to an interface
// (decision 3: Gemini behind a provider layer); Gemini today, the mock for
// ?mockAI=1, another model later without touching the editor.
import { buildDirectorPrompt, DIRECTOR_SYSTEM, directorSchema, mockDirectorAnswer, type DirectorInput } from '../graphics/director';
import { generateJson } from './gemini';
import type { RetryNotice } from '../platform/retry';

export interface DirectorRunOptions {
  signal?: AbortSignal;
  onRetry?: (n: RetryNotice) => void;
  onFallback?: (model: string) => void;
}

export interface DirectorAnswer {
  /** Raw JSON text of the answer. */
  text: string;
  /** Model that answered (shown in the report). */
  model: string;
}

export interface GraphicsDirectorProvider {
  id: 'gemini' | 'mock';
  label: string;
  /** Sends words, templates, kit and density; returns the plan as JSON text. */
  plan(input: DirectorInput, o?: DirectorRunOptions): Promise<DirectorAnswer>;
}

export function geminiDirector(key: string, model: string, fallbackModels: string[] = []): GraphicsDirectorProvider {
  return {
    id: 'gemini',
    label: 'Gemini',
    async plan(input, o = {}) {
      const r = await generateJson({
        key,
        model,
        fallbackModels,
        system: DIRECTOR_SYSTEM,
        parts: [{ text: buildDirectorPrompt(input) }],
        schema: directorSchema(input.templates),
        temperature: 0.6,
        signal: o.signal,
        onRetry: o.onRetry,
        onFallback: (m) => o.onFallback?.(m),
      });
      return { text: r.text, model: r.model };
    },
  };
}

export const mockDirector: GraphicsDirectorProvider = {
  id: 'mock',
  label: 'provider giả lập',
  async plan(input, o = {}) {
    if (o.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    await new Promise((r) => setTimeout(r, 150));
    return { text: mockDirectorAnswer(input), model: 'mock' };
  },
};
