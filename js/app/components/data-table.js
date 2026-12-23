// Tables of figures with a button that copies them. The copy holds both an HTML table (for a
// document or an e-mail) and tab-separated text (for a spreadsheet), with plain numbers.
import { h } from '../dom.js';
import { t } from '../i18n.js';
import { button } from './controls.js';

const clean = (text) => text.replace(/\s+/g, ' ').trim();
// '−1 200 000 kr' becomes '-1200000', so that a spreadsheet reads it as a number.
const plain = (text) => (/^[+−-]?\d{1,3}(\s\d{3})*(\skr)?$/.test(text) ? text.replace(/[+\skr]/g, '').replace('−', '-') : text);

// The table as rows of text. data-copy replaces what a cell shows; a tab in it makes more cells.
export const tableRows = (table) => [...table.rows].map((tr) => [...tr.cells].flatMap((cell) => (
  cell.dataset.copy === undefined ? [plain(clean(cell.textContent))] : cell.dataset.copy.split('\t'))));

const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function copy(rows, near) {
  const text = rows.map((row) => row.join('\t')).join('\n');
  const html = `<table>${rows.map((row, i) => `<tr>${row.map((c) => (i ? `<td>${escape(c)}</td>` : `<th>${escape(c)}</th>`)).join('')}</tr>`).join('')}</table>`;
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
    return true;
  } catch { /* not supported or not allowed: try the older ways */ }
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch { /* the same */ }
  const area = h('textarea', { class: 'visually-hidden', readonly: true, 'aria-hidden': 'true', tabindex: -1 });
  area.value = text;
  near.after(area);
  area.select();
  const ok = document.execCommand('copy');
  area.remove();
  near.focus();
  return ok;
}

export function copyable(table, caption) {
  const status = h('span', { class: 'visually-hidden', role: 'status' });
  const label = h('span', {}, t('copy.table'));
  let timer;
  const copyButton = button([label, h('span', { class: 'visually-hidden' }, `: ${caption}`)], { variant: 'quiet small copy' });
  copyButton.addEventListener('click', async () => {
    const message = t(await copy(tableRows(table), copyButton) ? 'copy.done' : 'copy.failed');
    label.textContent = message;
    status.textContent = message;
    clearTimeout(timer);
    timer = setTimeout(() => { label.textContent = t('copy.table'); status.textContent = ''; }, 2500);
  });
  return h('div', { class: 'data-table' },
    h('div', { class: 'scroll-x', tabindex: 0, role: 'group', 'aria-label': caption }, table),
    copyButton, status);
}

// head and the rows hold cells: text, or { text, sub, copy } where sub is a second, smaller line.
// groups: arrays of rows, one tbody each. strong(row) marks totals. The first `labels` columns are text.
export function numberTable({ id, caption, head, groups, labels = 1, strong = () => false }) {
  const props = (cell, i) => ({ class: i < labels ? '' : 'num', dataset: cell?.copy === undefined ? {} : { copy: cell.copy } });
  const content = (cell) => (cell !== null && typeof cell === 'object' ? [cell.text, cell.sub && h('span', { class: 'sub' }, cell.sub)] : cell);
  return copyable(h('table', { id, class: 'figures' },
    h('caption', { class: 'visually-hidden' }, caption),
    h('thead', {}, h('tr', {}, head.map((cell, i) => h('th', { scope: 'col', ...props(cell, i) }, content(cell))))),
    groups.map((rows) => h('tbody', {}, rows.map((row) => h('tr', { class: strong(row) ? 'total' : '' },
      row.map((cell, i) => h(i === 0 ? 'th' : 'td', { ...(i === 0 ? { scope: 'row' } : {}), ...props(cell, i) }, content(cell)))))))), caption);
}