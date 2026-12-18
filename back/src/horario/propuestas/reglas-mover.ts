// GEN-F02: reglas para mover a mano una sesión del BORRADOR (arrastrarla o cambiarle la sala).
//
// Una sesión son los bloques seguidos de un curso en un día (normalmente un par: B1-B2).
// Se mueve completa. Estas reglas deciden si el destino se RECHAZA; lo que solo se
// advierte (cruce de docente, bloque protegido, docente sin disponibilidad) lo informan
// los validadores después de mover, y los cruces bloquean el Guardar.
//
// Se rechaza:
//   R1. Destino fuera de la grilla o que no es un par alineado (B1-B2, B3-B4...)
//   R2. La sala está ocupada en alguno de los bloques (borrador del plan, otros planes,
//       asignaturas externas o una reserva de sala)
//   R3. Hay otra clase del mismo plan y nivel en esos bloques (los estudiantes chocarían),
//       salvo que sea otro grupo de la misma asignatura. Incluye al mismo curso: no
//       puede quedar dos veces en el mismo bloque
//   R4. La sala no tiene capacidad para los inscritos (si el curso tiene inscritos)
//
// A diferencia del generador, a mano SÍ se permite dejar dos sesiones del mismo curso
// el mismo día (en bloques distintos).
//
// `destinosDeSesion` aplica estas mismas reglas a todos los lugares posibles de una
// sesión, para marcar en la grilla dónde se puede soltar antes de arrastrar.

export type OrigenOcupacion = 'INTERNA' | 'EXTERNA' | 'RESERVA';

// Un bloque ya ocupado (sin la sesión que se está moviendo)
export interface OcupacionMover {
  origen: OrigenOcupacion;
  id_curso: number | null; // null en una reserva de sala
  id_plan: number | null;
  nivel: number | null;
  codigo: string;
  grupo: string;
  nombre: string;
  id_dia: number;
  id_bloque: number;
  id_sala: number | null;
  sala: string | null;
  // Docentes de la clase (para advertir cruces de docente al buscar destinos)
  docentes?: number[];
}

export interface SesionAMover {
  id_curso: number;
  id_plan: number;
  nivel: number;
  codigo: string;
  grupo: string;
  inscritos: number;
}

export interface DestinoMover {
  id_dia: number;
  dia: string; // nombre para los mensajes (ej. "Lunes")
  bloques: number[]; // bloques que ocuparía, en orden
  id_sala: number;
  sala: string;
  capacidad: number;
}

const ULTIMO_BLOQUE = 12;

const rango = (bloques: number[]) =>
  bloques.length === 1
    ? `B${bloques[0]}`
    : `B${bloques[0]}–B${bloques[bloques.length - 1]}`;

// Los bloques de una sesión deben quedar dentro del mismo par: (1,2), (3,4), ...
export function esParAlineado(bloques: number[]): boolean {
  if (bloques.length === 0 || bloques.length > 2) return false;
  if (bloques.some((b) => b < 1 || b > ULTIMO_BLOQUE)) return false;
  const par = Math.ceil(bloques[0] / 2);
  return bloques.every((b, i) => b === bloques[0] + i && Math.ceil(b / 2) === par);
}

// Devuelve el motivo del rechazo, o null si la sesión se puede dejar en el destino
export function choqueAlMover(
  sesion: SesionAMover,
  destino: DestinoMover,
  ocupacion: OcupacionMover[],
): string | null {
  const lugar = `${destino.dia} ${rango(destino.bloques)}`;

  // R1
  if (!esParAlineado(destino.bloques)) {
    return 'No se puede mover: la sesión debe quedar en un par de bloques alineado (B1–B2, B3–B4…)';
  }

  const enDestino = ocupacion.filter(
    (o) => o.id_dia === destino.id_dia && destino.bloques.includes(o.id_bloque),
  );

  // R2
  const salaOcupada = enDestino.find((o) => o.id_sala === destino.id_sala);
  if (salaOcupada) {
    const quien =
      salaOcupada.origen === 'RESERVA'
        ? `la reserva «${salaOcupada.nombre}»`
        : `${salaOcupada.codigo} ${salaOcupada.nombre}`;
    return `No se puede mover: ${destino.sala} está ocupada el ${lugar} por ${quien}`;
  }

  // R3
  const mismoNivel = enDestino.find(
    (o) =>
      o.origen !== 'RESERVA' &&
      o.id_plan === sesion.id_plan &&
      o.nivel === sesion.nivel &&
      !(o.codigo === sesion.codigo && o.grupo !== sesion.grupo),
  );
  if (mismoNivel) {
    return `No se puede mover: el ${lugar} choca con ${mismoNivel.codigo} ${mismoNivel.nombre}, del mismo nivel`;
  }

  // R4
  if (sesion.inscritos > 0 && destino.capacidad < sesion.inscritos) {
    return `No se puede mover: ${destino.sala} tiene capacidad ${destino.capacidad} y el curso tiene ${sesion.inscritos} inscritos`;
  }

  return null;
}

// ---------------------------------------------------------------------------
// Destinos posibles de una sesión (para marcarlos al arrastrar)
// ---------------------------------------------------------------------------

export interface SalaMover {
  id_sala: number;
  nombre: string;
  capacidad: number;
}

export interface DocenteMover {
  id_usuario: number;
  nombre: string;
  contrato: string;
  disponibilidad: Set<string>; // claves "id_dia|id_bloque"
}

