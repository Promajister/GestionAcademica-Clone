import { Prisma } from '@prisma/client';
import {
  aFechaUtc,
  aTexto,
  diaDeFecha,
} from '../ocupaciones/ocupacion-semanal';

// Un bloque protegido se repite cada semana (fecha null) o es de una sola fecha.
//
// Los de una sola fecha NO son parte de la semana tipo: no cuentan al generar, mover ni
// validar el horario, ni en las vistas que muestran "todas las semanas". Toda consulta que
// arme la semana tipo debe incluir SOLO_SEMANALES.
export const SOLO_SEMANALES = {
  fecha: null,
} satisfies Prisma.BloqueProtegidoWhereInput;

// Los que rigen un día con fecha conocida: los semanales de ese día y los de esa fecha
// (el llamador filtra además por id_dia)
export const vigentesEnFecha = (fecha: Date) =>
  ({
    OR: [{ fecha: null }, { fecha }],
  }) satisfies Prisma.BloqueProtegidoWhereInput;

const DIAS_HABILES = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];

// Lee YYYY-MM-DD y deduce el día de la semana. Devuelve un mensaje si no sirve
export function leerFechaProtegido(
  texto: string,
): { fecha: Date; dia: string } | { error: string } {
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(texto) ? aFechaUtc(texto) : null;
  // Comparar el texto descarta fechas que no existen (ej. 2026-02-31)
  if (!fecha || Number.isNaN(fecha.getTime()) || aTexto(fecha) !== texto) {
    return { error: 'La fecha debe existir y tener formato YYYY-MM-DD' };
  }
  const dia = diaDeFecha(texto);
  if (!DIAS_HABILES.includes(dia)) {
    return { error: 'La fecha debe ser de lunes a viernes' };
  }
  return { fecha, dia };
}
