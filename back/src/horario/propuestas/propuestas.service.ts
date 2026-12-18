import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import {
  AlcanceBloqueProtegido,
  EstadoHorario,
  Prisma,
  TipoContrato,
  TipoCurso,
  TipoOrigen,
  TipoSala,
} from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { PlanPeriodoDto } from './dto/plan-periodo.dto';
import { PeriodoDto, ValidacionDto } from './dto/clases-periodo.dto';
import { MoverSesionDto } from './dto/mover-sesion.dto';
import { SOLO_SEMANALES } from '../common/protegidos-fecha';
import {
  DestinoSesion,
  OcupacionMover,
  choqueAlMover,
  destinosDeSesion,
  docentesSinDisponibilidad,
} from './reglas-mover';
import { protegidoAfecta } from './protegidos';
import {
  Actividad,
  BloqueActividad,
  EstadoActividad,
  agruparActividades,
} from './actividades';
import {
  CruceDocente,
  CruceProtegido,
  CruceSala,
  crucesConProtegidos,
  crucesDeDocente,
  crucesDeSala,
} from './validador';
import { clasesDelDocente, origenDelHorario } from './mi-horario';
import {
  AdvertenciaCurso,
  CursoAGenerar,
  DIAS_GENERACION,
  DiaGeneracion,
  DocenteGen,
  EntradaGenerador,
  ResultadoCurso,
  SesionGenerada,
  claveBloque,
  claveDocente,
  claveSala,
  generarHorario,
} from './generador';

// ---------- Respuesta (contrato con el front) ----------
export interface CursoPropuesta {
  id_curso: number;
  tipo: TipoCurso;
  grupo: string;
  codigo_asignatura: string;
  nombre_asignatura: string;
  nivel: number;
  bloques_requeridos: number;
  inscritos: number;
  docentes: { id_usuario: number; nombre: string; contrato: TipoContrato }[];
  sesiones: SesionGenerada[];
  estado: ResultadoCurso['estado'];
  motivo: ResultadoCurso['motivo'];
  detalle_motivo: string | null;
  advertencias: AdvertenciaCurso[];
}

export interface PropuestaHorarioResponse {
  id_plan: number;
  codigo_carrera: string;
  periodo: number;
  year: number;
  // BORRADOR si hay cambios sin guardar; si no, PROPUESTA guardada; null si no hay nada
  estado: 'BORRADOR' | 'PROPUESTA' | null;
  // Los motivos solo existen justo después de generar (no se guardan)
  con_motivos: boolean;
  niveles: number[]; // niveles del plan que se dictan en el período
  cursos: CursoPropuesta[];
  resumen: {
    total_cursos: number;
    asignados: number;
    parciales: number;
    no_asignados: number;
    sin_docente: number;
    sin_inscritos: number;
  };
  // Advertencia de la generación: asignaturas propias del período sin cursos
  asignaturas_sin_cursos: { codigo: string; nombre: string; nivel: number }[];
  // GEN-F03/F04 sobre el borrador o la propuesta del plan (null si no hay nada).
  // Los cruces de sala y de docente impiden guardar; los de bloques protegidos solo se avisan.
  validacion: ValidacionPlan | null;
  // GEN-F02: avisos del último movimiento (ej. docente sin disponibilidad declarada)
  avisos?: string[];
  // GEN-F02, solo en un BORRADOR: dónde puede soltarse cada sesión, para marcarlo al
  // arrastrar. Clave "id_curso|DIA|bloque_inicio" de la sesión.
  destinos?: Record<string, DestinoSesion[]>;
}

export interface ValidacionPlan {
  cruces_sala: CruceSala[];
  cruces_docente: CruceDocente[];
  cruces_protegido: CruceProtegido[];
  sin_cruces: boolean;
}

// ---------- Consultas reutilizadas ----------
const INCLUDE_CURSO = {
  asignatura: true,
  malla: true,
  cargaDocentes: {
    include: {
      profesor: { include: { usuario: { select: { nombre: true } } } },
    },
  },
} satisfies Prisma.CursoInclude;

type CursoCargado = Prisma.CursoGetPayload<{ include: typeof INCLUDE_CURSO }>;

// Curso de una clase que ocupa un bloque al mover (con sus docentes, para los cruces)
const CURSO_OCUPACION = {
  asignatura: true,
  malla: true,
  cargaDocentes: { select: { id_usuario: true } },
} satisfies Prisma.CursoInclude;

// Curso de una clase ya guardada: asignatura, malla con su plan y docentes
const INCLUDE_CURSO_ACTIVIDAD = {
  asignatura: true,
  malla: { include: { plan: true } },
  cargaDocentes: {
    include: { profesor: { include: { usuario: { select: { nombre: true } } } } },
  },
} satisfies Prisma.CursoInclude;

interface Contexto {
  idPlan: number;
  codigoCarrera: string;
  periodo: number;
  year: number;
  niveles: number[];
  cursos: CursoCargado[]; // cursos propios a planificar
  asignaturasSinCursos: PropuestaHorarioResponse['asignaturas_sin_cursos'];
  diaPorId: Map<number, DiaGeneracion>;
  idPorDia: Map<DiaGeneracion, number>;
}

const ES_DIA_GENERACION = (d: string): d is DiaGeneracion =>
  (DIAS_GENERACION as readonly string[]).includes(d);

// Niveles del período: impares en el primer semestre, pares en el segundo
const nivelEnPeriodo = (nivel: number, periodo: number) =>
  nivel % 2 === (periodo === 1 ? 1 : 0);

// Bloques que pide un curso según su tipo y las horas de la asignatura
const bloquesRequeridos = (c: CursoCargado) =>
  c.tipo === TipoCurso.CATEDRA
    ? c.asignatura.catedraSemanal
    : c.tipo === TipoCurso.TALLER
      ? c.asignatura.tallerSemanal
      : c.asignatura.labSemanal;

const DIA_LEGIBLE: Record<DiaGeneracion, string> = {
  LUNES: 'Lunes',
  MARTES: 'Martes',
  MIERCOLES: 'Miércoles',
  JUEVES: 'Jueves',
  VIERNES: 'Viernes',
};

// Id del curso desde el id de una actividad ("INTERNA-<id_curso>-...")
const cursoDeActividad = (id: string) => Number(id.split('-')[1]);

const DIAS_ORDEN: Record<DiaGeneracion, number> = {
  LUNES: 1,
  MARTES: 2,
  MIERCOLES: 3,
  JUEVES: 4,
  VIERNES: 5,
};

