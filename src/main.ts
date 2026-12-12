import './styles/main.css';
import { App } from './app';
import { createPixioApi } from './automation/api';
import { canvasRasterizer } from './automation/rasterizer';
import { testFontInBrowser } from './export/fontTest';
import { getPreviewText, setPreviewText } from './ui/preview';
import { createEditorCommands } from './editor/commands';
import { Editor } from './editor/editor';
import { initLocale, onLocaleChange } from './i18n';
import { createAppCommands } from './ui/appCommands';
import { registerCommands } from './ui/commands';
import { installErrorHandlers, renderStartupError } from './ui/errors';
import { createPanelCommands } from './ui/panelCommands';
import { renderShell } from './ui/shell';
import { installShortcuts } from './ui/shortcuts';
import { installTabOverlay } from './ui/tabOverlay';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Pixio: #app root element not found');

initLocale();
installErrorHandlers();

let app: App;
try {
  app = await App.start();
} catch (error) {
  renderStartupError(root, error);
  throw error;
}
const editor = new Editor(app.store);
registerCommands([
  ...createAppCommands(app),
  ...createEditorCommands(editor),
  ...createPanelCommands(app, editor),
]);
installShortcuts();

let disposeShell = renderShell(root, app, editor);
onLocaleChange(() => {
  disposeShell();
  disposeShell = renderShell(root, app, editor);
});
installTabOverlay(app.lock);

// Automation API for scripts and agents (docs/automation.md).
Object.defineProperty(window, 'pixio', {
  value: Object.freeze(
    createPixioApi({
      store: app.store,
      editor,
      isActive: () => app.lock.state === 'active',
      newProject: (font) => app.newProject(font),
      rasterizer: canvasRasterizer,
      testFont: testFontInBrowser,
      preview: { getText: getPreviewText, setText: setPreviewText },
    }),
  ),
  enumerable: true,
});
