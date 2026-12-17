// Búsqueda de personas por nombre (HOR-119 y HOR-120).
// - No distingue mayúsculas ni tildes: "nunez" encuentra a "Núñez".
// - Cada palabra escrita se busca por separado, en cualquier orden: "juan perez" encuentra a
//   "Juan Carlos Pérez Soto", aunque tenga segundo nombre o segundo apellido.

export function normalizarTexto(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

// true si cada palabra de la consulta aparece en alguno de los textos. Sin consulta, todo coincide
export function coincideNombre(consulta: string | null | undefined, ...textos: (string | null | undefined)[]): boolean {
  const palabras = normalizarTexto(consulta).split(' ').filter(Boolean);
  if (!palabras.length) return true;
  const donde = textos.map(normalizarTexto).join(' ');
  return palabras.every((p) => donde.includes(p));
}
