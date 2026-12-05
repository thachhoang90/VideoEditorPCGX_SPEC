// Hooks used only by automated tests (Playwright). Exposed on window.__pcgx
// so tests can read state without poking at React internals.
import { useEditor } from '../state/store';
import { usePlayback } from '../state/playback';
import { engine } from '../media/player';
import * as actions from '../state/actions';
import * as analysis from '../state/analysisActions';
import * as short from '../state/shortActions';
import * as ai from '../state/aiActions';
import { useSettings } from '../storage/settings';
import * as cleanup from '../state/cleanupActions';
import * as style from '../state/styleActions';
import { morphSelfTest } from '../media/selfTest';
import { useLayout } from '../state/layout';
import * as graphics from '../state/graphicActions';
import { graphicsPreviewState } from '../ui/GraphicsLayer';
import * as fontLib from '../fonts/library';
import * as kits from '../state/kitActions';
import { faceProbe, facesInPreview } from '../media/faceProbe';
import * as audio from '../state/audioActions';
import * as sound from '../state/soundActions';
import * as sfx from '../core/sfx';
import { renderSfxPreview } from '../media/sfxPlayer';
import { serializeProject } from '../core/project';
import * as plan from '../state/planActions';
import * as director from '../state/directorActions';
import * as styleKit from '../graphics/styleKit';
import { kitById } from '../graphics/theme';

export function installTestHooks(): void {
  (window as unknown as Record<string, unknown>).__pcgx = {
    editor: useEditor,
    playback: usePlayback,
    engine,
    actions,
    analysis,
    short,
    ai,
    settings: useSettings,
    cleanup,
    style,
    morphSelfTest,
    layout: useLayout,
    graphics,
    graphicsPreview: graphicsPreviewState,
    fonts: fontLib,
    kits,
    faceProbe,
    faces: facesInPreview,
    audio,
    sound,
    sfx,
    sfxPreview: renderSfxPreview,
    plan,
    director,
    styleKit: { ...styleKit, kitById },
    serialize: () => serializeProject(useEditor.getState().doc),
  };
}
