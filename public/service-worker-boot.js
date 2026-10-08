// Registers the push service worker early without reloading the app when it takes control.
(function () {
  if ('serviceWorker' in navigator && window.isSecureContext) {
    navigator.serviceWorker.register('/service-worker.js', {scope: '/', updateViaCache: 'none'})
      .catch(function (error) {
        console.info('Chưa cập nhật được service worker.', error);
      });
  }

  const bundle = '/_expo/static/js/web/__BUNDLE__';
  const loaded = Array.prototype.some.call(document.scripts, function (script) {
    return script.src && script.src.indexOf(bundle) !== -1;
  });
  if (loaded) return;

  const script = document.createElement('script');
  script.src = bundle;
  script.defer = true;
  document.body.appendChild(script);
})();
