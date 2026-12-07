// Small DOM helpers. Elements are always built with the DOM API (never innerHTML), and styles
// are set through the CSSOM, so the strict Content Security Policy needs no exceptions.

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

function build(el, props, children) {
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === undefined || value === null || value === false) continue;
    if (key === 'class') el.setAttribute('class', value);
    else if (key === 'text') el.textContent = value;
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key === 'style') for (const [prop, v] of Object.entries(value)) el.style.setProperty(prop, v);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (typeof value === 'boolean' && key in el) el[key] = value;
    else el.setAttribute(key, value === true ? '' : String(value));
  }
  return append(el, children);
}

export const h = (tag, props, ...children) => build(document.createElement(tag), props, children);
export const svg = (tag, props, ...children) => build(document.createElementNS('http://www.w3.org/2000/svg', tag), props, children);

const ICONS = {
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  plans: 'M4 19V9m6 10V5m6 14v-7m4 7H2',
  rules: 'M6 3h9l4 4v14H6V3Zm8 0v5h5M9 12h7M9 16h7',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v6m0-9v.5',
  alert: 'M12 3 2 20h20L12 3Zm0 6v5m0 3v.5',
  check: 'm5 12 5 5 9-10',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0-14v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5',
  moon: 'M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M19 12H5m6-6-6 6 6 6',
};

export const icon = (name) => svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
  svg('path', { d: ICONS[name] }));

// The Fibr0 mark: a zero with a thread through it.
export const logo = () => svg('svg', { viewBox: '0 0 32 32', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
  svg('circle', { cx: 16, cy: 16, r: 10, stroke: 'currentColor', 'stroke-width': 4 }),
  svg('path', { d: 'M7 27 25 5', stroke: 'currentColor', 'stroke-width': 4, 'stroke-linecap': 'round' }));