@Injectable()
export class PropuestasService {
  constructor(private readonly prisma: PrismaService) {}

  // El año no se elige: se planifica sobre los cursos del año en curso
  private yearPlanificacion() {
    return new Date().getFullYear();
  }

  // Filtro de los cursos de un plan en un período (para leer/borrar sus filas)
  private filtroCursosPlan(ctx: { idPlan: number; periodo: number; year: number }) {
    return {
      year: ctx.year,
      semestre: ctx.periodo,
      malla: { id_plan: ctx.idPlan },
    } satisfies Prisma.CursoWhereInput;
  }

  // ======================================================================
  // GET /horario/propuestas?id_plan=&periodo=
  // Devuelve el borrador si existe; si no, la propuesta guardada.
  // ======================================================================
  async obtener(dto: PlanPeriodoDto): Promise<PropuestaHorarioResponse> {
    const ctx = await this.cargarContexto(dto);

    for (const estado of [EstadoHorario.BORRADOR, EstadoHorario.PROPUESTA]) {
      const filas = await this.prisma.horario.findMany({
        where: { estado, curso: this.filtroCursosPlan(ctx) },
        include: { sala: true },
      });
      if (filas.length > 0) {
        const resultados = this.resultadosDesdeFilas(ctx, filas);
        return this.responder(ctx, resultados, estado, false);
      }
    }
    return this.responder(ctx, [], null, false);
  }

  // ======================================================================
  // POST /horario/propuestas/generar  { id_plan, periodo }
  // Calcula la propuesta y la guarda como BORRADOR (reemplaza el anterior).
  // ======================================================================
  async generar(dto: PlanPeriodoDto): Promise<PropuestaHorarioResponse> {
    const ctx = await this.cargarContexto(dto);
    const entrada = await this.armarEntradaGenerador(ctx);
    const resultados = generarHorario(entrada);

    const filas: Prisma.HorarioCreateManyInput[] = [];
    for (const r of resultados) {
      for (const s of r.sesiones) {
        for (let b = s.bloque_inicio; b <= s.bloque_fin; b++) {
          filas.push({
            id_curso: r.id_curso,
            id_sala: s.id_sala,
            id_dia: ctx.idPorDia.get(s.dia)!,
            id_bloque: b,
            estado: EstadoHorario.BORRADOR,
          });
        }
      }
    }

    try {
      await this.prisma.$transaction([
        this.prisma.horario.deleteMany({
          where: {
            estado: EstadoHorario.BORRADOR,
            curso: this.filtroCursosPlan(ctx),
          },
        }),
        this.prisma.horario.createMany({ data: filas }),
      ]);
    } catch (e) {
      this.relanzarSiChoque(e);
      throw e;
    }

    return this.responder(ctx, resultados, EstadoHorario.BORRADOR, true);
  }

  // ======================================================================
  // POST /horario/propuestas/guardar  { id_plan, periodo }
  // El borrador pasa a PROPUESTA; la propuesta anterior del plan se elimina.
  // ======================================================================
  async guardar(dto: PlanPeriodoDto): Promise<PropuestaHorarioResponse> {
    const ctx = await this.cargarContexto(dto);
    const filtro = this.filtroCursosPlan(ctx);

    const borrador = await this.prisma.horario.count({
      where: { estado: EstadoHorario.BORRADOR, curso: filtro },
    });
    if (borrador === 0) {
      throw new BadRequestException(
        'No hay un borrador para guardar. Genera una propuesta primero.',
      );
    }

    // GEN-F02: un borrador editado a mano puede tener cruces; con cruces no se guarda
    const v = await this.validarPlan(ctx, EstadoHorario.BORRADOR);
    if (v.cruces_sala.length > 0 || v.cruces_docente.length > 0) {
      throw new BadRequestException(
        `No se puede guardar: hay ${v.cruces_sala.length} cruce(s) de sala y ` +
          `${v.cruces_docente.length} de docente. Mueve las clases para resolverlos.`,
      );
    }

    try {
      await this.prisma.$transaction([
        this.prisma.horario.deleteMany({
          where: { estado: EstadoHorario.PROPUESTA, curso: filtro },
        }),
        this.prisma.horario.updateMany({
          where: { estado: EstadoHorario.BORRADOR, curso: filtro },
          data: { estado: EstadoHorario.PROPUESTA },
        }),
      ]);
    } catch (e) {
      this.relanzarSiChoque(e);
      throw e;
    }

    return this.obtener(dto);
  }

  // ======================================================================
  // DELETE /horario/propuestas?id_plan=&periodo=
  // Elimina el borrador del plan. La propuesta guardada no se toca.
  // ======================================================================
  async descartar(dto: PlanPeriodoDto): Promise<PropuestaHorarioResponse> {
    const ctx = await this.cargarContexto(dto);
    await this.prisma.horario.deleteMany({
      where: { estado: EstadoHorario.BORRADOR, curso: this.filtroCursosPlan(ctx) },
    });
    return this.obtener(dto);
  }

  // ======================================================================
  // POST /horario/propuestas/editar  { id_plan, periodo }
  // GEN-F02: copia la propuesta guardada a un BORRADOR para moverla a mano.
  // La propuesta no cambia hasta que se guarde el borrador.
  // ======================================================================
  async editar(dto: PlanPeriodoDto): Promise<PropuestaHorarioResponse> {
    const ctx = await this.cargarContexto(dto);
    const filtro = this.filtroCursosPlan(ctx);

    // Ya hay un borrador: se sigue editando ese
    const borrador = await this.prisma.horario.count({
      where: { estado: EstadoHorario.BORRADOR, curso: filtro },
    });
    if (borrador > 0) return this.obtener(dto);

    const propuesta = await this.prisma.horario.findMany({
      where: { estado: EstadoHorario.PROPUESTA, curso: filtro },
    });
    if (propuesta.length === 0) {
      throw new BadRequestException('No hay una propuesta guardada para editar.');
    }

    try {
      await this.prisma.horario.createMany({
        data: propuesta.map((f) => ({
          id_curso: f.id_curso,
          id_sala: f.id_sala,
          id_dia: f.id_dia,
          id_bloque: f.id_bloque,
          estado: EstadoHorario.BORRADOR,
        })),
      });
    } catch (e) {
      this.relanzarSiChoque(e);
      throw e;
    }
    return this.obtener(dto);
  }

