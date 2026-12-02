/**
 * CSS собирается сборщиком как текст (tsup: loader .css = text) и вставляется
 * одним <style> на старте — один файл userscript, без отдельных ресурсов.
 */
import css from './styles.css';

export function injectStyles(): void {
  const style = document.createElement('style');
  style.textContent = css;
  (document.head || document.documentElement).appendChild(style);
}
