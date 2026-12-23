// The parents, drawn as SVG. Colours and movement are in css/game.css.
import { svg } from '../dom.js';

const HAIR = {
  mother: {
    back: 'M60 20C34 20 25 40 26 62c1 18-4 30-8 38 14 8 28 6 42 6s28 2 42-6c-4-8-9-20-8-38 1-22-8-42-34-42Z',
    front: 'M31 56c2-20 14-29 31-29 16 0 26 10 27 29-14-2-25-8-32-17-5 9-14 15-26 17Z',
  },
  coMother: {
    back: 'M60 19c-25 0-36 17-35 40 0 12 3 21 9 26h52c6-5 9-14 9-26 1-23-10-40-35-40Z',
    front: 'M30 58c0-22 13-32 31-32s29 11 29 32c-4-9-8-14-13-17-14 5-32 5-41 1-3 4-5 9-6 16Z',
  },
  father: {
    back: null,
    front: 'M29 54c-3-23 11-36 32-36 19 0 33 12 30 36-3-6-5-11-7-15-15 3-31 2-45-3-5 5-8 11-10 18Z',
  },
};
const BEARD = 'M31 62c2 20 13 31 29 31s27-11 29-31c-5 8-11 11-17 11-4-3-20-3-24 0-6 0-12-3-17-11Z';

export function avatar(role, { baby = false } = {}) {
  const hair = HAIR[role];
  const path = (d, cls, extra) => svg('path', { d, class: cls, ...extra });
  return svg('svg', { class: `avatar avatar-${role}`, viewBox: '0 0 120 150', 'aria-hidden': 'true', focusable: 'false' },
    svg('g', { class: 'av-body' },
      hair.back && path(hair.back, 'av-hair'),
      path('M96 118C108 110 112 98 110 84', 'av-arm'),
      path('M16 150c0-32 18-47 44-47s44 15 44 47Z', 'av-top'),
      path('M50 84h20v17c0 7-20 7-20 0Z', 'av-skin av-neck'),
      svg('g', { class: 'av-head' },
        svg('circle', { cx: 30, cy: 62, r: 6, class: 'av-skin' }),
        svg('circle', { cx: 90, cy: 62, r: 6, class: 'av-skin' }),
        svg('ellipse', { cx: 60, cy: 59, rx: 30, ry: 33, class: 'av-skin' }),
        role === 'father' && path(BEARD, 'av-hair'),
        path(hair.front, 'av-hair'),
        svg('g', { class: 'av-eyes' }, svg('circle', { cx: 49, cy: 60, r: 3.4 }), svg('circle', { cx: 71, cy: 60, r: 3.4 })),
        svg('circle', { cx: 41, cy: 69, r: 4.5, class: 'av-cheek' }),
        svg('circle', { cx: 79, cy: 69, r: 4.5, class: 'av-cheek' }),
        path('M52 76c4 5 12 5 16 0', 'av-smile'),
        path('M50 74h20c-1 12-19 12-20 0Z', 'av-laugh')),
      baby && svg('g', { class: 'av-baby' },
        path('M36 150c-3-20 8-31 24-31s27 11 24 31Z', 'av-wrap'),
        svg('circle', { cx: 60, cy: 120, r: 12, class: 'av-skin' }),
        path('M55 121c1 2 3 2 4 0M62 121c1 2 3 2 4 0', 'av-sleep'))));
}
