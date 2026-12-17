import { AlcanceBloqueProtegido, TipoContrato } from '@prisma/client';

// Reglas de alcance de los bloques protegidos, para los validadores de cruces (GEN-F03/F04).
// (El generador evalúa las mismas reglas en `PropuestasService.armarEntradaGenerador`.)

export interface ProtegidoEntrada {
  id_dia: number;
  id_bloque: number;
  nombre: string;
  alcance: AlcanceBloqueProtegido;
  codigo_carrera: string | null;
  semestre: number | null;
  contrato: TipoContrato | null;
  id_usuario: number | null;
  // Alcance SALA: la sala reservada
  id_sala?: number | null;
}

// Lo que se necesita saber de una clase para decidir si un bloque protegido la alcanza
export interface AfectadoPorProtegido {
  codigo_carrera: string | null;
  nivel: number;
  docentes: { id_usuario: number; contrato: TipoContrato }[];
  // Sala de la clase (para las reservas de sala); sin sala, una reserva no la alcanza
  id_sala?: number | null;
}

// Un bloque protegido afecta a la clase si alcanza a sus estudiantes, a alguno de sus
// docentes o a su sala
export function protegidoAfecta(
  p: Pick<
    ProtegidoEntrada,
    | 'alcance'
    | 'codigo_carrera'
    | 'semestre'
    | 'contrato'
    | 'id_usuario'
    | 'id_sala'
  >,
  c: AfectadoPorProtegido,
): boolean {
  switch (p.alcance) {
    case AlcanceBloqueProtegido.UNIVERSIDAD:
    case AlcanceBloqueProtegido.FACULTAD:
      return true;
    case AlcanceBloqueProtegido.CARRERA:
      return p.codigo_carrera === c.codigo_carrera;
    case AlcanceBloqueProtegido.ESTUDIANTES:
    case AlcanceBloqueProtegido.PRACTICA_PREPRACTICA:
      return p.codigo_carrera === c.codigo_carrera && p.semestre === c.nivel;
    case AlcanceBloqueProtegido.ACADEMICOS:
      return c.docentes.some((d) => !p.contrato || p.contrato === d.contrato);
    case AlcanceBloqueProtegido.ACADEMICO_INDIVIDUAL:
      return c.docentes.some((d) => d.id_usuario === p.id_usuario);
    // Reserva de sala: alcanza a la clase que está en esa sala
    case AlcanceBloqueProtegido.SALA:
      return p.id_sala != null && p.id_sala === c.id_sala;
    default:
      return false;
  }
}
