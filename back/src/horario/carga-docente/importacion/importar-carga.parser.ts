// HU "Importar carga docente": lectura de la planilla Excel que entrega el sistema
// de la universidad (consulta de sílabus). Funciones puras: no tocan la base de datos,
// así se prueban solas (importar-carga.parser.spec.ts).
//
// Formato de la planilla (HOR-110)
// --------------------------------
// Una hoja con la fila de encabezados "#", "Cursos", "Docente", "Carreras", "Inscritos".
//
//   Cursos    "HG068-C-A INTRODUCCION A LA HISTORIA (4 HRS.)"
//             código HG068 · tipo C (cátedra) / T (taller) / L (laboratorio) · grupo A
//             · nombre · horas del curso
//   Docente   "JAMETT IBARRA, CHRISTIAN RODRIGO 4-CONV"
//             apellidos, nombres · horas · contrato (JC, CONV, TRAN, ETR)
//             Vacío: el curso no tiene docente.
//             "MARGARUCCI , IVANNA 4-EQUI [HG079-C-A]": equivalencia (se dicta junto
//             con otro curso). Por ahora se omite como formato no reconocido.
//   Carreras  "311-PEDAGOGÍA EN HISTORIA, GEOGRAFÍA Y CIENCIAS SOCIALES" · código 311
//   Inscritos número
//
// Un curso dictado para dos carreras ocupa dos filas con las columnas #, Cursos, Docente
// e Inscritos combinadas; la segunda fila solo aporta otra carrera ("continuación").
//
// Qué se omite aquí (con su fila y motivo): curso, docente, carrera o inscritos con
// formato no reconocido (las equivalencias cuentan como docente con formato no reconocido). Lo que depende de la base de datos
// (asignatura, malla, docente registrado) lo decide el servicio.

export type TipoCursoPlanilla = 'CATEDRA' | 'TALLER' | 'LABORATORIO';

const TIPOS: Record<string, TipoCursoPlanilla> = {
  C: 'CATEDRA',
  T: 'TALLER',
  L: 'LABORATORIO',
};

// Una fila tal como viene del Excel (valores ya convertidos a texto o número)
export interface FilaCruda {
  fila: number; // número de fila en Excel
  curso: string | null;
  docente: string | null;
  carrera: string | null;
  inscritos: string | number | null;
  // La celda de Cursos está combinada con la fila de arriba
  continuacion: boolean;
}

export interface DocentePlanilla {
  texto: string; // nombre como viene ("JAMETT IBARRA, CHRISTIAN RODRIGO")
  tokens: string[]; // nombre normalizado para buscarlo
  horas: number;
  contrato: string; // JC, CONV, TRAN, ETR...
}

export interface CursoPlanilla {
  clase: 'CURSO';
  fila: number;
  texto_curso: string;
  codigo: string;
  tipo: TipoCursoPlanilla;
  grupo: string;
  nombre: string;
  horas: number;
  docente: DocentePlanilla | null;
  carreras: string[]; // códigos, en el orden de la planilla
  inscritos: number;
}

export interface FilaOmitida {
  clase: 'OMITIDA';
  fila: number;
  texto_curso: string | null;
  motivo: string;
}

export type FilaLeida = CursoPlanilla | FilaOmitida;

const RE_CURSO = /^([A-Z]{2,4}\d{2,4})-([A-Z])-([A-Z0-9]+)\s+(.+?)\s*\(\s*(\d+)\s*HRS?\.?\s*\)\s*$/i;
const RE_EQUIVALENCIA = /\d+\s*-\s*EQUI\s*\[\s*([^\]]+?)\s*\]/i;
const RE_DOCENTE = /^(.+?)\s+(\d+)\s*-\s*([A-Z]+)\s*$/i;
const RE_CARRERA = /^\s*(\d+)\s*-/;

const limpio = (v: string | null | undefined) => (v ?? '').replace(/\s+/g, ' ').trim();

// Nombre sin tildes ni mayúsculas, en palabras ordenadas: el orden
// "APELLIDOS, NOMBRES" de la planilla da igual frente al "Nombres Apellidos" del sistema
export function tokensNombre(nombre: string): string[] {
  return nombre
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-zñ\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .sort();
}

export function leerDocente(
  texto: string,
): DocentePlanilla | { equivalencia: string } | null {
  const t = limpio(texto);
  const equi = RE_EQUIVALENCIA.exec(t);
  if (equi) return { equivalencia: equi[1] };
  const m = RE_DOCENTE.exec(t);
  if (!m) return null;
  const nombre = limpio(m[1]).replace(/\s*,\s*$/, '');
  const tokens = tokensNombre(nombre);
  if (tokens.length === 0) return null;
  return {
    texto: nombre,
    tokens,
    horas: Number(m[2]),
    contrato: m[3].toUpperCase(),
  };
}

