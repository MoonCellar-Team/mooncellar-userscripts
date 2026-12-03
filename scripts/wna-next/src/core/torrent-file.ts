/**
 * Память файла: какой файл человек выбрал в торренте из нескольких. Ключ —
 * хеш раздачи, поэтому выбор переживает перезагрузку списка и открытие другой
 * карточки: торрент тот же, значит и файл нужен тот же.
 *
 * Запоминаем только положительный индекс (у TorrServer файлы начинаются с 1);
 * если файла в раздаче больше нет, вызывающий код откатывается на видеофайл.
 */
const FILE_KEY = 'wna-next:torrent-files';

// сколько торрентов помним; старые вытесняются первыми (порядок вставки)
const FILE_LIMIT = 500;

type FileStore = Record<string, number>;

function readStore(): FileStore {
  try {
    const raw = localStorage.getItem(FILE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as FileStore;
  } catch {
    // испорченное значение равносильно пустой памяти: не роняем окно
    return {};
  }
}

/** Сохранённый индекс файла для торрента; null — файл не выбирали. */
export function loadTorrentFile(hash: string): number | null {
  const value = readStore()[hash];
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : null;
}

/** Запоминает выбранный файл торрента; неположительный индекс не записывает. */
export function saveTorrentFile(hash: string, fileId: number): void {
  if (!hash || !Number.isInteger(fileId) || fileId < 1) return;

  const store = readStore();
  // удаляем и вставляем заново: свежая запись встаёт в конец очереди вытеснения
  delete store[hash];
  store[hash] = fileId;

  const keys = Object.keys(store);
  for (const key of keys.slice(0, Math.max(0, keys.length - FILE_LIMIT))) {
    delete store[key];
  }

  try {
    localStorage.setItem(FILE_KEY, JSON.stringify(store));
  } catch {
    // переполнение хранилища: выбор останется в памяти текущей вкладки
  }
}
