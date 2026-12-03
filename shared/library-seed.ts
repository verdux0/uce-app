// Contenido de EJEMPLO de la Biblioteca (lo usan `npm run seed:demo` y la demo de GitHub Pages).
// Los enlaces son públicos: canales oficiales de uce.es (D-009) y clásicos del Archivo Marxista en Internet.
// Los modelos internos no traen fichero: se sustituyen subiendo el PDF oficial desde la Biblioteca.
export type LibraryCategory = 'publications' | 'posters' | 'templates' | 'graphics' | 'training' | 'other';

/** [título, categoría, enlace o null, descripción] */
export const LIBRARY_SEED: [string, LibraryCategory, string | null, string][] = [
  [
    'Manifiesto del Partido Comunista',
    'publications',
    'https://www.marxists.org/espanol/m-e/1840s/48-manif.htm',
    'K. Marx y F. Engels (1848). Texto completo en castellano en el Archivo Marxista en Internet.',
  ],
  [
    'Obras de Marx y Engels',
    'publications',
    'https://www.marxists.org/espanol/m-e/index.htm',
    'Índice de obras en castellano: El Capital, Crítica del Programa de Gotha, Anti-Dühring…',
  ],
  [
    'Obras de Lenin',
    'publications',
    'https://www.marxists.org/espanol/lenin/index.htm',
    'Índice de obras en castellano: El Estado y la revolución, ¿Qué hacer?, El imperialismo…',
  ],
  [
    'Web de UCE',
    'publications',
    'https://uce.es/',
    'Web oficial: comunicados, artículos y sedes.',
  ],
  [
    'Canal De Verdad TV',
    'graphics',
    'https://www.youtube.com/@DeVerdadTelevision',
    'Vídeos, entrevistas y emisiones para difundir en redes.',
  ],
  [
    'Política de privacidad de UCE',
    'other',
    'https://uce.es/politica-privacidad/',
    'Para explicar en la mesa para qué se usan los datos de contacto y las firmas.',
  ],
  [
    'Guía rápida de la mesa informativa',
    'training',
    null,
    '1) Apúntate en la app y llega 15 min antes. 2) Material: periódicos, propaganda, hojas de firmas y bolígrafos. ' +
      '3) Pide siempre el consentimiento antes de apuntar un contacto. 4) Nunca apuntes el DNI completo. ' +
      '5) Registra cada firma, venta y contacto en la app al momento.',
  ],
  [
    'Modelo de hoja de firmas en papel',
    'templates',
    null,
    'EJEMPLO: sustituir por el modelo oficial de cada campaña (subir el PDF desde «Editar»).',
  ],
  [
    'Cartel genérico de la agrupación',
    'posters',
    null,
    'EJEMPLO: sube aquí el cartel en PDF o imagen para imprimirlo antes de la mesa.',
  ],
];