export function leerPlanilla(filas: FilaCruda[]): FilaLeida[] {
  const resultado: FilaLeida[] = [];
  let anterior: CursoPlanilla | null = null;

  for (const f of filas) {
    const textoCurso = limpio(f.curso);
    const textoDocente = limpio(f.docente);
    const textoCarrera = limpio(f.carrera);

    // Fila vacía
    if (!textoCurso && !textoDocente && !textoCarrera) continue;

    // Continuación: otra carrera del curso de arriba
    if (f.continuacion || (!textoCurso && textoCarrera)) {
      const codigo = RE_CARRERA.exec(textoCarrera)?.[1];
      if (anterior && codigo && !anterior.carreras.includes(codigo)) {
        anterior.carreras.push(codigo);
      }
      continue;
    }
    anterior = null;

    const omitir = (motivo: string) =>
      resultado.push({
        clase: 'OMITIDA',
        fila: f.fila,
        texto_curso: textoCurso || null,
        motivo,
      });

    // Curso
    const c = RE_CURSO.exec(textoCurso);
    if (!c) {
      omitir(`Formato de curso no reconocido: "${textoCurso}"`);
      continue;
    }
    const tipo = TIPOS[c[2].toUpperCase()];
    if (!tipo) {
      omitir(`Tipo de curso "${c[2]}" desconocido (se espera C, T o L)`);
      continue;
    }

    // Docente
    let docente: DocentePlanilla | null = null;
    if (textoDocente) {
      const d = leerDocente(textoDocente);
      if (!d) {
        omitir(`Formato de docente no reconocido: "${textoDocente}"`);
        continue;
      }
      // Equivalencia: se dicta junto con otro curso, así que no se carga aparte (contaría dos
      // veces las horas del docente)
      if ('equivalencia' in d) {
        omitir(
          `Equivalencia: se dicta junto con ${d.equivalencia}, no se carga aparte`,
        );
        continue;
      }
      docente = d;
    }

    // Carrera
    const carrera = RE_CARRERA.exec(textoCarrera)?.[1];
    if (!carrera) {
      omitir(
        textoCarrera
          ? `Carrera no reconocida: "${textoCarrera}"`
          : 'La fila no indica la carrera',
      );
      continue;
    }

    // Inscritos (vacío = 0)
    const inscritos =
      f.inscritos === null || f.inscritos === '' ? 0 : Number(f.inscritos);
    if (!Number.isInteger(inscritos) || inscritos < 0) {
      omitir(`Inscritos no válidos: "${f.inscritos}"`);
      continue;
    }

    const curso: CursoPlanilla = {
      clase: 'CURSO',
      fila: f.fila,
      texto_curso: textoCurso,
      codigo: c[1].toUpperCase(),
      tipo,
      grupo: c[3].toUpperCase(),
      nombre: limpio(c[4]),
      horas: Number(c[5]),
      docente,
      carreras: [carrera],
      inscritos,
    };
    resultado.push(curso);
    anterior = curso;
  }
  return resultado;
}

export interface ProfesorBuscable {
  id_usuario: number;
  nombre: string;
}

// Busca al docente de la planilla entre los profesores registrados.
// 1° mismo nombre completo; 2° si no, un único profesor cuyos nombres contengan
// todos los de la planilla o al revés (nombre abreviado en uno de los dos lados).
export function buscarProfesor(
  tokens: string[],
  profesores: ProfesorBuscable[],
): { id_usuario: number } | 'NO_REGISTRADO' | 'AMBIGUO' {
  const clave = tokens.join(' ');
  const conTokens = profesores.map((p) => ({ p, t: tokensNombre(p.nombre) }));

  const exactos = conTokens.filter((x) => x.t.join(' ') === clave);
  if (exactos.length === 1) return { id_usuario: exactos[0].p.id_usuario };
  if (exactos.length > 1) return 'AMBIGUO';

  const contiene = (a: string[], b: string[]) => b.every((w) => a.includes(w));
  // Al menos dos palabras en ambos lados, para no calzar solo por un nombre de pila
  const parciales = conTokens.filter(
    (x) =>
      x.t.length >= 2 &&
      tokens.length >= 2 &&
      (contiene(x.t, tokens) || contiene(tokens, x.t)),
  );
  if (parciales.length === 1) return { id_usuario: parciales[0].p.id_usuario };
  if (parciales.length > 1) return 'AMBIGUO';
  return 'NO_REGISTRADO';
}
