/** Короткое сообщение в углу — для меню настроек. */
let toastElement = null;
let toastTimer = 0;

export function toast(message) {
  if (!toastElement) {
    toastElement = document.createElement('div');
    toastElement.className = 'tj-toast';
    document.body.appendChild(toastElement);
  }

  toastElement.textContent = message;
  toastElement.classList.add('on');

  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastElement.classList.remove('on'), 2600);
}
