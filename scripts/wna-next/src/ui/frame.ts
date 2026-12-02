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
import { t } from '../i18n/index.ts';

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

export function isFrameOpen(): boolean {
  return !!document.getElementById(FRAME_ID);
}

export function closeFrame(): void {
  const element = document.getElementById(FRAME_ID);
  if (element) element.remove();
}

/** Показать в рамке, что сайт запрещает встраивание (заголовки ответа). */
export function markFrameBlocked(url?: string): void {
  const shell = document.getElementById(FRAME_ID);
  if (!shell) return;

  const frame = shell.querySelector('.tjx-frame');
  if (frame) frame.classList.add('is-blocked');

  const iframe = shell.querySelector('.tjx-frame-iframe');
  if (iframe) iframe.remove();

  const note = shell.querySelector('.tjx-frame-note');
  if (note) note.textContent = t('frame.blockedNote');

  const link = shell.querySelector<HTMLAnchorElement>('.tjx-frame-btn');
  if (link && url) link.href = url;
  if (link) link.classList.add('is-strong');
}

export function openFrame(name: string, url: string): void {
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

  const nameNode = shell.querySelector('.tjx-frame-name');
  if (nameNode) nameNode.textContent = name;

  const button = shell.querySelector<HTMLAnchorElement>('.tjx-frame-btn');
  if (button) button.href = url;

  const urlNode = shell.querySelector('.tjx-frame-url');
  if (urlNode) urlNode.textContent = url;

  const note = shell.querySelector('.tjx-frame-note');
  const blockedByProtocol = url.startsWith('http://') && location.protocol === 'https:';

  if (note && blockedByProtocol) {
    note.textContent = t('frame.httpNote');
  } else {
    const frame = document.createElement('iframe');
    frame.className = 'tjx-frame-iframe';
    frame.src = url;
    frame.referrerPolicy = 'no-referrer';
    frame.setAttribute('sandbox', SANDBOX);
    shell.querySelector('.tjx-frame')?.appendChild(frame);
    if (note) note.textContent = t('frame.embedNote');
  }

  shell.querySelector('.tjx-frame-close')?.addEventListener('click', closeFrame);
  shell.addEventListener('click', (event) => {
    if (event.target === shell) closeFrame();
  });

  document.body.appendChild(shell);
}
