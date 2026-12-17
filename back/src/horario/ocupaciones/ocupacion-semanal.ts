import { bloquePorNumero, mismaJornada } from '../common/grilla';
import { RangoSemestre } from '../common/semestres';
import { Actividad, EstadoActividad } from '../propuestas/actividades';

// HOR-63 (OCU-F03): ocupación de una sala en una semana. Funciones puras, sin base de datos
// (pruebas en ocupacion-semanal.spec.ts).
//
// Las fechas se manejan como texto YYYY-MM-DD y se calculan siempre en UTC, igual que se
// guardan (medianoche UTC): así el día de la semana no se corre en la hora de Chile.

const MS_DIA = 24 * 60 * 60 * 1000;

const DIAS_SEMANA = [
  'LUNES',
  'MARTES',
  'MIERCOLES',
  'JUEVES',
  'VIERNES',
  'SABADO',
  'DOMINGO',
] as const;

export type DiaSemana = (typeof DIAS_SEMANA)[number];

export const aFechaUtc = (fecha: string) => new Date(`${fecha}T00:00:00.000Z`);
export const aTexto = (fecha: Date) => fecha.toISOString().slice(0, 10);

export const sumarDias = (fecha: string, dias: number) =>
  aTexto(new Date(aFechaUtc(fecha).getTime() + dias * MS_DIA));

// 0 = lunes ... 6 = domingo
const indiceDia = (fecha: string) => (aFechaUtc(fecha).getUTCDay() + 6) % 7;

export const diaDeFecha = (fecha: string): DiaSemana =>
  DIAS_SEMANA[indiceDia(fecha)];

export const lunesDe = (fecha: string) => sumarDias(fecha, -indiceDia(fecha));

