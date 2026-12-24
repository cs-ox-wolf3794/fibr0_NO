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
  cross: 'm6 6 12 12M18 6 6 18',
  baby: 'M12 20a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm0-16c-2 1-1 4 1 3M9 11v.5m6-.5v.5M9 15c2 2 4 2 6 0',
  heart: 'M12 20 4.5 12.5a4.6 4.6 0 0 1 7.5-5 4.6 4.6 0 0 1 7.5 5L12 20Z',
  star: 'm12 3 2.7 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17.200l-5.6 3.100 1.200-6.300L3 9.600l6.300-.8L12 3Z',
  briefcase: 'M4 8h16v11H4V8Zm5 0V5h6v3M4 13h16',
  shop: 'M4 10v10h16V10M3 10l2-6h14l2 6H3Zm7 10v-6h4v6',
  both: 'M3 9h10v9H3V9Zm3 0V6h4v3m6-1v8m-3-4h8',
  laptop: 'M5 5h14v10H5V5ZM2 19h20',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm5-2 5 5',
  lifebuoy: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-5a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM5.600 5.600l3.600 3.600m5.600 5.600 3.600 3.600m0-12.800-3.600 3.600m-5.600 5.600-3.600 3.600',
  home: 'm3 11 9-7 9 7M6 9v11h12V9',
  calendar: 'M4 6h16v14H4V6Zm0 5h16M8 3v5m8-5v5',
  question: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm-3-11a3 3 0 1 1 3 3v1.500m0 2.500v.5',
  snow: 'M12 3v18M4 7.500l16 9m0-9-16 9',
  scales: 'M12 4v16M7 20h10M4 7h16M6 7l-3 7h6L6 7Zm12 0-3 7h6l-3-7Z',
  coins: 'M9 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Zm6-4a6 6 0 1 1-5 9',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3 2',
  saved: 'M6 3h12v18l-6-4-6 4V3Z',
  share: 'M18 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM6 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm12 7a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM8.600 13.500l6.800 4m0-11-6.800 4',
  qr: 'M3 3h7v7H3V3Zm11 0h7v7h-7V3ZM3 14h7v7H3v-7Zm11 0h3v3h-3v-3Zm4 4h3v3h-3v-3ZM6 6h1v1H6V6Zm11 0h1v1h-1V6ZM6 17h1v1H6v-1Z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 20h16',
  upload: 'M12 16V4M7 9l5-5 5 5M4 20h16',
  compare: 'M4 4h6v16H4V4Zm10 0h6v16h-6V4Z',
};

export const icon = (name) => svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
  svg('path', { d: ICONS[name] }));

// The Vugge mark: a cradle with a hood, on rockers.
const LOGO_STROKE = { stroke: 'currentColor', 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
export const logo = () => svg('svg', { viewBox: '0 0 32 32', fill: 'none', 'aria-hidden': 'true', focusable: 'false' },
  svg('path', { d: 'M5 14h22a11 7 0 0 1-22 0Z', ...LOGO_STROKE }),
  svg('path', { d: 'M5 14A9 9 0 0 1 14 5v9', ...LOGO_STROKE }),
  svg('path', { d: 'M4 26q12 5 24 0M11 20l-1.5 7.5M21 20l1.5 7.5', ...LOGO_STROKE }));