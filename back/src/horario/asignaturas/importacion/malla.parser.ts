// Importar asignaturas desde la planilla "Plan de Estudio" de la universidad. Funciones puras.
//
// Formato: fila "Plan de Estudio | <carrera>", fila "Año | 2025 versión 1", encabezados
// "PM | Código | Asignatura | HC | HT | HL | SCT" y, por cada semestre, una fila
// "PRIMERO SEMESTRE" seguida de sus asignaturas.

export type CeldaCruda = string | number | null;

export interface FilaMalla {
  fila: number; // número de fila en Excel
  codigo: string;
  nombre: string;
  semestre: number;
  catedra: number;
  taller: number;
  lab: number;
}

export interface FilaMallaOmitida {
  fila: number;
  texto: string;
  motivo: string;
}

export interface MallaLeida {
  carrera: string | null;
  year: number | null;
  version: string | null;
  filas: FilaMalla[];
  omitidas: FilaMallaOmitida[];
}

export const SEMESTRES_MALLA = [
  'PRIMERO',
  'SEGUNDO',
  'TERCERO',
  'CUARTO',
  'QUINTO',
  'SEXTO',
  'SÉPTIMO',
  'OCTAVO',
  'NOVENO',
  'DÉCIMO',
];

const texto = (c: CeldaCruda | undefined) =>
  String(c ?? '')
    .replace(/\s+/g, ' ')
    .trim();

export const sinTildes = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();

// "PRIMERO SEMESTRE", "Primer semestre", "SEMESTRE 1", "1° SEMESTRE" -> 1
export function semestreDeTitulo(t: string): number | null {
  const s = sinTildes(t);
  if (!/\bSEMESTRE\b/.test(s)) return null;
  const n = /^(?:SEMESTRE\s+(\d{1,2})|(\d{1,2})\s*[°º]?\s*SEMESTRE)$/.exec(s);
  if (n) {
    const valor = Number(n[1] ?? n[2]);
    return valor >= 1 && valor <= 12 ? valor : null;
  }
  const palabra = s.split(' ')[0];
  const i = SEMESTRES_MALLA.findIndex(
    (x) => sinTildes(x) === palabra || sinTildes(x) === `${palabra}O`,
  );
  return i >= 0 ? i + 1 : null;
}

const horas = (c: CeldaCruda | undefined): number | null => {
  const t = texto(c);
  if (t === '') return 0;
  const n = Number(t);
  return Number.isInteger(n) && n >= 0 && n <= 40 ? n : null;
};

// `filas[i]` es la fila i + 1 de Excel
export function leerMalla(filas: CeldaCruda[][]): MallaLeida | null {
  const enc = filas.findIndex((f) => {
    const t = f.map((c) => sinTildes(texto(c)));
    return ['CODIGO', 'ASIGNATURA', 'HC', 'HT', 'HL'].every((x) =>
      t.includes(x),
    );
  });
  if (enc < 0) return null;
  const col = (nombre: string) =>
    filas[enc].findIndex((c) => sinTildes(texto(c)) === nombre);
  const [cCod, cNom, cHc, cHt, cHl] = [
    'CODIGO',
    'ASIGNATURA',
    'HC',
    'HT',
    'HL',
  ].map(col);

  const malla: MallaLeida = {
    carrera: null,
    year: null,
    version: null,
    filas: [],
    omitidas: [],
  };
  for (const f of filas.slice(0, enc)) {
    f.forEach((c, i) => {
      if (sinTildes(texto(c)) === 'PLAN DE ESTUDIO') {
        malla.carrera =
          f
            .slice(i + 1)
            .map(texto)
            .find(Boolean) ?? null;
      }
      const m = /^(\d{4})\s+VERSION\s+(\S+)$/.exec(sinTildes(texto(c)));
      if (m) {
        malla.year = Number(m[1]);
        malla.version = m[2];
      }
    });
  }

  let semestre: number | null = null;
  filas.slice(enc + 1).forEach((f, i) => {
    const fila = enc + 2 + i;
    const llenas = f.map(texto).filter(Boolean);
    if (!llenas.length) return;
    const titulo = semestreDeTitulo(llenas[0]);
    if (titulo && !texto(f[cCod])) {
      semestre = titulo;
      return;
    }
    const codigo = sinTildes(texto(f[cCod])).replace(/[\s-]/g, '');
    const nombre = texto(f[cNom]);
    // Filas de la plantilla que quedaron con solo el número
    if (!codigo && !nombre) return;
    const omitir = (motivo: string) =>
      malla.omitidas.push({
        fila,
        texto: `${codigo} ${nombre}`.trim(),
        motivo,
      });

    if (!/^[A-Z]{2,4}\d{2,4}$/.test(codigo)) {
      return omitir(
        codigo
          ? `Código no reconocido: "${texto(f[cCod])}"`
          : 'Falta el código',
      );
    }
    if (!nombre) return omitir('Falta el nombre de la asignatura');
    if (nombre.length > 190) return omitir('El nombre es demasiado largo');
    if (!semestre) return omitir('La fila no está bajo ningún semestre');
    const [catedra, taller, lab] = [cHc, cHt, cHl].map((c) => horas(f[c]));
    if (catedra === null || taller === null || lab === null) {
      return omitir('Las horas (HC, HT, HL) deben ser números enteros');
    }
    if (catedra + taller + lab === 0)
      return omitir('La asignatura no tiene horas (HC, HT, HL)');
    malla.filas.push({ fila, codigo, nombre, semestre, catedra, taller, lab });
  });
  return malla;
}

// Del departamento: HG y los electivos (XX, YY). El resto la dictan otros departamentos
export const esPropia = (codigo: string) => /^(HG|XX|YY)/.test(codigo);
