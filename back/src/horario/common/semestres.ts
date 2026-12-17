// Fechas de clases de cada semestre (MM-DD, del año en curso). Es el ÚNICO lugar donde se
// definen: cambiarlas aquí ajusta el rango de semanas de la consulta semanal (OCU-F03).
//
// SUPUESTO pendiente de confirmar con el calendario académico oficial de la UTA: ni el
// repositorio ni la planificación del proyecto traen estas fechas.
export const FECHAS_SEMESTRE: Record<1 | 2, { inicio: string; fin: string }> = {
  1: { inicio: '03-09', fin: '07-17' },
  2: { inicio: '08-10', fin: '12-18' },
};

export interface RangoSemestre {
  inicio: string; // YYYY-MM-DD
  fin: string; // YYYY-MM-DD
}

export const rangoSemestre = (year: number, periodo: 1 | 2): RangoSemestre => ({
  inicio: `${year}-${FECHAS_SEMESTRE[periodo].inicio}`,
  fin: `${year}-${FECHAS_SEMESTRE[periodo].fin}`,
});
