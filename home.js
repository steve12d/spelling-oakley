// A "back to the game chooser" button for each game. It goes in the element
// marked data-home-slot (top left of the header) and asks before leaving, so a
// stray tap in the middle of a game doesn't lose your place.
(function () {
    const slot = document.querySelector('[data-home-slot]');
    if (!slot) return;

    const css = document.createElement('style');
    css.textContent = `
        .home-button {
            flex: 0 0 auto;
            display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
            width: 44px; height: 44px; margin-right: 8px; padding: 0;
            font: bold 10px/1 Arial, sans-serif; color: #fff; letter-spacing: .5px;
            background: rgba(0, 0, 0, .35); border: 2px solid rgba(255, 255, 255, .45); border-radius: 12px;
            cursor: pointer; -webkit-tap-highlight-color: transparent;
        }
        .home-button span { font-size: 19px; line-height: 20px; margin-bottom: 1px; }
        .home-button:active { transform: translateY(2px); }
        .home-confirm {
            position: fixed; inset: 0; z-index: 10000; display: flex; align-items: center; justify-content: center;
            padding: 16px; background: rgba(5, 10, 25, .72); font-family: Arial, Helvetica, sans-serif;
        }
        .home-confirm[hidden] { display: none; }
        .home-confirm .box {
            width: 100%; max-width: 340px; padding: 18px 16px 16px; text-align: center; color: #111;
            background: #fff; border: 3px solid #000; border-radius: 16px; box-shadow: 0 6px 0 rgba(0, 0, 0, .45);
        }
        .home-confirm h2 { margin: 0 0 6px; font-size: 1.35rem; }
        .home-confirm p { margin: 0 0 16px; color: #444; }
        .home-confirm .actions { display: flex; flex-direction: column; gap: 10px; }
        .home-confirm button {
            font: bold 1.1rem Arial, sans-serif; padding: 12px; border: 3px solid #000; border-radius: 12px; cursor: pointer;
        }
        .home-confirm .stay { background: #22c55e; color: #000; box-shadow: 0 4px 0 #000; font-size: 1.25rem; }
        .home-confirm .leave { background: #e5e7eb; color: #111; }
    `;
    document.head.appendChild(css);

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'home-button';
    button.title = 'Back to the game chooser';
    button.setAttribute('aria-label', 'Back to the game chooser');
    button.innerHTML = '<span aria-hidden="true">&#x1F3E0;</span>Games';
    slot.insertBefore(button, slot.firstChild);

    const dialog = document.createElement('div');
    dialog.className = 'home-confirm';
    dialog.hidden = true;
    dialog.innerHTML = '<div class="box" role="alertdialog" aria-modal="true" aria-labelledby="homeConfirmTitle">' +
        '<h2 id="homeConfirmTitle">Leave this game?</h2>' +
        '<p>You\'ll go back to the game chooser and this round will stop.</p>' +
        '<div class="actions">' +
        '<button type="button" class="stay">Keep playing</button>' +
        '<button type="button" class="leave">&#x1F3E0; Go to the games</button>' +
        '</div></div>';
    document.body.appendChild(dialog);

    const open = () => { dialog.hidden = false; dialog.querySelector('.stay').focus(); };
    const close = () => { dialog.hidden = true; };
    const leave = () => {
        if ('speechSynthesis' in window) window.speechSynthesis.cancel();
        window.location.href = '/';
    };

    button.addEventListener('click', event => { event.stopPropagation(); open(); });
    dialog.querySelector('.stay').addEventListener('click', close);
    dialog.querySelector('.leave').addEventListener('click', leave);
    dialog.addEventListener('click', event => { if (event.target === dialog) close(); });

    // While the question is showing, keys don't reach the game (so typing doesn't spell letters)
    window.addEventListener('keydown', event => {
        if (dialog.hidden) return;
        event.stopImmediatePropagation();
        event.preventDefault();
        if (event.key === 'Escape') close();
        else if (event.key === 'Enter' && document.activeElement && dialog.contains(document.activeElement)) document.activeElement.click();
    }, true);
})();
