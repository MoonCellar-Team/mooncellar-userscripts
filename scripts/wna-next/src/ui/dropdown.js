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
 *
 * Использование:
 *   const pick = createDropdown({
 *     options: [{ value: 'seeds', label: 'By seeders' }],
 *     value: 'seeds',
 *     onChange: (value) => { … }
 *   });
 *   holder.appendChild(pick.element);
 *
 * Возвращает объект с `element`, `setOptions`, `setValue`, `getValue`, `close`.
 */

/** Открытые сейчас списки — чтобы закрыть их вместе с окном скрипта. */
const openLists = new Set();

/** Закрыть все открытые дропдауны (вызывается при закрытии окна/рамки). */
export function closeAllDropdowns() {
  for (const instance of [...openLists]) instance.close();
}

const MIN_WIDTH = 160;
const GAP = 4;
const SPACE_FOR_BELOW = 140;

/**
 * @param {object} config
 * @param {{value: string, label: string, meta?: string}[]} config.options
 * @param {string} [config.value]
 * @param {(value: string) => void} [config.onChange]
 * @param {string} [config.ariaLabel]
 * @param {string} [config.name] — попадает в data-name (для тестов и стилей)
 */
export function createDropdown({ options = [], value = '', onChange, ariaLabel = '', name = '' } = {}) {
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
  list.setAttribute('role', 'listbox');
  if (name) list.dataset.name = name;
  list.hidden = true;

  element.append(button, list);

  let items = [];
  let current = '';
  let isOpen = false;
  let observer = null;

  const place = () => {
    if (!isOpen) return;

    const rect = button.getBoundingClientRect();
    const width = Math.max(MIN_WIDTH, Math.round(rect.width));
    const below = window.innerHeight - rect.bottom - GAP - 8;
    const above = rect.top - GAP - 8;
    const upwards = below < SPACE_FOR_BELOW && above > below;

    list.style.width = width + 'px';
    list.style.left = Math.round(Math.min(rect.left, window.innerWidth - width - 8)) + 'px';
    list.style.maxHeight = Math.max(SPACE_FOR_BELOW, Math.floor(upwards ? above : below)) + 'px';
    list.style.top = upwards
      ? Math.round(rect.top - GAP - Math.min(list.scrollHeight || 0, above)) + 'px'
      : Math.round(rect.bottom + GAP) + 'px';
  };

  const close = () => {
    if (!isOpen) return;
    isOpen = false;
    element.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
    list.hidden = true;
    // возвращаем список под кнопку: он остаётся в разметке компонента
    element.append(list);
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    openLists.delete(instance);
    document.removeEventListener('pointerdown', onDocumentPointer, true);
    window.removeEventListener('scroll', place, true);
    window.removeEventListener('resize', place);
  };

  const open = () => {
    if (element.classList.contains('is-disabled') || isOpen) return;
    // в скрытом поповере кнопка не имеет размеров — список открывать некуда
    if (button.getClientRects().length === 0) return;
    isOpen = true;
    element.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');

    document.body.appendChild(list);
    list.hidden = false;

    // ставим по размеру кнопки, затем поправляем после загрузки шрифтов
    place();
    requestAnimationFrame(() => {
      place();
      requestAnimationFrame(place);
    });

    const selected = list.querySelector('.tjx-dd__option.is-selected');
    if (selected) selected.focus({ preventScroll: true });

    // высота поповера и шрифты устаканиваются не сразу — доводим позицию
    observer = typeof ResizeObserver === 'function' ? new ResizeObserver(place) : null;
    if (observer) observer.observe(button);

    openLists.add(instance);
    document.addEventListener('pointerdown', onDocumentPointer, true);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
  };

  const setValue = (next) => {
    current = next;
    element.dataset.value = next;
    const match = items.find((item) => item.value === next);
    label.textContent = match ? match.label : '';
    label.title = match ? match.label : '';
    for (const option of list.children) {
      const selected = option.dataset.value === next;
      option.classList.toggle('is-selected', selected);
      option.setAttribute('aria-selected', selected ? 'true' : 'false');
    }
  };

  const choose = (next) => {
    if (next === current) {
      close();
      return;
    }
    setValue(next);
    close();
    if (onChange) onChange(next);
  };

  const setOptions = (next) => {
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

  element.addEventListener('keydown', (event) => {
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
    const index = options.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = options[(index + step + options.length) % options.length];
    if (next) next.focus({ preventScroll: true });
  });

  function onDocumentPointer(event) {
    if (!isOpen) return;
    if (!element.isConnected) {
      close();
      return;
    }
    if (element.contains(event.target) || list.contains(event.target)) return;
    close();
  }

  const instance = {
    element,
    close,
    setOptions,
    setValue,
    getValue: () => current,
    setDisabled(disabled) {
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
