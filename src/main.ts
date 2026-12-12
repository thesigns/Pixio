import './styles/main.css';
import { initLocale, onLocaleChange } from './i18n';
import { APP_COMMANDS } from './ui/appCommands';
import { registerCommands } from './ui/commands';
import { renderShell } from './ui/shell';

const root = document.querySelector<HTMLElement>('#app');
if (!root) throw new Error('Pixio: #app root element not found');

registerCommands(APP_COMMANDS);
initLocale();
renderShell(root);
onLocaleChange(() => renderShell(root));
