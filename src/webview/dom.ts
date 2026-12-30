/** Ayudas para construir la interfaz sin insertar HTML a partir de texto del modelo. */
export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

export function el(tag: string, attrs: Record<string, string>, ...children: (Node | string)[]): HTMLElement {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

export function slider(
  label: string, min: number, max: number, value: number, digits: number, onInput: (v: number) => void
): HTMLElement[] {
  const input = el('input', {
    type: 'range', min: String(min), max: String(max), step: 'any', 'aria-label': label
  }) as HTMLInputElement;
  input.value = String(value);
  const output = el('output', {}, value.toFixed(digits));
  input.addEventListener('input', () => {
    output.textContent = Number(input.value).toFixed(digits);
    onInput(Number(input.value));
  });
  return [el('label', { title: label }, label), input, output];
}

export function dropdown(label: string, items: string[], value: number, onChange: (i: number) => void): HTMLElement[] {
  const select = el('select', { 'aria-label': label },
    ...items.map((name, i) => el('option', { value: String(i) }, name))) as HTMLSelectElement;
  select.value = String(value);
  select.addEventListener('change', () => onChange(Number(select.value)));
  return [el('label', { title: label }, label), select];
}

export function colorInput(label: string, value: string, onInput: (v: string) => void): HTMLElement[] {
  const input = el('input', { type: 'color', 'aria-label': label }) as HTMLInputElement;
  input.value = value;
  input.addEventListener('input', () => onInput(input.value));
  return [el('label', {}, label), input];
}

export function optionRow(index: number, label: string, detail: string, selected: boolean): HTMLElement {
  return el(
    'div',
    { class: 'row', role: 'option', 'data-index': String(index), 'aria-selected': String(selected) },
    el('span', {}, label), el('span', {}, detail)
  );
}

/** Lista con selección por clic o con las flechas del teclado. */
export function listbox(list: HTMLElement, onSelect: (index: number) => void): void {
  list.addEventListener('click', e => {
    const row = (e.target as HTMLElement).closest<HTMLElement>('[data-index]');
    if (row) onSelect(Number(row.dataset.index));
  });
  list.addEventListener('keydown', e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const rows = [...list.children] as HTMLElement[];
    const at = rows.findIndex(r => r.getAttribute('aria-selected') === 'true');
    const next = rows[at < 0 ? 0 : at + (e.key === 'ArrowDown' ? 1 : -1)];
    if (!next) return;
    onSelect(Number(next.dataset.index));
    next.scrollIntoView({ block: 'nearest' });
  });
}

export function markSelected(list: HTMLElement, index: number | null): void {
  for (const row of list.children) {
    row.setAttribute('aria-selected', String(Number((row as HTMLElement).dataset.index) === index));
  }
}

export function definitionList(rows: [string, string | number][]): HTMLElement[] {
  return rows.flatMap(([k, v]) => [el('dt', {}, k), el('dd', {}, String(v))]);
}

export function formatNumber(n: number): string {
  return String(Math.round(n * 100) / 100);
}
