/**
 * Универсальный дропдаун — единственный компонент выбора из списка.
 *
 * Нативных `<select>` в интерфейсе быть не должно: они не совпадают с UI-китом
 * MoonCellar (см. `apps/web/src/lib/shared/ui/Dropdown`). Здесь та же разметка
 * и поведение в формате базы `.tjx-dd*`.
 *
 * Список рендерится порталом в `document.body`: окно скрипта фиксированной
 * высоты и поповер настроек обрезают абсолютные списки, поэтому портал считает
 * позицию от кнопки и не зависит от родительских overflow.
 */

import { closeAllFloating, floatList } from './floating.ts';
import type { FloatingApi } from './floating.ts';

export interface DropdownOption {
  value: string;
  label: string;
  meta?: string;
}

export interface DropdownConfig {
  options?: DropdownOption[];
  value?: string;
  onChange?: (value: string) => void;
  ariaLabel?: string;
  /** попадает в data-name (для тестов и стилей) */
  name?: string;
  /**
   * От чего считать позицию и ширину списка (по умолчанию — кнопка).
   * Нужен, когда кнопка вложена в узкий лоток: список должен встать по его
   * краю, а не по краю значения внутри.
   */
  anchor?: HTMLElement;
  /**
   * `field` — список продолжает поле-селект: прижат к кнопке, общая рамка.
   * `popover` — отдельная карточка под чипом-триггером: зазор, все углы
   * скруглены, своя тень и фон.
   */
  variant?: 'field' | 'popover';
}

export interface DropdownApi {
  element: HTMLDivElement;
  close: () => void;
  setOptions: (options: DropdownOption[]) => void;
  setValue: (value: string) => void;
  getValue: () => string;
  setDisabled: (disabled: boolean) => void;
  getButton: () => HTMLButtonElement;
}

const openInstances = new Set<DropdownApi>();

/** Закрыть все открытые дропдауны (вызывается при закрытии окна/рамки). */
export function closeAllDropdowns(): void {
  for (const instance of [...openInstances]) instance.close();
  closeAllFloating();
}

export function createDropdown({
  options = [],
  value = '',
  onChange,
  ariaLabel = '',
  name = '',
  anchor,
  variant = 'field'
}: DropdownConfig = {}): DropdownApi {
  const element = document.createElement('div');
  element.className = 'tjx-dd';
  if (name) element.dataset.name = name;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tjx-dd__button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');
  if (ariaLabel) button.setAttribute('aria-label', ariaLabel);

  const label = document.createElement('span');
  label.className = 'tjx-dd__value';

  const chevron = document.createElement('span');
  chevron.className = 'tjx-dd__chevron';
  chevron.setAttribute('aria-hidden', 'true');

  button.append(label, chevron);

  const list = document.createElement('div');
  list.className = 'tjx-dd__list tjx-dd__list--portal';
  if (variant === 'popover') list.classList.add('tjx-dd__list--popover');
  list.setAttribute('role', 'listbox');
  if (name) list.dataset.name = name;
  list.hidden = true;

  element.append(button, list);

  let items: DropdownOption[] = [];
  let current = '';
  let isOpen = false;
  let floating: FloatingApi | null = null;

  const place = (): void => {
    if (floating) floating.place();
  };

  const close = (): void => {
    if (!isOpen) return;
    isOpen = false;
    element.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
    list.hidden = true;
    // возвращаем список под кнопку: он остаётся в разметке компонента
    element.append(list);
    if (floating) {
      floating.close();
      floating = null;
    }
    openInstances.delete(instance);
    document.removeEventListener('pointerdown', onDocumentPointer, true);
  };

  const open = (): void => {
    if (element.classList.contains('is-disabled') || isOpen) return;
    // в скрытом поповере кнопка не имеет размеров — список открывать некуда
    if (button.getClientRects().length === 0) return;

    isOpen = true;
    element.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');

    // поле-селект: список прижат к кнопке и читается её продолжением.
    // поповер: отдельная карточка с зазором 8px, чтобы не слиплась с чипом
    floating =
      variant === 'popover'
        ? floatList(list, anchor || button, { gap: 8, minWidth: 180 })
        : floatList(list, anchor || button, { overlap: anchor ? 0 : 4 });

    const selected = list.querySelector<HTMLElement>('.tjx-dd__option.is-selected');
    if (selected) selected.focus({ preventScroll: true });

    openInstances.add(instance);
    document.addEventListener('pointerdown', onDocumentPointer, true);
  };

  const setValue = (next: string): void => {
    current = next;
    element.dataset.value = next;
    const match = items.find((item) => item.value === next);
    label.textContent = match ? match.label : '';
    label.title = match ? match.label : '';
    for (const option of Array.from(list.children) as HTMLElement[]) {
      const selected = option.dataset.value === next;
      option.classList.toggle('is-selected', selected);
      option.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
  };

  const choose = (next: string): void => {
    if (next === current) {
      close();
      return;
    }

    setValue(next);
    close();
    if (onChange) onChange(next);
  };

  const setOptions = (next: DropdownOption[]): void => {
    items = next.map((item) => ({ ...item }));
    list.replaceChildren();

    for (const item of items) {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'tjx-dd__option';
      option.dataset.value = item.value;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      option.textContent = item.label;
      option.addEventListener('click', () => choose(item.value));
      list.appendChild(option);
    }

    setValue(items.some((item) => item.value === current) ? current : items[0]?.value || '');
    if (isOpen) place();
  };

  button.addEventListener('click', () => {
    if (isOpen) close();
    else open();
  });

  element.addEventListener('keydown', (event: KeyboardEvent) => {
    if (event.key === 'Escape' && isOpen) {
      event.stopPropagation();
      close();
      button.focus({ preventScroll: true });
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();

    if (!isOpen) {
      open();
      return;
    }

    const options = [...list.children];
    const index = options.indexOf(document.activeElement as Element);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = options[(index + step + options.length) % options.length] as HTMLElement | undefined;
    if (next) next.focus({ preventScroll: true });
  });

  function onDocumentPointer(event: PointerEvent): void {
    if (!isOpen) return;
    if (!element.isConnected) {
      close();
      return;
    }
    if (element.contains(event.target as Node) || list.contains(event.target as Node)) return;
    close();
  }

  const instance: DropdownApi = {
    element,
    close,
    setOptions,
    setValue,
    getValue: () => current,
    setDisabled(disabled: boolean) {
      element.classList.toggle('is-disabled', Boolean(disabled));
      button.disabled = Boolean(disabled);
      if (disabled) close();
    },
    getButton: () => button
  };

  setOptions(options);
  setValue(value);

  return instance;
}
