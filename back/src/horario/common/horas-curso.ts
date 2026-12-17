import { TipoCurso } from '@prisma/client';

// Horas semanales de un curso según su tipo. Es el mismo criterio del generador del horario y
// del botón "Asignar total" de Carga docente
export const horasSemanalesDelCurso = (
  tipo: TipoCurso,
  asignatura: {
    catedraSemanal: number;
    tallerSemanal: number;
    labSemanal: number;
  },
): number => {
  if (tipo === TipoCurso.TALLER) return asignatura.tallerSemanal ?? 0;
  if (tipo === TipoCurso.LABORATORIO) return asignatura.labSemanal ?? 0;
  return asignatura.catedraSemanal ?? 0;
};
