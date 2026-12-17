import { DiaSemana } from '../../services/horario-api.service';

// A quién alcanza un bloque protegido
export function formatoAlcanceTexto(bp: {
  alcance: string;
  codigo_carrera?: string | null;
  semestre?: number | null;
  contrato?: string | null;
  profesor?: {
    usuario?: { nombre: string } | null;
  } | null;
  sala?: { nombre: string } | null;
}): string {
  switch (bp.alcance) {
    case 'UNIVERSIDAD':
      return 'Universidad';
    case 'FACULTAD':
      return 'Facultad';
    case 'CARRERA':
      return `Carrera ${bp.codigo_carrera ?? ''}`.trim();
    case 'ESTUDIANTES':
      return `Estudiantes ${bp.codigo_carrera ?? ''} (${bp.semestre ?? ''}° sem)`.trim();
    case 'PRACTICA_PREPRACTICA':
      return `Práctica ${bp.semestre ?? ''}° semestre (${bp.codigo_carrera ?? ''})`.trim();
    case 'ACADEMICOS':
      return bp.contrato ? `Académicos (${bp.contrato})` : 'Todos los académicos';
    case 'ACADEMICO_INDIVIDUAL':
      return bp.profesor?.usuario?.nombre
        ? `Docente: ${bp.profesor.usuario.nombre}`
        : 'Académico individual';
    case 'SALA':
      return bp.sala?.nombre ? `Reserva: ${bp.sala.nombre}` : 'Reserva de sala';
    default:
      return bp.alcance;
  }
}

// Las fechas son texto YYYY-MM-DD: se calculan en UTC para que la zona horaria no corra el día
const enUtc = (fecha: string) => new Date(`${fecha}T00:00:00Z`);

const DIAS: (DiaSemana | null)[] = [null, 'LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', null];

// Día de la semana de una fecha; null si es sábado, domingo o no es válida
export function diaDeFecha(fecha: string): DiaSemana | null {
  const d = enUtc(fecha);
  return Number.isNaN(d.getTime()) ? null : DIAS[d.getUTCDay()];
}

// "martes, 15 de diciembre de 2026"
export function fechaLarga(fecha: string): string {
  const d = enUtc(fecha);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('es-CL', { dateStyle: 'full', timeZone: 'UTC' }).format(d);
}