  // ======================================================================
  // PATCH /horario/propuestas/mover
  // GEN-F02: mueve una sesión del BORRADOR a otro día/bloque o le cambia la sala.
  //   1. Ubica la sesión: bloques seguidos del curso ese día, desde `desde_bloque`
  //   2. Arma el destino (mismo largo, misma sala si no se indica otra)
  //   3. Rechaza según reglas-mover.ts (sala ocupada, mismo nivel, par no alineado...).
  //      Dos sesiones del mismo curso el mismo día sí se permiten a mano
  //   4. Reemplaza las filas en una transacción
  //   5. Devuelve el borrador revalidado y los avisos (docente sin disponibilidad)
  // Deshacer es la misma operación al revés (la pila vive en la página).
  // Con `estado: 'PROPUESTA'` se mueve directo la propuesta guardada (arrastre desde
  // Grilla semanal), salvo que el plan tenga un borrador abierto en la pantalla Propuesta.
  // ======================================================================
  async mover(dto: MoverSesionDto): Promise<PropuestaHorarioResponse> {
    const ctx = await this.cargarContexto(dto);
    const curso = ctx.cursos.find((c) => c.id_curso === Number(dto.id_curso));
    if (!curso) {
      throw new NotFoundException('El curso no pertenece a este plan y período');
    }
    const idDesde = ctx.idPorDia.get(dto.desde_dia)!;
    const idHacia = ctx.idPorDia.get(dto.hacia_dia)!;
    const estado =
      dto.estado === 'PROPUESTA' ? EstadoHorario.PROPUESTA : EstadoHorario.BORRADOR;

    // Un borrador abierto reemplazará la propuesta al guardarse: no se mueve por debajo
    if (estado === EstadoHorario.PROPUESTA) {
      const hayBorrador = await this.prisma.horario.count({
        where: { estado: EstadoHorario.BORRADOR, curso: this.filtroCursosPlan(ctx) },
      });
      if (hayBorrador) {
        throw new BadRequestException(
          'Este plan tiene un borrador sin guardar en Propuesta de horario: guárdalo o descártalo antes de mover clases desde la grilla',
        );
      }
    }

    // 1. La sesión en el horario que se mueve
    const filasCurso = await this.prisma.horario.findMany({
      where: { estado, id_curso: curso.id_curso },
      orderBy: { id_bloque: 'asc' },
    });
    if (filasCurso.length === 0) {
      if (estado === EstadoHorario.PROPUESTA) {
        throw new BadRequestException('Ese curso no tiene horario en la propuesta guardada');
      }
      const hayBorrador = await this.prisma.horario.count({
        where: { estado: EstadoHorario.BORRADOR, curso: this.filtroCursosPlan(ctx) },
      });
      throw new BadRequestException(
        hayBorrador
          ? 'Ese curso no tiene horario en el borrador'
          : 'Solo se mueve un borrador: genera una propuesta o edita la guardada',
      );
    }
    const delDia = filasCurso.filter((f) => f.id_dia === idDesde);
    const primera = delDia.find((f) => f.id_bloque === Number(dto.desde_bloque));
    if (!primera) {
      throw new NotFoundException('La sesión ya no está en ese lugar. Recarga la propuesta.');
    }
    const sesion = [primera];
    for (const f of delDia) {
      const ultima = sesion[sesion.length - 1];
      if (
        f.id_bloque === ultima.id_bloque + 1 &&
        f.id_sala === primera.id_sala &&
        Math.ceil(f.id_bloque / 2) === Math.ceil(primera.id_bloque / 2)
      ) {
        sesion.push(f);
      }
    }

    // 2. El destino
    const idSala = dto.hacia_sala != null ? Number(dto.hacia_sala) : primera.id_sala;
    const bloques = sesion.map((_, i) => Number(dto.hacia_bloque) + i);
    if (
      idHacia === idDesde &&
      bloques[0] === primera.id_bloque &&
      idSala === primera.id_sala
    ) {
      throw new BadRequestException('La sesión ya está en ese lugar');
    }
    const sala = await this.prisma.sala.findUnique({ where: { id_sala: idSala } });
    if (!sala || !sala.activo || sala.tipo !== TipoSala.CLASES) {
      throw new BadRequestException('La sala elegida no está disponible para clases');
    }

    // 3. Reglas
    const propias = new Set(sesion.map((f) => `${f.id_dia}|${f.id_bloque}`));
    const ocupacion = (await this.ocupacionParaMover(ctx, estado)).filter(
      (o) =>
        !(
          o.origen === 'INTERNA' &&
          o.id_curso === curso.id_curso &&
          propias.has(`${o.id_dia}|${o.id_bloque}`)
        ),
    );
    const destino = {
      id_dia: idHacia,
      dia: DIA_LEGIBLE[dto.hacia_dia],
      bloques,
      id_sala: sala.id_sala,
      sala: sala.nombre,
      capacidad: sala.capacidad,
    };
    const motivo = choqueAlMover(
      {
        id_curso: curso.id_curso,
        id_plan: ctx.idPlan,
        nivel: curso.malla!.semestre,
        codigo: curso.codigo_asignatura,
        grupo: curso.grupo,
        inscritos: curso.inscritos,
      },
      destino,
      ocupacion,
    );
    if (motivo) throw new BadRequestException(motivo);

    // 4. Reemplazo de las filas
    try {
      await this.prisma.$transaction([
        this.prisma.horario.deleteMany({
          where: {
            estado,
            id_curso: curso.id_curso,
            id_dia: idDesde,
            id_bloque: { in: sesion.map((f) => f.id_bloque) },
          },
        }),
        this.prisma.horario.createMany({
          data: bloques.map((b) => ({
            id_curso: curso.id_curso,
            id_sala: sala.id_sala,
            id_dia: idHacia,
            id_bloque: b,
            estado,
          })),
        }),
      ]);
    } catch (e) {
      this.relanzarSiChoque(e);
      throw e;
    }

    // 5. Avisos: docentes por horas fuera de su disponibilidad declarada
    const ids = curso.cargaDocentes.map((cd) => cd.id_usuario);
    const disp = ids.length
      ? await this.prisma.disponibilidad.findMany({ where: { id_usuario: { in: ids } } })
      : [];
    const avisos = docentesSinDisponibilidad(
      curso.cargaDocentes.map((cd) => ({
        nombre: cd.profesor.usuario.nombre,
        contrato: cd.profesor.contrato,
        disponibilidad: new Set(
          disp
            .filter((d) => d.id_usuario === cd.id_usuario)
            .map((d) => `${d.id_dia}|${d.id_bloque}`),
        ),
      })),
      destino,
    );

    return { ...(await this.obtener(dto)), avisos };
  }

