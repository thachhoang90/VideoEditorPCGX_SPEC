// Small "choose one" dialog as a promise (e.g. "Lưu rồi tạo mới / Không lưu / Hủy").
import { create } from 'zustand';

export interface ChoiceOption {
  id: string;
  label: string;
  kind?: 'primary' | 'danger' | 'default';
}

export interface ChoiceRequest {
  title: string;
  message: string;
  detail?: string;
  options: ChoiceOption[];
  /** Returned when the dialog is closed (Esc, ×, click outside). */
  cancelId: string;
  testId?: string;
  /** Dialog width (px), default 460. */
  width?: number;
}

interface ChoiceState {
  pending: (ChoiceRequest & { resolve: (id: string) => void }) | null;
}

export const useChoice = create<ChoiceState>(() => ({ pending: null }));

export function askChoice(req: ChoiceRequest): Promise<string> {
  // A second request replaces (and cancels) a pending one.
  useChoice.getState().pending?.resolve(useChoice.getState().pending!.cancelId);
  return new Promise((resolve) => {
    useChoice.setState({
      pending: {
        ...req,
        resolve: (id) => {
          useChoice.setState({ pending: null });
          resolve(id);
        },
      },
    });
  });
}