// VALIDO: se puede soltar dejando la sala actual.
// CAMBIA_SALA: la sala actual no sirve ahí (ocupada o chica), pero otra sí: al soltar
// se usa `id_sala` (la más pequeña que alcanza para los inscritos).
export type EstadoDestino = 'VALIDO' | 'CAMBIA_SALA';

export interface DestinoSesion {
  dia: string; // clave del día (LUNES, MARTES...)
  id_dia: number;
  bloque_inicio: number;
  estado: EstadoDestino;
  id_sala: number;
  sala: string;
  // Lo que se advierte sin rechazar: cruce de docente, bloque protegido, sin disponibilidad
  avisos: string[];
  // Deja un cruce de docente: se puede mover, pero así no se puede guardar
  cruce_docente: boolean;
}

export interface EntradaDestinos {
  sesion: SesionAMover;
  largo: number; // bloques de la sesión (1 o 2)
  actual: { id_dia: number; bloque_inicio: number; id_sala: number };
  dias: { id_dia: number; clave: string; nombre: string }[];
  salas: SalaMover[]; // salas de clases activas
  docentes: DocenteMover[];
  ocupacion: OcupacionMover[]; // sin las filas de la propia sesión
  // Bloques protegidos que alcanzan al curso (sin las reservas de sala, que van en ocupacion)
  protegidos: { id_dia: number; id_bloque: number; nombre: string }[];
}

// Todos los (día, bloque inicial) donde la sesión podría quedar, salvo donde está.
// Un destino rechazado con todas las salas no se incluye.
export function destinosDeSesion(e: EntradaDestinos): DestinoSesion[] {
  const porBloque = new Map<string, OcupacionMover[]>();
  for (const o of e.ocupacion) {
    const k = `${o.id_dia}|${o.id_bloque}`;
    const lista = porBloque.get(k);
    if (lista) lista.push(o);
    else porBloque.set(k, [o]);
  }
  const salaActual = e.salas.find((s) => s.id_sala === e.actual.id_sala);
  const alternativas = e.salas
    .filter((s) => s.id_sala !== e.actual.id_sala)
    .sort((a, b) => a.capacidad - b.capacidad || a.nombre.localeCompare(b.nombre));
  const idsDocentes = new Set(e.docentes.map((d) => d.id_usuario));

  const resultado: DestinoSesion[] = [];
  for (const dia of e.dias) {
    for (let inicio = 1; inicio + e.largo - 1 <= ULTIMO_BLOQUE; inicio++) {
      const bloques = Array.from({ length: e.largo }, (_, i) => inicio + i);
      if (!esParAlineado(bloques)) continue;
      if (dia.id_dia === e.actual.id_dia && inicio === e.actual.bloque_inicio) continue;

      const enDestino = bloques.flatMap((b) => porBloque.get(`${dia.id_dia}|${b}`) ?? []);
      const prueba = (s: SalaMover) =>
        choqueAlMover(
          e.sesion,
          {
            id_dia: dia.id_dia,
            dia: dia.nombre,
            bloques,
            id_sala: s.id_sala,
            sala: s.nombre,
            capacidad: s.capacidad,
          },
          enDestino,
        ) === null;

      let estado: EstadoDestino;
      let sala: SalaMover | undefined;
      if (salaActual && prueba(salaActual)) {
        estado = 'VALIDO';
        sala = salaActual;
      } else {
        sala = alternativas.find(prueba);
        if (!sala) continue;
        estado = 'CAMBIA_SALA';
      }

      // Avisos (no rechazan)
      const avisos: string[] = [];
      const ocupados = new Set(
        enDestino
          .flatMap((o) => o.docentes ?? [])
          .filter((id) => idsDocentes.has(id)),
      );
      for (const d of e.docentes.filter((x) => ocupados.has(x.id_usuario))) {
        avisos.push(`${d.nombre} tiene otra clase a esa hora (cruce de docente: no se podrá guardar)`);
      }
      avisos.push(...docentesSinDisponibilidad(e.docentes, { id_dia: dia.id_dia, dia: dia.nombre, bloques }));
      const protegidos = [
        ...new Set(
          e.protegidos
            .filter((p) => p.id_dia === dia.id_dia && bloques.includes(p.id_bloque))
            .map((p) => p.nombre),
        ),
      ];
      for (const nombre of protegidos) avisos.push(`Cae en el bloque protegido «${nombre}»`);

      resultado.push({
        dia: dia.clave,
        id_dia: dia.id_dia,
        bloque_inicio: inicio,
        estado,
        id_sala: sala.id_sala,
        sala: sala.nombre,
        avisos,
        cruce_docente: ocupados.size > 0,
      });
    }
  }
  return resultado;
}

// Advertencia (no rechaza): docentes por horas que no declararon disponibilidad en el destino.
// `disponibilidad` son claves "id_dia|id_bloque" declaradas por cada docente.
export function docentesSinDisponibilidad(
  docentes: { nombre: string; contrato: string; disponibilidad: Set<string> }[],
  destino: Pick<DestinoMover, 'id_dia' | 'dia' | 'bloques'>,
): string[] {
  return docentes
    .filter(
      (d) =>
        d.contrato === 'HORAS' &&
        destino.bloques.some((b) => !d.disponibilidad.has(`${destino.id_dia}|${b}`)),
    )
    .map(
      (d) =>
        `${d.nombre} no declaró disponibilidad el ${destino.dia} ${rango(destino.bloques)}`,
    );
}
