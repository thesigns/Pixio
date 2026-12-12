import './styles/main.css';
import { App } from './app';
import { createEditorCommands } from './editor/commands';
import { Editor } from './editor/editor';
import { initLocale, onLocaleChange } from './i18n';
import { createAppCommands } from './ui/appCommands';
import { registerCommands } from './ui/commands';
import { renderShell } from './ui/shell';
import { installShortcuts } from './ui/shortcuts';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Pixio: #app root element not found');

initLocale();
const app = await App.start();
const editor = new Editor(app.store);
registerCommands([...createAppCommands(app), ...createEditorCommands(editor)]);
installShortcuts();

let disposeShell = renderShell(root, app, editor);
onLocaleChange(() => {
  disposeShell();
  disposeShell = renderShell(root, app, editor);
});
