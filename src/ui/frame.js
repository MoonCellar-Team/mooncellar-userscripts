/**
 * Окно с сайтом в iframe поверх Trakt.
 *
 * Ограничения, которые это окно честно показывает:
 *   - сайт может запретить встраивание (X-Frame-Options / CSP) — рамка пустая,
 *     поэтому рядом всегда кнопка «в новой вкладке»;
 *   - http-сайт на https-странице браузер не пустит в рамку вообще — для этого
 *     отдельная ветка с предупреждением вместо iframe;
 *   - sandbox без allow-top-navigation: сайт не уведёт вкладку Trakt.
 */
const FRAME_ID = 'tjx-frame-panel';

const SANDBOX = [
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-downloads',
  'allow-modals'
].join(' ');

export function isFrameOpen() {
  return !!document.getElementById(FRAME_ID);
}

export function closeFrame() {
  const element = document.getElementById(FRAME_ID);
  if (element) element.remove();
}

export function openFrame(name, url) {
  closeFrame();

  const shell = document.createElement('div');
  shell.id = FRAME_ID;
  shell.className = 'tjx-frameshell';
  shell.innerHTML = [
    '<div class="tjx-frame">',
    '  <div class="tjx-frame-head">',
    '    <span class="tjx-frame-name"></span>',
    '    <span class="tjx-frame-url"></span>',
    '    <a class="tjx-frame-btn" target="_blank" rel="noopener noreferrer">Open in a new tab ↗</a>',
    '    <button class="tjx-frame-close" type="button" title="Close (Esc)">×</button>',
    '  </div>',
    '  <div class="tjx-frame-note"></div>',
    '</div>'
  ].join('\n');

  shell.querySelector('.tjx-frame-name').textContent = name;
  shell.querySelector('.tjx-frame-btn').href = url;
  shell.querySelector('.tjx-frame-url').textContent = url;

  const note = shell.querySelector('.tjx-frame-note');
  const blockedByProtocol = url.startsWith('http://') && location.protocol === 'https:';

  if (blockedByProtocol) {
    note.textContent =
      'The site is served over http while Trakt is https: the browser blocks it in a frame. ' +
      'The "Open in a new tab" button above opens the same search as usual.';
  } else {
    const frame = document.createElement('iframe');
    frame.className = 'tjx-frame-iframe';
    frame.src = url;
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('sandbox', SANDBOX);
    shell.querySelector('.tjx-frame').appendChild(frame);
    note.textContent =
      'Empty or broken? The site blocks embedding (X-Frame-Options / CSP) — open it in a new tab.';
  }

  shell.querySelector('.tjx-frame-close').addEventListener('click', closeFrame);
  shell.addEventListener('click', (event) => {
    if (event.target === shell) closeFrame();
  });

  document.body.appendChild(shell);
}
