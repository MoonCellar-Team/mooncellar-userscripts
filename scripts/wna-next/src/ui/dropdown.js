/**
 * Универсальный дропдаун — единственный компонент выбора из списка.
 *
 * Нативных `<select>` в интерфейсе быть не должно: они не совпадают с UI-китом
 * MoonCellar (см. `apps/web/src/lib/shared/ui/Dropdown`). Здесь та же разметка
 * и поведение в формате базы `.tjx-dd*`.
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
  list.className = 'tjx-dd__list';
  list.setAttribute('role', 'listbox');
  list.hidden = true;

  element.append(button, list);

  let items = [];
  let current = '';

  const close = () => {
    element.classList.remove('is-open');
    button.setAttribute('aria-expanded', 'false');
    list.hidden = true;
  };

  const open = () => {
    if (element.classList.contains('is-disabled')) return;
    element.classList.add('is-open');
    button.setAttribute('aria-expanded', 'true');
    list.hidden = false;
    const selected = list.querySelector('.tjx-dd__option.is-selected');
    if (selected) selected.focus({ preventScroll: true });

    // дропдаун может жить в скроллящемся поповере — показываем раскрытый список
    const reveal = () => {
      if (element.scrollIntoView) element.scrollIntoView({ block: 'nearest' });
    };
    reveal();
    requestAnimationFrame(reveal);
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
  };

  button.addEventListener('click', () => {
    if (element.classList.contains('is-open')) close();
    else open();
  });

  element.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && element.classList.contains('is-open')) {
      event.stopPropagation();
      close();
      button.focus({ preventScroll: true });
      return;
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();

    if (!element.classList.contains('is-open')) {
      open();
      return;
    }

    const options = [...list.children];
    const index = options.indexOf(document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    const next = options[(index + step + options.length) % options.length];
    if (next) next.focus({ preventScroll: true });
  });

  const onDocumentPointer = (event) => {
    if (element.classList.contains('is-open') && !element.contains(event.target)) close();
  };
  document.addEventListener('pointerdown', onDocumentPointer, true);

  setOptions(options);
  setValue(value);

  return {
    element,
    close,
    setOptions,
    setValue,
    getValue: () => current,
    setDisabled(disabled) {
      element.classList.toggle('is-disabled', Boolean(disabled));
      button.disabled = Boolean(disabled);
    },
    getButton: () => button
  };
}
