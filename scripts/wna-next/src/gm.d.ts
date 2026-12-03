/** Минимум для userscript-API, который использует скрипт. */
interface GmResponse {
  status: number;
  responseText: string;
  responseHeaders?: string;
  finalUrl?: string;
}

interface GmRequest {
  method?: string;
  url: string;
  headers?: Record<string, string>;
  data?: string;
  timeout?: number;
  onload?: (response: GmResponse) => void;
  onerror?: (response?: GmResponse) => void;
  ontimeout?: (response?: GmResponse) => void;
  onabort?: (response?: GmResponse) => void;
}

declare function GM_xmlhttpRequest(details: GmRequest): { abort?: () => void } | void;

interface GmDownloadError {
  error?: string;
  details?: { reason?: string };
}

interface GmDownloadProgress {
  loaded?: number;
  total?: number;
}

interface GmDownloadDetails {
  url: string;
  name: string;
  onprogress?: (progress?: GmDownloadProgress) => void;
  onload?: () => void;
  onerror?: (error?: GmDownloadError) => void;
}

type GmDownload = (details: GmDownloadDetails) => unknown;

declare function GM_download(details: GmDownloadDetails): unknown;
