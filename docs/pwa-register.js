(function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/ui/sw.js').catch(() => {
      // no-op: PWA support is additive and must never break the dashboard
    });
  });
})();
