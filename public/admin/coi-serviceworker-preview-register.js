(() => {
  let resolveReadiness;
  let readinessResolved = false;
  window.astraeuscmsPreviewCoiReady = new Promise((resolve) => { resolveReadiness = resolve; });
  const finishReadiness = (isolated) => {
    if (readinessResolved) return;
    readinessResolved = true;
    resolveReadiness(isolated);
  };

  if (!window.isSecureContext || !('serviceWorker' in navigator)) {
    finishReadiness(false);
    return;
  }
  const scriptUrl = document.currentScript?.src;
  if (!scriptUrl) {
    finishReadiness(false);
    return;
  }

  const workerUrl = new URL('coi-serviceworker-preview.js', scriptUrl);
  const scope = new URL('preview/', new URL('.', scriptUrl)).pathname;
  const reloadKey = `astraeuscms-preview-coi-reload:${scope}`;
  let registration;
  let reloading = false;

  const reloadIfNeeded = () => {
    if (window.crossOriginIsolated) {
      try { sessionStorage.removeItem(reloadKey); } catch {}
      finishReadiness(true);
      return;
    }
    if (reloading || (!navigator.serviceWorker.controller && !registration?.active)) return;
    try {
      if (sessionStorage.getItem(reloadKey) === '1') {
        console.error('Preview COOP/COEP service worker did not isolate the page after reload.');
        finishReadiness(false);
        return;
      }
      sessionStorage.setItem(reloadKey, '1');
    } catch (error) {
      console.error('Unable to prepare the preview COOP/COEP reload:', error);
      finishReadiness(false);
      return;
    }
    reloading = true;
    window.location.reload();
  };

  navigator.serviceWorker.addEventListener('controllerchange', reloadIfNeeded, { once: true });
  navigator.serviceWorker.register(workerUrl, { scope })
    .then((activeRegistration) => {
      registration = activeRegistration;
      const installingWorker = activeRegistration.installing;
      if (installingWorker) {
        installingWorker.addEventListener('statechange', () => {
          if (installingWorker.state === 'redundant' && !activeRegistration.active) finishReadiness(false);
        });
      }
      reloadIfNeeded();
    })
    .catch((error) => {
      console.error('Preview COOP/COEP service worker registration failed:', error);
      finishReadiness(false);
    });
})();
