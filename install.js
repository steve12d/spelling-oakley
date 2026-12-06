// Makes each game an installable app ("Install app" in Chrome/Edge/Android,
// "Add to Home Screen" on iPhone/iPad). Each game folder has its own manifest;
// this registers the shared service worker for that folder and shows an
// "Install app" button where the browser lets us offer one.
(function () {
    const manifest = document.querySelector('link[rel="manifest"]');
    const scope = manifest ? new URL('.', manifest.href).pathname : '/';

    if ('serviceWorker' in navigator && window.isSecureContext) {
        navigator.serviceWorker.register('/sw.js', { scope }).catch(err => console.warn('Service worker not registered', err));
    }

    const button = document.getElementById('installButton');
    if (!button) return;

    const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (standalone) return; // already running as an installed app

    const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    let deferredPrompt = null;

    window.addEventListener('beforeinstallprompt', event => {
        event.preventDefault();
        deferredPrompt = event;
        button.hidden = false;
    });
    window.addEventListener('appinstalled', () => {
        deferredPrompt = null;
        button.hidden = true;
    });
    if (isIOS) button.hidden = false;

    function showIosHint() {
        const hint = document.createElement('div');
        hint.setAttribute('role', 'dialog');
        hint.style.cssText = 'position:fixed;inset:0;z-index:10000;display:flex;align-items:flex-end;justify-content:center;' +
            'background:rgba(0,0,0,.55);padding:16px;font:16px/1.4 Arial,sans-serif;';
        hint.innerHTML = '<div style="background:#fff;color:#111;border-radius:14px;padding:16px 18px;max-width:360px;margin-bottom:24px;text-align:left;box-shadow:0 6px 20px rgba(0,0,0,.3)">' +
            '<b>Install this game</b><br>1. Tap the <b>Share</b> button <span style="font-size:20px">&#x2B06;&#xFE0F;</span> in Safari<br>' +
            '2. Choose <b>Add to Home Screen</b><br><span style="color:#666;font-size:14px">Tap anywhere to close</span></div>';
        hint.addEventListener('click', () => hint.remove());
        document.body.appendChild(hint);
    }

    button.addEventListener('click', async event => {
        event.stopPropagation();
        if (deferredPrompt) {
            deferredPrompt.prompt();
            const choice = await deferredPrompt.userChoice;
            deferredPrompt = null;
            if (choice.outcome === 'accepted') button.hidden = true;
        } else if (isIOS) {
            showIosHint();
        }
    });
})();
