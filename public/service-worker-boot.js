// Registers the push service worker as early as possible so a first visit that
// ends before React mounts can still receive notifications.
// Expo already injects the hashed entry bundle, so this file only adds the
// worker registration plus a fallback loader for the static index.html.
(function () {
  if ('serviceWorker' in navigator && window.isSecureContext) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (refreshing) return;
      refreshing = true;
      window.location.reload();
    });

    navigator.serviceWorker.register('/service-worker.js', {scope: '/', updateViaCache: 'none'})
      .then(function (registration) {
        var checkForUpdate = function () {
          registration.update().catch(function () {});
        };
        checkForUpdate();
        window.setInterval(function () {
          if (!document.hidden) checkForUpdate();
        }, 30000);
        document.addEventListener('visibilitychange', function () {
          if (!document.hidden) checkForUpdate();
        });
      })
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
