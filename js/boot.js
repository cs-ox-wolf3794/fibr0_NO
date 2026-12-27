// Loads the app once the browser has drawn the page frame. On a slow connection the visitor sees
// the page at once instead of an empty screen while the code arrives. The modules of the first
// screen are then asked for side by side, not one import after another.
// preload:start (scripts/build-preloads.mjs; do not edit)
const PRELOAD = [
  'js/app/components/avatar.js',
  'js/app/components/controls.js',
  'js/app/components/data-table.js',
  'js/app/components/panel.js',
  'js/app/components/period-sheet.js',
  'js/app/components/pot.js',
  'js/app/components/timeline.js',
  'js/app/config.js',
  'js/app/dom.js',
  'js/app/engine.js',
  'js/app/format.js',
  'js/app/i18n.js',
  'js/app/model.js',
  'js/app/modules.js',
  'js/app/period.js',
  'js/app/pot.js',
  'js/app/qr.js',
  'js/app/scenario.js',
  'js/app/storage.js',
  'js/app/store.js',
  'js/app/views/editor.js',
  'js/app/views/planner.js',
  'js/app/views/share.js',
  'js/app/views/shared.js',
  'js/engine/core/dates.js',
  'js/engine/core/rules.js',
  'js/engine/countries.js',
  'js/engine/no/basis.js',
  'js/engine/no/benefits.js',
  'js/engine/no/daysoff.js',
  'js/engine/no/edit.js',
  'js/engine/no/entitlement.js',
  'js/engine/no/explain.js',
  'js/engine/no/holidays.js',
  'js/engine/no/household.js',
  'js/engine/no/income-dates.js',
  'js/engine/no/index.js',
  'js/engine/no/kindergarten.js',
  'js/engine/no/optimize.js',
  'js/engine/no/pay.js',
  'js/engine/no/plan.js',
  'js/engine/no/quota.js',
  'js/engine/no/reconcile.js',
  'js/engine/no/tax.js',
  'js/engine/no/validate.js',
  'js/generated/i18n-nb.js',
  'js/generated/rules-no.js',
  'js/generated/scenario-schema.js',
];
// preload:end
let started = false;
const start = () => {
  if (started) return;
  started = true;
  for (const href of PRELOAD) {
    const link = document.createElement('link');
    link.rel = 'modulepreload';
    link.href = href;
    document.head.append(link);
  }
  import('./app/main.js');
};
try {
  new PerformanceObserver((list, observer) => {
    if (!list.getEntriesByName('first-contentful-paint').length) return;
    observer.disconnect();
    start();
  }).observe({ type: 'paint', buffered: true });
} catch {
  start();
}
// A tab opened in the background draws nothing until it is looked at: start anyway.
setTimeout(start, 1000);
