import { Actividad } from '../propuestas/actividades';
import { BLOQUES_PEDAGOGICOS } from '../common/grilla';
import { TipoHoja } from './dto/emision.dto';

// HOR-99: lógica pura de la hoja de horario (sin base de datos)

export interface FiltroHoja {
  tipo: TipoHoja;
  id: number;
  nivel?: number;
}

// Clases que van en la hoja: las mismas que muestra Grilla semanal con ese filtro
export const actividadesDeHoja = (
  actividades: Actividad[],
  f: FiltroHoja,
): Actividad[] =>
  actividades.filter((a) => {
    if (f.tipo === 'SALA') return a.id_sala === f.id;
    if (f.tipo === 'PROFESOR') {
      return a.docentes.some((d) => d.id_usuario === f.id);
    }
    return a.id_plan === f.id && a.nivel === f.nivel;
  });

// De qué horario salen las clases propias de la hoja (las externas no tienen estado)
export const estadoDeHoja = (
  actividades: Actividad[],
): 'ACTIVO' | 'PROPUESTA' | 'MIXTO' | null => {
  const estados = new Set(
    actividades.map((a) => a.estado).filter((e) => e != null),
  );
  if (estados.size === 0) return null;
  if (estados.size > 1) return 'MIXTO';
  return [...estados][0] as 'ACTIVO' | 'PROPUESTA';
};

// La hoja del departamento tiene una fila por cada par de bloques: 1-2, 3-4...
export const FILAS_HOJA = Array.from(
  { length: BLOQUES_PEDAGOGICOS.length / 2 },
  (_, i) => {
    const [a, b] = BLOQUES_PEDAGOGICOS.slice(i * 2, i * 2 + 2);
    return {
      bloque_inicio: a.numero,
      bloque_fin: b.numero,
      hora_inicio: a.hora_inicio,
      hora_fin: b.hora_fin,
      jornada: a.jornada,
    };
  },
);