  // Todo lo que ocupa un bloque al mover dentro del horario del plan que se edita
  // (borrador o propuesta guardada): ese mismo horario, otros planes (cualquier estado),
  // externas y reservas de sala. Los demás estados del mismo plan no cuentan.
  private async ocupacionParaMover(
    ctx: Contexto,
    estado: EstadoHorario = EstadoHorario.BORRADOR,
  ): Promise<OcupacionMover[]> {
    const [propios, otros, externos, reservas] = await Promise.all([
      this.prisma.horario.findMany({
        where: { estado, curso: this.filtroCursosPlan(ctx) },
        include: { sala: true, curso: { include: CURSO_OCUPACION } },
      }),
      this.prisma.horario.findMany({
        where: {
          curso: {
            year: ctx.year,
            semestre: ctx.periodo,
            NOT: { malla: { id_plan: ctx.idPlan } },
          },
        },
        include: { sala: true, curso: { include: CURSO_OCUPACION } },
      }),
      this.prisma.horarioExterno.findMany({
        where: { curso: { year: ctx.year, semestre: ctx.periodo } },
        include: { sala: true, curso: { include: CURSO_OCUPACION } },
      }),
      this.prisma.bloqueProtegido.findMany({
        where: {
          ...SOLO_SEMANALES,
          alcance: AlcanceBloqueProtegido.SALA,
          id_sala: { not: null },
        },
        include: { sala: true },
      }),
    ]);

    const deFila = (
      origen: 'INTERNA' | 'EXTERNA',
      f: (typeof propios)[number] | (typeof externos)[number],
    ): OcupacionMover => ({
      origen,
      id_curso: f.id_curso,
      id_plan: f.curso.malla?.id_plan ?? null,
      nivel: f.curso.malla?.semestre ?? null,
      codigo: f.curso.codigo_asignatura,
      grupo: f.curso.grupo,
      nombre: f.curso.asignatura.nombre,
      id_dia: f.id_dia,
      id_bloque: f.id_bloque,
      id_sala: f.id_sala,
      sala: f.sala?.nombre ?? null,
      docentes: f.curso.cargaDocentes.map((cd) => cd.id_usuario),
    });

    return [
      ...propios.map((f) => deFila('INTERNA', f)),
      ...otros.map((f) => deFila('INTERNA', f)),
      ...externos.map((f) => deFila('EXTERNA', f)),
      ...reservas.map((r) => ({
        origen: 'RESERVA' as const,
        id_curso: null,
        id_plan: null,
        nivel: null,
        codigo: '',
        grupo: '',
        nombre: r.nombre,
        id_dia: r.id_dia,
        id_bloque: r.id_bloque,
        id_sala: r.id_sala,
        sala: r.sala?.nombre ?? null,
      })),
    ];
  }