// La fecha de hoy en Chile, sin depender de la zona horaria del servidor
export const hoyEnChile = (ahora = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Santiago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(ahora);

// ---------- Semanas del semestre ----------

export interface SemanaSemestre {
  numero: number;
  lunes: string;
  viernes: string;
}

// De la semana en que parte el semestre a la semana en que termina, ambas incluidas
export function semanasDelSemestre(semestre: RangoSemestre): SemanaSemestre[] {
  const semanas: SemanaSemestre[] = [];
  const ultima = lunesDe(semestre.fin);
  for (
    let lunes = lunesDe(semestre.inicio);
    lunes <= ultima;
    lunes = sumarDias(lunes, 7)
  ) {
    semanas.push({
      numero: semanas.length + 1,
      lunes,
      viernes: sumarDias(lunes, 4),
    });
  }
  return semanas;
}

// La semana que contiene la fecha, o null si queda fuera del semestre
export const semanaDeFecha = (semanas: SemanaSemestre[], fecha: string) =>
  semanas.find((s) => s.lunes === lunesDe(fecha)) ?? null;

// Semana con que se abre la consulta: la de hoy o, fuera del semestre, la más cercana
export function semanaInicial(
  semanas: SemanaSemestre[],
  hoy: string,
): SemanaSemestre {
  if (hoy < semanas[0].lunes) return semanas[0];
  return semanaDeFecha(semanas, hoy) ?? semanas[semanas.length - 1];
}

// HOR-108: semanas a las que se puede avanzar o retroceder (null en los límites)
export function semanasVecinas(
  semanas: SemanaSemestre[],
  semana: SemanaSemestre,
) {
  return {
    anterior: semanas[semana.numero - 2]?.lunes ?? null,
    siguiente: semanas[semana.numero]?.lunes ?? null,
  };
}

export interface DiaDeSemana {
  dia: DiaSemana;
  fecha: string;
  // Fuera del semestre no hay clases (primera o última semana incompleta)
  en_semestre: boolean;
}

// De lunes a viernes, con su fecha
export const diasDeSemana = (
  lunes: string,
  semestre: RangoSemestre,
): DiaDeSemana[] =>
  DIAS_SEMANA.slice(0, 5).map((dia, i) => {
    const fecha = sumarDias(lunes, i);
    return {
      dia,
      fecha,
      en_semestre: semestre.inicio <= fecha && fecha <= semestre.fin,
    };
  });

// ---------- Usos de la sala ----------

interface UsoBase {
  dia: DiaSemana;
  fecha: string;
  bloque_inicio: number;
  bloque_fin: number;
  hora_inicio: string;
  hora_fin: string;
}

export interface UsoClase extends UsoBase {
  tipo: 'CLASE';
  origen: Actividad['origen'];
  id_curso: number;
  codigo: string;
  nombre: string;
  grupo: string;
  nivel: number;
  codigo_carrera: string | null;
  docentes: string[];
  // Clases propias: del horario vigente o de la propuesta guardada. Externas: null
  estado: EstadoActividad | null;
}

// Reserva de la sala (bloque protegido de alcance SALA)
export interface UsoReserva extends UsoBase {
  tipo: 'RESERVA';
  nombre: string;
  // true: se repite cada semana; false: solo esa fecha
  semanal: boolean;
  // HOR-21: quién pidió la reserva de una sola fecha; null en las semanales
  responsable: string | null;
}

// Ocupación de una fecha. HOR-102 agregará aquí el motivo y el responsable
export interface UsoPuntual extends UsoBase {
  tipo: 'PUNTUAL';
}

export type UsoSala = UsoClase | UsoReserva | UsoPuntual;

const horas = (inicio: number, fin: number) => ({
  hora_inicio: bloquePorNumero(inicio).hora_inicio,
  hora_fin: bloquePorNumero(fin).hora_fin,
});

// Une los bloques seguidos con la misma clave, sin cruzar la colación
function agruparBloques<T extends { id_bloque: number }>(
  filas: T[],
  clave: (f: T) => string,
): { fila: T; inicio: number; fin: number }[] {
  const ordenadas = [...filas].sort(
    (a, b) => clave(a).localeCompare(clave(b)) || a.id_bloque - b.id_bloque,
  );
  const grupos: { fila: T; inicio: number; fin: number }[] = [];
  for (const f of ordenadas) {
    const ultimo = grupos[grupos.length - 1];
    if (
      ultimo &&
      clave(ultimo.fila) === clave(f) &&
      f.id_bloque === ultimo.fin + 1 &&
      mismaJornada(ultimo.inicio, f.id_bloque)
    ) {
      ultimo.fin = f.id_bloque;
    } else {
      grupos.push({ fila: f, inicio: f.id_bloque, fin: f.id_bloque });
    }
  }
  return grupos;
}

export function usosPuntuales(
  filas: { fecha: Date; id_bloque: number }[],
): UsoPuntual[] {
  // HOR-102: al agregar motivo y responsable, incluirlos en la clave para no unir
  // ocupaciones distintas que estén en bloques seguidos
  return agruparBloques(filas, (f) => aTexto(f.fecha)).map(
    ({ fila, inicio, fin }) => ({
      tipo: 'PUNTUAL',
      dia: diaDeFecha(aTexto(fila.fecha)),
      fecha: aTexto(fila.fecha),
      bloque_inicio: inicio,
      bloque_fin: fin,
      ...horas(inicio, fin),
    }),
  );
}

// Bloque protegido de una sola fecha que no es reserva de sala (ej. una actividad de la
// carrera): no ocupa la sala, se informa aparte
export interface ActividadFecha extends UsoBase {
  nombre: string;
  alcance: string;
  codigo_carrera: string | null;
  semestre: number | null;
  contrato: string | null;
  docente: string | null;
}

export function actividadesDeFecha(
  filas: (Omit<
    ActividadFecha,
    | 'dia'
    | 'fecha'
    | 'bloque_inicio'
    | 'bloque_fin'
    | 'hora_inicio'
    | 'hora_fin'
  > & { fecha: Date; id_bloque: number })[],
): ActividadFecha[] {
  const clave = (f: (typeof filas)[number]) =>
    [
      aTexto(f.fecha),
      f.nombre,
      f.alcance,
      f.codigo_carrera,
      f.semestre,
      f.contrato,
      f.docente,
    ].join('|');
  return agruparBloques(filas, clave)
    .map(({ fila, inicio, fin }) => ({
      nombre: fila.nombre,
      alcance: fila.alcance,
      codigo_carrera: fila.codigo_carrera,
      semestre: fila.semestre,
      contrato: fila.contrato,
      docente: fila.docente,
      dia: diaDeFecha(aTexto(fila.fecha)),
      fecha: aTexto(fila.fecha),
      bloque_inicio: inicio,
      bloque_fin: fin,
      ...horas(inicio, fin),
    }))
    .sort(
      (a, b) =>
        a.fecha.localeCompare(b.fecha) || a.bloque_inicio - b.bloque_inicio,
    );
}

const ORDEN_TIPO = { CLASE: 0, RESERVA: 1, PUNTUAL: 2 } as const;

// HOR-63 CA2: todo lo que ocupa la sala esa semana. Si dos usos coinciden en un bloque se
// entregan los dos: la vista los muestra juntos, ninguno reemplaza al otro
export function usosDeLaSemana(p: {
  id_sala: number;
  dias: DiaDeSemana[];
  actividades: Actividad[];
  // fecha null: se repite cada semana
  reservas: {
    nombre: string;
    dia: string;
    id_bloque: number;
    fecha: Date | null;
    responsable?: string | null;
  }[];
  puntuales: { fecha: Date; id_bloque: number }[];
}): UsoSala[] {
  const porDia = new Map<string, DiaDeSemana>(p.dias.map((d) => [d.dia, d]));

  const clases = p.actividades
    .filter((a) => a.id_sala === p.id_sala && porDia.get(a.dia)?.en_semestre)
    .map((a): UsoClase => {
      const d = porDia.get(a.dia)!;
      return {
        tipo: 'CLASE',
        dia: d.dia,
        fecha: d.fecha,
        bloque_inicio: a.bloque_inicio,
        bloque_fin: a.bloque_fin,
        ...horas(a.bloque_inicio, a.bloque_fin),
        origen: a.origen,
        id_curso: a.id_curso,
        codigo: a.codigo,
        nombre: a.nombre,
        grupo: a.grupo,
        nivel: a.nivel,
        codigo_carrera: a.codigo_carrera,
        docentes: a.docentes.map((x) => x.nombre),
        estado: a.estado ?? null,
      };
    });

  const reservas = agruparBloques(
    p.reservas.filter(
      (r) =>
        porDia.has(r.dia) &&
        (!r.fecha || porDia.get(r.dia)!.fecha === aTexto(r.fecha)),
    ),
    (r) => `${r.dia}|${r.fecha ? 'fecha' : 'semanal'}|${r.nombre}|${r.responsable ?? ''}`,
  ).map(({ fila, inicio, fin }): UsoReserva => {
    const d = porDia.get(fila.dia)!;
    return {
      tipo: 'RESERVA',
      dia: d.dia,
      fecha: d.fecha,
      bloque_inicio: inicio,
      bloque_fin: fin,
      ...horas(inicio, fin),
      nombre: fila.nombre,
      semanal: !fila.fecha,
      responsable: fila.responsable ?? null,
    };
  });

  return [...clases, ...reservas, ...usosPuntuales(p.puntuales)].sort(
    (a, b) =>
      a.fecha.localeCompare(b.fecha) ||
      a.bloque_inicio - b.bloque_inicio ||
      ORDEN_TIPO[a.tipo] - ORDEN_TIPO[b.tipo],
  );
}
