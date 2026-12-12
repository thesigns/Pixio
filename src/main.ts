import './styles/main.css';
import { App } from './app';
import { initLocale, onLocaleChange } from './i18n';
import { createAppCommands } from './ui/appCommands';
import { registerCommands } from './ui/commands';
import { renderShell } from './ui/shell';
import { installShortcuts } from './ui/shortcuts';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Pixio: #app root element not found');

initLocale();
const app = await App.start();
registerCommands(createAppCommands(app));
installShortcuts();

let disposeShell = renderShell(root, app);
onLocaleChange(() => {
  disposeShell();
  disposeShell = renderShell(root, app);
});
