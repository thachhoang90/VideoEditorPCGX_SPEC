// "Lần đầu gửi dữ liệu" confirmation, as a promise the AI flow can await.
import { create } from 'zustand';
import { useSettings } from '../storage/settings';

export interface ConsentItem {
  provider: 'elevenlabs' | 'google';
  what: string;
  bytes: number;
}

interface ConsentState {
  pending: { items: ConsentItem[]; resolve: (ok: boolean) => void } | null;
}

export const useConsent = create<ConsentState>(() => ({ pending: null }));

/** Resolves true immediately when every provider involved was approved before. */
export function requestConsent(items: ConsentItem[]): Promise<boolean> {
  const consent = useSettings.getState().settings.consent;
  const needed = items.filter((i) => !consent[i.provider]);
  if (!needed.length) return Promise.resolve(true);
  return new Promise((resolve) => {
    useConsent.setState({
      pending: {
        items,
        resolve: (ok) => {
          useConsent.setState({ pending: null });
          if (ok) {
            const c = { ...useSettings.getState().settings.consent };
            for (const i of items) c[i.provider] = true;
            useSettings.getState().update({ consent: c });
          }
          resolve(ok);
        },
      },
    });
  });
}
