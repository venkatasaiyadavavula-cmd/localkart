export type ApiErrorContext = 'upload' | 'video' | 'document' | 'bulk' | 'storage';

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' ? value as Record<string, unknown> : undefined;
}

function safeMessage(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    const messages = value.map(safeMessage).filter((message): message is string => !!message);
    return messages.length ? messages.join('; ') : undefined;
  }
  if (typeof value !== 'string') return undefined;
  const message = value.trim();
  if (!message || /<\/?[a-z][^>]*>/i.test(message) || message.length > 500) return undefined;
  return message;
}

export function getApiStatus(error: unknown): number | undefined {
  const status = record(record(error)?.response)?.status ?? record(error)?.status;
  return typeof status === 'number' ? status : undefined;
}

/** Read Nest/axios/fetch errors without exposing HTML, stack traces or signed URLs. */
export function getApiErrorMessage(error: unknown, fallback = 'Something went wrong. Please try again.', context?: ApiErrorContext): string {
  const outer = record(error);
  const response = record(outer?.response);
  const data = record(response?.data) ?? record(outer?.data);
  const status = getApiStatus(error);
  const message = safeMessage(data?.message) ?? safeMessage(data?.error) ?? safeMessage(response?.data) ?? safeMessage(outer?.data) ?? safeMessage(outer?.message);
  const code = outer?.code;
  const generic = !message || /^(?:(?:413 )?Request Entity Too Large|(?:504 )?Gateway Timeout|(?:408 )?Request Timeout|(?:503 )?Service Unavailable|(?:502 )?Bad Gateway|Network Error|Failed to fetch|Load failed|Request failed with status code \d+|timeout of \d+ms exceeded|Internal server error|Internal Server Error|Payload Too Large|File too large)$/i.test(message);
  const displayMessage = message?.replace(/https?:\/\/\S+/gi, '[link]');

  if (status === 413) {
    if (message && !generic) return displayMessage!;
    if (context === 'video') return 'This video is too large. The maximum is 200 MB per video; try a smaller file.';
    if (context === 'bulk') return 'This spreadsheet is too large. The maximum is 5 MB.';
    if (context === 'upload' || context === 'document') return 'The file is too large. The maximum is 50 MB per file; try a smaller file.';
    return 'The server rejected the upload because it is too large. Try a smaller file.';
  }
  if (status === 408 || status === 504 || code === 'ECONNABORTED' || code === 'ETIMEDOUT' || outer?.name === 'AbortError' || outer?.name === 'TimeoutError') {
    if (message && !generic) return displayMessage!;
    return context === 'video' || context === 'storage' || context === 'upload' || context === 'document' || context === 'bulk'
      ? 'The upload timed out. Check your connection and try again, or use a smaller file.'
      : 'The request timed out. Please try again.';
  }
  if (status === 429) return message && !generic ? displayMessage! : 'Too many requests. Please wait a moment and try again.';
  if (status && status >= 500) return message && !generic ? displayMessage! : 'Server error. Please try again later.';
  if (message && !generic) return displayMessage!;
  if (message && /^(?:Network Error|Failed to fetch|Load failed)$/i.test(message)) {
    return context === 'storage'
      ? 'Could not reach file storage. Check your connection and try again.'
      : 'Could not reach the server. Check your connection and try again.';
  }
  return fallback;
}
