import { APP_NAME } from './config.js';

// Phase 1 shell: proves the module pipeline works. Views arrive in Phase 6.
const app = document.getElementById('app');

const title = document.createElement('h1');
title.textContent = APP_NAME;

const tagline = document.createElement('p');
tagline.textContent =
  'Planlegg foreldrepermisjonen. Under utvikling. Fibr0 er ikke NAV og gir ikke offisielle råd.';

app.replaceChildren(title, tagline);
document.documentElement.dataset.ready = 'true';
