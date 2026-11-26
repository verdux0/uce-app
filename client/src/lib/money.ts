const eur = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

/** 150 → «1,50 €» */
export const formatEuros = (cents: number) => eur.format(cents / 100);

/** «1,5» / «1.50» / «2» → 150 (o null si no es válido). */
export function parseEuros(text: string): number | null {
  const n = Number(text.trim().replace(/\s|€/g, '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
}

/** 150 → «1,50» (para editar en un campo de texto). */
export const centsToInput = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