  // Cruces de un estado del plan (borrador o propuesta) contra el resto del período:
  // otros planes (cualquier estado) y asignaturas externas. Solo se informan los cruces
  // en que participa algún curso del plan.
  private async validarPlan(
    ctx: Contexto,
    estado: EstadoHorario,
  ): Promise<ValidacionPlan> {
    const [filas, externos, protegidos] = await Promise.all([
      this.filasDelPeriodo(ctx.year, ctx.periodo, [
        EstadoHorario.ACTIVO,
        EstadoHorario.PROPUESTA,
        EstadoHorario.BORRADOR,
      ]),
      this.bloquesExternos(ctx.year, ctx.periodo),
      this.protegidosEntrada(),
    ]);
    const cursosPlan = new Set(ctx.cursos.map((c) => c.id_curso));
    const delPlan = filas.filter((f) => cursosPlan.has(f.id_curso));
    const propias = delPlan.filter((f) => f.estado === estado);

    // Otros planes: una fila por curso, día y bloque aunque esté en varios estados
    const vistos = new Set<string>();
    const otras = filas.filter((f) => {
      if (cursosPlan.has(f.id_curso)) return false;
      const k = `${f.id_curso}|${f.id_dia}|${f.id_bloque}`;
      if (vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });

    const actividades = agruparActividades([
      ...this.bloquesPropios([...propias, ...otras]),
      ...externos,
    ]);
    const tocaPlan = (c: { actividades: { id: string; origen: string }[] }) =>
      c.actividades.some(
        (a) => a.origen === 'INTERNA' && cursosPlan.has(cursoDeActividad(a.id)),
      );

    const cruces_sala = crucesDeSala(actividades).filter(tocaPlan);
    const cruces_docente = crucesDeDocente(actividades).filter(tocaPlan);
    const cruces_protegido = crucesConProtegidos(
      actividades.filter((a) => a.origen === 'INTERNA' && cursosPlan.has(a.id_curso)),
      protegidos,
    );
    return {
      cruces_sala,
      cruces_docente,
      cruces_protegido,
      sin_cruces:
        cruces_sala.length === 0 &&
        cruces_docente.length === 0 &&
        cruces_protegido.length === 0,
    };
  }

  // Respuesta con la validación del estado que se muestra
  private async responder(
    ctx: Contexto,
    resultados: ResultadoCurso[],
    estado: EstadoHorario | null,
    conMotivos: boolean,
  ): Promise<PropuestaHorarioResponse> {
    const respuesta = this.armarRespuesta(ctx, resultados, estado, conMotivos);
    respuesta.validacion = estado ? await this.validarPlan(ctx, estado) : null;
    if (estado === EstadoHorario.BORRADOR) {
      respuesta.destinos = await this.destinosBorrador(ctx, respuesta.cursos);
    }
    return respuesta;
  }

  // GEN-F02: para cada sesión del borrador, los lugares donde se puede soltar
  // (reglas-mover.ts: mismas reglas que `mover`). Se calcula una vez por respuesta
  // para que la grilla marque los destinos al empezar a arrastrar, sin esperar.
  private async destinosBorrador(
    ctx: Contexto,
    cursos: CursoPropuesta[],
  ): Promise<Record<string, DestinoSesion[]>> {
    const idsDocentes = [
      ...new Set(cursos.flatMap((c) => c.docentes.map((d) => d.id_usuario))),
    ];
    const [ocupacion, salas, protegidos, disponibilidad] = await Promise.all([
      this.ocupacionParaMover(ctx, EstadoHorario.BORRADOR),
      this.prisma.sala.findMany({
        where: { activo: true, tipo: TipoSala.CLASES },
        select: { id_sala: true, nombre: true, capacidad: true },
      }),
      this.protegidosEntrada(),
      idsDocentes.length
        ? this.prisma.disponibilidad.findMany({ where: { id_usuario: { in: idsDocentes } } })
        : Promise.resolve([]),
    ]);
    const dias = [...ctx.idPorDia.entries()]
      .map(([clave, id_dia]) => ({ id_dia, clave, nombre: DIA_LEGIBLE[clave] }))
      .sort((a, b) => a.id_dia - b.id_dia);

    const resultado: Record<string, DestinoSesion[]> = {};
    for (const c of cursos) {
      const docentes = c.docentes.map((d) => ({
        id_usuario: d.id_usuario,
        nombre: d.nombre,
        contrato: d.contrato,
        disponibilidad: new Set(
          disponibilidad
            .filter((x) => x.id_usuario === d.id_usuario)
            .map((x) => `${x.id_dia}|${x.id_bloque}`),
        ),
      }));
      // Las reservas de sala ya están en la ocupación
      const afectado = {
        codigo_carrera: ctx.codigoCarrera,
        nivel: c.nivel,
        docentes: c.docentes.map((d) => ({ id_usuario: d.id_usuario, contrato: d.contrato })),
      };
      const protegidosCurso = protegidos.filter(
        (p) => p.alcance !== AlcanceBloqueProtegido.SALA && protegidoAfecta(p, afectado),
      );

      for (const s of c.sesiones) {
        const idDia = ctx.idPorDia.get(s.dia)!;
        const propias = new Set<string>();
        for (let b = s.bloque_inicio; b <= s.bloque_fin; b++) propias.add(`${idDia}|${b}`);
        resultado[`${c.id_curso}|${s.dia}|${s.bloque_inicio}`] = destinosDeSesion({
          sesion: {
            id_curso: c.id_curso,
            id_plan: ctx.idPlan,
            nivel: c.nivel,
            codigo: c.codigo_asignatura,
            grupo: c.grupo,
            inscritos: c.inscritos,
          },
          largo: s.bloque_fin - s.bloque_inicio + 1,
          actual: { id_dia: idDia, bloque_inicio: s.bloque_inicio, id_sala: s.id_sala },
          dias,
          salas,
          docentes,
          ocupacion: ocupacion.filter(
            (o) =>
              !(
                o.origen === 'INTERNA' &&
                o.id_curso === c.id_curso &&
                propias.has(`${o.id_dia}|${o.id_bloque}`)
              ),
          ),
          protegidos: protegidosCurso,
        });
      }
    }
    return resultado;
  }

  // ======================================================================
  // GET /horario/propuestas/clases?periodo=
  // Clases del período (todas las carreras y planes) para las vistas de la
  // Grilla semanal (salas libres, por sala, por docente) y la columna
  // "Horario asignado" de Asignaturas. Por plan: el horario ACTIVO si existe;
  // si no, la PROPUESTA guardada (cada clase indica de cuál viene).
  // El BORRADOR nunca se muestra aquí.
  // ======================================================================
  async clases(dto: PeriodoDto) {
    const year = this.yearPlanificacion();
    const periodo = Number(dto.periodo);

    const filas = await this.filasDelPeriodo(year, periodo, [
      EstadoHorario.ACTIVO,
      EstadoHorario.PROPUESTA,
    ]);
    // Planes que ya tienen horario vigente
    const planesActivos = new Set(
      filas
        .filter((f) => f.estado === EstadoHorario.ACTIVO)
        .map((f) => f.curso.malla?.id_plan ?? null),
    );
    const elegidas = filas.filter((f) =>
      planesActivos.has(f.curso.malla?.id_plan ?? null)
        ? f.estado === EstadoHorario.ACTIVO
        : f.estado === EstadoHorario.PROPUESTA,
    );

    const [salas, externos, protegidos] = await Promise.all([
      this.prisma.sala.findMany({
        where: { activo: true },
        orderBy: [{ tipo: 'asc' }, { nombre: 'asc' }],
        select: { id_sala: true, nombre: true, tipo: true, capacidad: true },
      }),
      this.bloquesExternos(year, periodo),
      this.protegidosEntrada(),
    ]);

    const actividades = agruparActividades([
      ...this.bloquesPropios(elegidas),
      ...externos,
    ]);
    const estados = new Set(
      actividades.filter((a) => a.estado).map((a) => a.estado),
    );

    return {
      year,
      periodo,
      // ACTIVO, PROPUESTA, MIXTO (unos planes vigentes y otros en propuesta) o null
      mostrando:
        estados.size === 0
          ? null
          : estados.size > 1
            ? 'MIXTO'
            : [...estados][0],
      salas,
      actividades,
      validacion: this.validarActividades(actividades, protegidos),
    };
  }

  // ======================================================================
  // GET /horario/mi-horario?periodo=
  // HOR-97: el docente consulta y descarga SU horario del período. Se usa el
  // horario guardado, igual que en Grilla semanal: por plan, el vigente si existe;
  // si no, la propuesta guardada. El borrador nunca se entrega (CA1).
  // ======================================================================
  async miHorario(idUsuario: number, dto: PeriodoDto) {
    const profesor = await this.prisma.profesor.findUnique({
      where: { id_usuario: idUsuario },
      select: { usuario: { select: { nombre: true } } },
    });
    if (!profesor) {
      throw new ForbiddenException(
        'Tu usuario no está registrado como docente',
      );
    }

    const { year, periodo, mostrando, actividades } = await this.clases(dto);
    const clases = clasesDelDocente(actividades, idUsuario);
    return {
      year,
      periodo,
      docente: { id_usuario: idUsuario, nombre: profesor.usuario.nombre },
      mostrando: origenDelHorario(clases),
      // Hay horario guardado en el período (aunque el docente no tenga clases en él)
      horario_guardado: mostrando !== null,
      clases,
    };
  }

  // ======================================================================
  // GET /horario/propuestas/validacion?periodo=&estado=
  // GEN-F03/F04: cruces de sala, de docente y con bloques protegidos sobre
  // un estado del horario del período (por defecto la PROPUESTA guardada),
  // junto con las asignaturas externas, de todos los planes. La página de
  // propuesta usa la validación por plan que viene en cada respuesta (`validarPlan`).
  // ======================================================================
  async validacion(dto: ValidacionDto) {
    const year = this.yearPlanificacion();
    const periodo = Number(dto.periodo);
    const estado = dto.estado ?? EstadoHorario.PROPUESTA;
    const [filas, externos, protegidos] = await Promise.all([
      this.filasDelPeriodo(year, periodo, [estado]),
      this.bloquesExternos(year, periodo),
      this.protegidosEntrada(),
    ]);
    const actividades = agruparActividades([
      ...this.bloquesPropios(filas),
      ...externos,
    ]);
    return {
      year,
      periodo,
      estado,
      ...this.validarActividades(actividades, protegidos),
    };
  }

  private validarActividades(
    actividades: Actividad[],
    protegidos: Awaited<ReturnType<PropuestasService['protegidosEntrada']>>,
  ) {
    const cruces_sala = crucesDeSala(actividades);
    const cruces_docente = crucesDeDocente(actividades);
    const cruces_protegido = crucesConProtegidos(actividades, protegidos);
    return {
      cruces_sala,
      cruces_docente,
      cruces_protegido,
      sin_cruces:
        cruces_sala.length === 0 &&
        cruces_docente.length === 0 &&
        cruces_protegido.length === 0,
    };
  }

  // Filas de `horarios` de cursos propios del año cuyo nivel corresponde al período
  private async filasDelPeriodo(
    year: number,
    periodo: number,
    estados: EstadoHorario[],
  ) {
    const filas = await this.prisma.horario.findMany({
      where: { estado: { in: estados }, curso: { year } },
      include: {
        dia: true,
        sala: true,
        curso: { include: INCLUDE_CURSO_ACTIVIDAD },
      },
    });
    return filas.filter(
      (f) => f.curso.malla && nivelEnPeriodo(f.curso.malla.semestre, periodo),
    );
  }

  // Un bloque por fila de `horarios`, con los docentes de la carga del curso
  private bloquesPropios(
    filas: Awaited<ReturnType<PropuestasService['filasDelPeriodo']>>,
  ): BloqueActividad[] {
    return filas.map((f) => ({
      origen: 'INTERNA',
      id_curso: f.id_curso,
      codigo: f.curso.codigo_asignatura,
      nombre: f.curso.asignatura.nombre,
      grupo: f.curso.grupo,
      nivel: f.curso.malla!.semestre,
      id_plan: f.curso.malla!.id_plan,
      codigo_carrera: f.curso.malla!.plan.codigo_carrera,
      id_dia: f.id_dia,
      dia: f.dia.nombre,
      id_bloque: f.id_bloque,
      id_sala: f.id_sala,
      sala: f.sala.nombre,
      sala_externa: null,
      docentes: f.curso.cargaDocentes.map((cd) => ({
        id_usuario: cd.id_usuario,
        nombre: cd.profesor.usuario.nombre,
        contrato: cd.profesor.contrato,
      })),
      estado: f.estado as EstadoActividad,
    }));
  }

  // Bloques fijos de las asignaturas externas del año cuyo nivel corresponde al período
  private async bloquesExternos(
    year: number,
    periodo: number,
  ): Promise<BloqueActividad[]> {
    const externos = await this.prisma.horarioExterno.findMany({
      where: { curso: { year } },
      include: {
        dia: true,
        sala: true,
        curso: { include: { asignatura: true, malla: { include: { plan: true } } } },
      },
    });
    return externos
      .filter((x) => nivelEnPeriodo(x.curso.malla?.semestre ?? x.curso.semestre, periodo))
      .map((x) => ({
        origen: 'EXTERNA',
        id_curso: x.id_curso,
        codigo: x.curso.codigo_asignatura,
        nombre: x.curso.asignatura.nombre,
        grupo: x.curso.grupo,
        nivel: x.curso.malla?.semestre ?? x.curso.semestre,
        id_plan: x.curso.malla?.id_plan ?? null,
        codigo_carrera: x.curso.malla?.plan.codigo_carrera ?? null,
        id_dia: x.id_dia,
        dia: x.dia.nombre,
        id_bloque: x.id_bloque,
        id_sala: x.id_sala,
        sala: x.sala?.nombre ?? null,
        sala_externa: x.sala_externa,
        docentes: [],
        estado: null,
      }));
  }

  // Bloques protegidos de lunes a viernes, en el formato de los validadores
  private async protegidosEntrada() {
    const protegidos = await this.prisma.bloqueProtegido.findMany({
      where: SOLO_SEMANALES,
      include: { dia: true },
    });
    return protegidos
      .filter((bp) => ES_DIA_GENERACION(bp.dia.nombre))
      .map((bp) => ({
        id_dia: bp.id_dia,
        id_bloque: bp.id_bloque,
        nombre: bp.nombre,
        alcance: bp.alcance,
        codigo_carrera: bp.codigo_carrera,
        semestre: bp.semestre,
        contrato: bp.contrato,
        id_usuario: bp.id_usuario,
        id_sala: bp.id_sala,
      }));
  }

  // ----------------------------------------------------------------------
  // Carga común: plan, niveles del período, cursos propios y días
  // ----------------------------------------------------------------------
  private async cargarContexto(dto: PlanPeriodoDto): Promise<Contexto> {
    const idPlan = Number(dto.id_plan);
    const periodo = Number(dto.periodo);
    const year = this.yearPlanificacion();

    const plan = await this.prisma.plan.findUnique({ where: { id_plan: idPlan } });
    if (!plan) throw new NotFoundException(`El plan ${idPlan} no existe`);

    // Mallas del plan que se dictan en el período (niveles pares o impares)
    const mallas = (
      await this.prisma.malla.findMany({
        where: { id_plan: idPlan },
        include: { asignatura: true },
      })
    ).filter((m) => nivelEnPeriodo(m.semestre, periodo));

    const niveles = [...new Set(mallas.map((m) => m.semestre))].sort(
      (a, b) => a - b,
    );

    // Cursos propios del año y período, de esas mallas
    const cursos = (
      await this.prisma.curso.findMany({
        where: {
          year,
          semestre: periodo,
          id_malla: { in: mallas.map((m) => m.id_malla) },
          asignatura: { origen: TipoOrigen.INTERNA },
        },
        include: INCLUDE_CURSO,
        orderBy: [{ codigo_asignatura: 'asc' }, { tipo: 'asc' }, { grupo: 'asc' }],
      })
    )
      // Un curso cuyo tipo no tiene horas en la asignatura no necesita horario
      .filter((c) => bloquesRequeridos(c) > 0);

    // Asignaturas propias del período sin ningún curso (prácticas, memorias...)
    const conCursos = new Set(cursos.map((c) => c.codigo_asignatura));
    const asignaturasSinCursos = mallas
      .filter(
        (m) =>
          m.asignatura.origen === TipoOrigen.INTERNA &&
          !conCursos.has(m.codigo_asignatura),
      )
      .map((m) => ({
        codigo: m.codigo_asignatura,
        nombre: m.asignatura.nombre,
        nivel: m.semestre,
      }))
      .sort((a, b) => a.nivel - b.nivel || a.codigo.localeCompare(b.codigo));

    // Los id de `dias` no se asumen: se leen de la tabla
    const diaPorId = new Map<number, DiaGeneracion>();
    const idPorDia = new Map<DiaGeneracion, number>();
    for (const d of await this.prisma.dia.findMany()) {
      if (ES_DIA_GENERACION(d.nombre)) {
        diaPorId.set(d.id_dia, d.nombre);
        idPorDia.set(d.nombre, d.id_dia);
      }
    }
    if (idPorDia.size !== DIAS_GENERACION.length) {
      throw new InternalServerErrorException(
        'Faltan días hábiles en la tabla dias (ejecuta el seed)',
      );
    }

    return {
      idPlan,
      codigoCarrera: plan.codigo_carrera,
      periodo,
      year,
      niveles,
      cursos,
      asignaturasSinCursos,
      diaPorId,
      idPorDia,
    };
  }

  // ----------------------------------------------------------------------
  // Arma la entrada del generador: cursos, docentes, salas y ocupaciones fijas
  // ----------------------------------------------------------------------
  private async armarEntradaGenerador(ctx: Contexto): Promise<EntradaGenerador> {
    const { diaPorId } = ctx;
    const nivelesSet = new Set(ctx.niveles);

    // 1. Cursos a generar
    const cursos: CursoAGenerar[] = ctx.cursos.map((c) => ({
      id_curso: c.id_curso,
      tipo: c.tipo,
      grupo: c.grupo,
      codigo_asignatura: c.codigo_asignatura,
      nombre_asignatura: c.asignatura.nombre,
      nivel: c.malla!.semestre,
      bloques_requeridos: bloquesRequeridos(c),
      inscritos: c.inscritos,
      docentes: c.cargaDocentes.map((cd) => cd.id_usuario),
    }));

    // 2. Salas: activas y de clases
    const salas = (
      await this.prisma.sala.findMany({
        where: { activo: true, tipo: TipoSala.CLASES },
      })
    ).map((s) => ({ id_sala: s.id_sala, nombre: s.nombre, capacidad: s.capacidad }));

    const ocupadoPorNivel = new Map<number, Set<string>>();
    const marcarNivel = (nivel: number, k: string) => {
      if (!ocupadoPorNivel.has(nivel)) ocupadoPorNivel.set(nivel, new Set());
      ocupadoPorNivel.get(nivel)!.add(k);
    };
    const salasOcupadas = new Set<string>();
    const docentesOcupados = new Set<string>();

    // 3. Bloques protegidos (se cargan una vez y se evalúan en memoria,
    //    con las mismas reglas de alcance que `choques.ts`)
    const protegidos = await this.prisma.bloqueProtegido.findMany({
      where: SOLO_SEMANALES,
      include: { dia: true },
    });
    for (const bp of protegidos) {
      if (!ES_DIA_GENERACION(bp.dia.nombre)) continue;
      // Reserva semanal de una sala (alcance SALA): esa sala queda ocupada en ese bloque
      if (bp.alcance === AlcanceBloqueProtegido.SALA) {
        if (bp.id_sala != null) {
          salasOcupadas.add(claveSala(bp.id_sala, bp.dia.nombre, bp.id_bloque));
        }
        continue;
      }
      const k = claveBloque(bp.dia.nombre, bp.id_bloque);
      for (const nivel of nivelesSet) {
        const aplica =
          bp.alcance === AlcanceBloqueProtegido.UNIVERSIDAD ||
          bp.alcance === AlcanceBloqueProtegido.FACULTAD ||
          (bp.alcance === AlcanceBloqueProtegido.CARRERA &&
            bp.codigo_carrera === ctx.codigoCarrera) ||
          ((bp.alcance === AlcanceBloqueProtegido.ESTUDIANTES ||
            bp.alcance === AlcanceBloqueProtegido.PRACTICA_PREPRACTICA) &&
            bp.codigo_carrera === ctx.codigoCarrera &&
            bp.semestre === nivel);
        if (aplica) marcarNivel(nivel, k);
      }
    }

    // 4. Asignaturas externas: no se generan; sus bloques son fijos.
    //    Ocupan su nivel (si son de este plan) y su sala (de cualquier plan).
    const externos = await this.prisma.horarioExterno.findMany({
      where: { curso: { year: ctx.year, semestre: ctx.periodo } },
      include: { curso: { include: { malla: true } } },
    });
    for (const he of externos) {
      const dia = diaPorId.get(he.id_dia);
      if (!dia) continue;
      if (he.id_sala != null) salasOcupadas.add(claveSala(he.id_sala, dia, he.id_bloque));
      const malla = he.curso.malla;
      if (malla && malla.id_plan === ctx.idPlan && nivelesSet.has(malla.semestre)) {
        marcarNivel(malla.semestre, claveBloque(dia, he.id_bloque));
      }
    }

    // 5. Otros planes (cualquier estado, mismo año y período): sus salas y
    //    docentes quedan ocupados para que dos planes no se pisen.
    const otrosPlanes = await this.prisma.horario.findMany({
      where: {
        curso: {
          year: ctx.year,
          semestre: ctx.periodo,
          NOT: { malla: { id_plan: ctx.idPlan } },
        },
      },
      include: { curso: { include: { cargaDocentes: true } } },
    });
    for (const h of otrosPlanes) {
      const dia = diaPorId.get(h.id_dia);
      if (!dia) continue;
      salasOcupadas.add(claveSala(h.id_sala, dia, h.id_bloque));
      for (const cd of h.curso.cargaDocentes) {
        docentesOcupados.add(claveDocente(cd.id_usuario, dia, h.id_bloque));
      }
    }

    // 6. Docentes de los cursos: contrato, disponibilidad y protegidos propios
    const profesores = new Map<number, CursoCargado['cargaDocentes'][number]['profesor']>();
    for (const c of ctx.cursos) {
      for (const cd of c.cargaDocentes) profesores.set(cd.id_usuario, cd.profesor);
    }
    const ids = [...profesores.keys()];
    const disponibilidades = ids.length
      ? await this.prisma.disponibilidad.findMany({
          where: { id_usuario: { in: ids } },
          include: { dia: true },
        })
      : [];

    const docentes: DocenteGen[] = ids.map((id) => {
      const p = profesores.get(id)!;
      const disponibilidad = new Set(
        disponibilidades
          .filter((d) => d.id_usuario === id && ES_DIA_GENERACION(d.dia.nombre))
          .map((d) => claveBloque(d.dia.nombre, d.id_bloque)),
      );
      const propios = new Set(
        protegidos
          .filter(
            (bp) =>
              ES_DIA_GENERACION(bp.dia.nombre) &&
              ((bp.alcance === AlcanceBloqueProtegido.ACADEMICO_INDIVIDUAL &&
                bp.id_usuario === id) ||
                (bp.alcance === AlcanceBloqueProtegido.ACADEMICOS &&
                  (bp.contrato === null || bp.contrato === p.contrato))),
          )
          .map((bp) => claveBloque(bp.dia.nombre, bp.id_bloque)),
      );
      return {
        id_usuario: id,
        nombre: p.usuario.nombre,
        contrato: p.contrato,
        disponibilidad,
        protegidos: propios,
      };
    });

    return { cursos, docentes, salas, ocupadoPorNivel, salasOcupadas, docentesOcupados };
  }

  // ----------------------------------------------------------------------
  // Reconstruye los resultados desde filas guardadas (sin motivos)
  // ----------------------------------------------------------------------
  private resultadosDesdeFilas(
    ctx: Contexto,
    filas: Prisma.HorarioGetPayload<{ include: { sala: true } }>[],
  ): ResultadoCurso[] {
    const porCurso = new Map<number, typeof filas>();
    for (const f of filas) {
      if (!porCurso.has(f.id_curso)) porCurso.set(f.id_curso, []);
      porCurso.get(f.id_curso)!.push(f);
    }

    return ctx.cursos.map((c) => {
      const propias = (porCurso.get(c.id_curso) ?? [])
        .filter((f) => ctx.diaPorId.has(f.id_dia))
        .sort(
          (a, b) =>
            DIAS_ORDEN[ctx.diaPorId.get(a.id_dia)!] -
              DIAS_ORDEN[ctx.diaPorId.get(b.id_dia)!] || a.id_bloque - b.id_bloque,
        );

      // Bloques consecutivos del mismo día, sala y par -> una sesión
      const sesiones: SesionGenerada[] = [];
      for (const f of propias) {
        const dia = ctx.diaPorId.get(f.id_dia)!;
        const ultima = sesiones[sesiones.length - 1];
        if (
          ultima &&
          ultima.dia === dia &&
          ultima.id_sala === f.id_sala &&
          ultima.bloque_fin === f.id_bloque - 1 &&
          Math.ceil(ultima.bloque_inicio / 2) === Math.ceil(f.id_bloque / 2)
        ) {
          ultima.bloque_fin = f.id_bloque;
        } else {
          sesiones.push({
            dia,
            bloque_inicio: f.id_bloque,
            bloque_fin: f.id_bloque,
            id_sala: f.id_sala,
            sala_nombre: f.sala.nombre,
          });
        }
      }

      const requeridos = bloquesRequeridos(c);
      const asignados = propias.length;
      const advertencias: AdvertenciaCurso[] = [];
      if (c.cargaDocentes.length === 0) advertencias.push('SIN_DOCENTE');
      if (c.inscritos <= 0) advertencias.push('SIN_INSCRITOS');

      return {
        id_curso: c.id_curso,
        estado:
          asignados >= requeridos ? 'ASIGNADO' : asignados === 0 ? 'NO_ASIGNADO' : 'PARCIAL',
        sesiones,
        bloques_asignados: asignados,
        motivo: null,
        detalle_motivo: null,
        advertencias,
      };
    });
  }

  // ----------------------------------------------------------------------
  // Respuesta para el front
  // ----------------------------------------------------------------------
  private armarRespuesta(
    ctx: Contexto,
    resultados: ResultadoCurso[],
    estado: EstadoHorario | null,
    conMotivos: boolean,
  ): PropuestaHorarioResponse {
    const porId = new Map(resultados.map((r) => [r.id_curso, r]));
    const cursos: CursoPropuesta[] =
      estado === null
        ? []
        : ctx.cursos
            .filter((c) => porId.has(c.id_curso))
            .map((c) => {
              const r = porId.get(c.id_curso)!;
              return {
                id_curso: c.id_curso,
                tipo: c.tipo,
                grupo: c.grupo,
                codigo_asignatura: c.codigo_asignatura,
                nombre_asignatura: c.asignatura.nombre,
                nivel: c.malla!.semestre,
                bloques_requeridos: bloquesRequeridos(c),
                inscritos: c.inscritos,
                docentes: c.cargaDocentes.map((cd) => ({
                  id_usuario: cd.id_usuario,
                  nombre: cd.profesor.usuario.nombre,
                  contrato: cd.profesor.contrato,
                })),
                sesiones: r.sesiones,
                estado: r.estado,
                motivo: r.motivo,
                detalle_motivo: r.detalle_motivo,
                advertencias: r.advertencias,
              };
            })
            .sort(
              (a, b) =>
                a.nivel - b.nivel ||
                a.codigo_asignatura.localeCompare(b.codigo_asignatura),
            );

    return {
      id_plan: ctx.idPlan,
      codigo_carrera: ctx.codigoCarrera,
      periodo: ctx.periodo,
      year: ctx.year,
      estado:
        estado === EstadoHorario.BORRADOR || estado === EstadoHorario.PROPUESTA
          ? estado
          : null,
      con_motivos: conMotivos,
      niveles: ctx.niveles,
      cursos,
      resumen: {
        total_cursos: cursos.length,
        asignados: cursos.filter((c) => c.estado === 'ASIGNADO').length,
        parciales: cursos.filter((c) => c.estado === 'PARCIAL').length,
        no_asignados: cursos.filter((c) => c.estado === 'NO_ASIGNADO').length,
        sin_docente: cursos.filter((c) => c.advertencias.includes('SIN_DOCENTE')).length,
        sin_inscritos: cursos.filter((c) => c.advertencias.includes('SIN_INSCRITOS'))
          .length,
      },
      asignaturas_sin_cursos: estado === null ? [] : ctx.asignaturasSinCursos,
      validacion: null,
    };
  }

  // Choque de PK: otro plan ocupó la misma sala y bloque mientras se generaba
  private relanzarSiChoque(e: unknown) {
    if (
      e instanceof Prisma.PrismaClientKnownRequestError &&
      e.code === 'P2002'
    ) {
      throw new ConflictException(
        'Otra propuesta ocupó las mismas salas mientras se procesaba. Vuelve a generar la propuesta.',
      );
    }
  }
}
