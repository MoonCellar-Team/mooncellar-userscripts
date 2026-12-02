/** Сборщик отдаёт CSS и картинки строкой (loader text/dataurl). */
declare module '*.css' {
  const text: string;
  export default text;
}

declare module '*.png' {
  const dataUrl: string;
  export default dataUrl;
}

interface IdleDeadline {
  readonly didTimeout: boolean;
  timeRemaining(): number;
}

declare function requestIdleCallback(
  callback: (deadline: IdleDeadline) => void,
  options?: { timeout?: number }
): number;
