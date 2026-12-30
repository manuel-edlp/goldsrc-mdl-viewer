/** Textos de la interfaz: el código está en inglés y la extensión aporta la traducción en <html data-l10n>. */
const translations: Record<string, string> =
  typeof document === 'undefined' ? {} : JSON.parse(document.documentElement.dataset.l10n || '{}');

/** Traduce y reemplaza {0}, {1}… El texto debe ser literal: el test compara cada uno con l10n/. */
export function t(message: string, ...args: (string | number)[]): string {
  return (translations[message] ?? message).replace(/\{(\d+)\}/g, (_, i) => String(args[Number(i)] ?? ''));
}
