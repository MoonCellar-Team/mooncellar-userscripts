/** Короткое сообщение в углу — для меню настроек. */
let toastElement: HTMLDivElement | null = null;
let toastTimer = 0;

export function toast(message: string): void {
  if (!toastElement) {
    toastElement = document.createElement('div');
    toastElement.className = 'tj-toast';
    document.body.appendChild(toastElement);
  }

  toastElement.textContent = message;
  toastElement.classList.add('on');

  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastElement?.classList.remove('on'), 2600);
}
