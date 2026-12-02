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
import { t } from '../i18n/index.js';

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

/** Показать в рамке, что сайт запрещает встраивание (заголовки ответа). */
export function markFrameBlocked(url) {
  const shell = document.getElementById(FRAME_ID);
  if (!shell) return;

  const frame = shell.querySelector('.tjx-frame');
  frame.classList.add('is-blocked');

  const iframe = shell.querySelector('.tjx-frame-iframe');
  if (iframe) iframe.remove();

  shell.querySelector('.tjx-frame-note').textContent = t('frame.blockedNote');

  const link = shell.querySelector('.tjx-frame-btn');
  if (link && url) link.href = url;
  if (link) link.classList.add('is-strong');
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
    '    <a class="tjx-frame-btn" target="_blank" rel="noopener noreferrer">' + t('common.newTab') + '</a>',
    '    <button class="tjx-frame-close" type="button" title="' + t('common.close') + '">×</button>',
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
    note.textContent = t('frame.httpNote');
  } else {
    const frame = document.createElement('iframe');
    frame.className = 'tjx-frame-iframe';
    frame.src = url;
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('sandbox', SANDBOX);
    shell.querySelector('.tjx-frame').appendChild(frame);
    note.textContent = t('frame.embedNote');
  }

  shell.querySelector('.tjx-frame-close').addEventListener('click', closeFrame);
  shell.addEventListener('click', (event) => {
    if (event.target === shell) closeFrame();
  });

  document.body.appendChild(shell);
}
