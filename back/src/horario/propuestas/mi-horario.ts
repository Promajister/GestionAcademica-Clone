import { bloquePorNumero } from '../common/grilla';
import { Actividad, EstadoActividad } from './actividades';

// HOR-97: una clase del horario de un docente, lista para mostrar y descargar
export interface ClaseDocente {
  id_curso: number;
  codigo: string;
  nombre: string;
  grupo: string;
  nivel: number;
  codigo_carrera: string | null;
  id_dia: number;
  dia: string;
  bloque_inicio: number;
  bloque_fin: number;
  hora_inicio: string;
  hora_fin: string;
  sala: string | null;
  // De qué horario viene: el vigente (ACTIVO) o la propuesta guardada
  estado: EstadoActividad | null;
}

export type OrigenMiHorario = 'ACTIVO' | 'PROPUESTA' | 'MIXTO' | null;

// HOR-97 CA2: solo las clases en que participa el docente, ordenadas por día y bloque,
// con su sala, día y bloques. Las actividades llegan sin borrador (CA1): por plan, el
// horario vigente o, si no hay, la propuesta guardada.
export function clasesDelDocente(
  actividades: Actividad[],
  idUsuario: number,
): ClaseDocente[] {
  return actividades
    .filter((a) => a.docentes.some((d) => d.id_usuario === idUsuario))
    .sort(
      (a, b) =>
        a.id_dia - b.id_dia ||
        a.bloque_inicio - b.bloque_inicio ||
        a.codigo.localeCompare(b.codigo),
    )
    .map((a) => ({
      id_curso: a.id_curso,
      codigo: a.codigo,
      nombre: a.nombre,
      grupo: a.grupo,
      nivel: a.nivel,
      codigo_carrera: a.codigo_carrera,
      id_dia: a.id_dia,
      dia: a.dia,
      bloque_inicio: a.bloque_inicio,
      bloque_fin: a.bloque_fin,
      hora_inicio: bloquePorNumero(a.bloque_inicio).hora_inicio,
      hora_fin: bloquePorNumero(a.bloque_fin).hora_fin,
      sala: a.sala ?? a.sala_externa,
      estado: a.estado ?? null,
    }));
}

// Qué horario se descarga: vigente, propuesta guardada, mezcla de ambos o nada
export function origenDelHorario(clases: ClaseDocente[]): OrigenMiHorario {
  const estados = new Set(clases.map((c) => c.estado).filter(Boolean));
  if (estados.size === 0) return null;
  if (estados.size > 1) return 'MIXTO';
  return [...estados][0] as 'ACTIVO' | 'PROPUESTA';
}
