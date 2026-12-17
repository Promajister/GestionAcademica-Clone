import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { BloquesProtegidosService } from '../bloques-protegidos/bloques-protegidos.service';
import { PeriodoDto } from '../propuestas/dto/clases-periodo.dto';
import { PropuestasService } from '../propuestas/propuestas.service';
import { EmitirHorarioDto } from './dto/emision.dto';
import { FILAS_HOJA, actividadesDeHoja, estadoDeHoja } from './hoja';

// OCU-F01 (HOR-20): datos de la hoja de horario institucional. Las clases salen de
// PropuestasService.clases(), igual que en Grilla semanal (CA2): por plan, el horario vigente o
// la propuesta guardada, nunca el borrador, más las asignaturas externas.
@Injectable()
export class EmisionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly propuestas: PropuestasService,
    private readonly protegidos: BloquesProtegidosService,
  ) {}

  // Cursos, profesores y salas que se pueden elegir en el período, con su número de clases
  async obtenerCatalogos(dto: PeriodoDto) {
    const { year, periodo, salas, actividades } =
      await this.propuestas.clases(dto);

    const profesores = new Map<
      number,
      { id: number; nombre: string; clases: number }
    >();
    const cursos = new Map<
      string,
      { id: number; nivel: number; clases: number }
    >();
    for (const a of actividades) {
      for (const d of a.docentes) {
        const p = profesores.get(d.id_usuario);
        if (p) p.clases++;
        else {
          profesores.set(d.id_usuario, {
            id: d.id_usuario,
            nombre: d.nombre,
            clases: 1,
          });
        }
      }
      if (a.id_plan != null) {
        const clave = `${a.id_plan}-${a.nivel}`;
        const c = cursos.get(clave);
        if (c) c.clases++;
        else cursos.set(clave, { id: a.id_plan, nivel: a.nivel, clases: 1 });
      }
    }

    const planes = await this.prisma.plan.findMany({
      where: { id_plan: { in: [...cursos.values()].map((c) => c.id) } },
      include: { carrera: true },
    });

    return {
      year,
      periodo,
      cursos: [...cursos.values()]
        .map((c) => {
          const plan = planes.find((p) => p.id_plan === c.id)!;
          return {
            ...c,
            codigo_carrera: plan.codigo_carrera,
            carrera: plan.carrera.nombre,
            plan: `Plan ${plan.year} v${plan.version}`,
          };
        })
        .sort(
          (a, b) =>
            a.codigo_carrera.localeCompare(b.codigo_carrera) ||
            a.plan.localeCompare(b.plan) ||
            a.nivel - b.nivel,
        ),
      profesores: [...profesores.values()].sort((a, b) =>
        a.nombre.localeCompare(b.nombre),
      ),
      salas: salas.map((s) => ({
        id: s.id_sala,
        nombre: s.nombre,
        clases: actividades.filter((a) => a.id_sala === s.id_sala).length,
      })),
    };
  }

  async obtenerHoja(dto: EmitirHorarioDto) {
    if (dto.tipo === 'CURSO' && dto.nivel! % 2 !== dto.periodo % 2) {
      throw new BadRequestException(
        `El semestre ${dto.nivel} de la malla no se dicta en el ${dto.periodo === 1 ? 'primer' : 'segundo'} semestre del año`,
      );
    }

    const encabezado = await this.encabezado(dto);
    const { year, periodo, actividades } = await this.propuestas.clases(dto);
    const clases = actividadesDeHoja(actividades, dto);
    const protegidos = await this.protegidosDeHoja(
      dto,
      encabezado.codigo_carrera,
    );

    return {
      year,
      periodo,
      tipo: dto.tipo,
      ...encabezado,
      estado: estadoDeHoja(clases),
      filas: FILAS_HOJA,
      clases: clases.map((a) => ({
        dia: a.dia,
        bloque_inicio: a.bloque_inicio,
        bloque_fin: a.bloque_fin,
        codigo: a.codigo,
        nombre: a.nombre,
        grupo: a.grupo,
        nivel: a.nivel,
        codigo_carrera: a.codigo_carrera,
        sala: a.sala ?? a.sala_externa,
        docentes: a.docentes.map((d) => d.nombre),
        externa: a.origen === 'EXTERNA',
      })),
      protegidos,
    };
  }

  // A quién corresponde la hoja; 404 si no existe
  private async encabezado(dto: EmitirHorarioDto): Promise<{
    titulo: string;
    plan: string | null;
    nivel: number | null;
    codigo_carrera: string | null;
  }> {
    const sin = { plan: null, nivel: null, codigo_carrera: null };
    if (dto.tipo === 'SALA') {
      const sala = await this.prisma.sala.findUnique({
        where: { id_sala: dto.id },
      });
      if (!sala) throw new NotFoundException('Sala no encontrada');
      return { titulo: sala.nombre, ...sin };
    }
    if (dto.tipo === 'PROFESOR') {
      const profesor = await this.prisma.profesor.findUnique({
        where: { id_usuario: dto.id },
        include: { usuario: { select: { nombre: true } } },
      });
      if (!profesor) throw new NotFoundException('Profesor no encontrado');
      return { titulo: profesor.usuario.nombre, ...sin };
    }
    const plan = await this.prisma.plan.findUnique({
      where: { id_plan: dto.id },
      include: { carrera: true },
    });
    if (!plan) throw new NotFoundException('Plan de estudios no encontrado');
    return {
      titulo: plan.carrera.nombre,
      plan: `Plan ${plan.year} v${plan.version}`,
      nivel: dto.nivel!,
      codigo_carrera: plan.codigo_carrera,
    };
  }

  // Los mismos que muestra Grilla semanal: por curso, los que alcanzan a esa carrera y semestre;
  // por sala, sus reservas semanales; por profesor, ninguno
  private async protegidosDeHoja(
    dto: EmitirHorarioDto,
    codigo_carrera: string | null,
  ) {
    if (dto.tipo === 'PROFESOR') return [];
    const bloques =
      dto.tipo === 'SALA'
        ? (await this.protegidos.findAplicables({ id_sala: dto.id })).filter(
            (b) => b.alcance === 'SALA',
          )
        : await this.protegidos.findAplicables({
            codigo_carrera: codigo_carrera!,
            semestre: dto.nivel,
          });
    return bloques.map((b) => ({
      nombre: b.nombre,
      dia: b.dia,
      bloque_inicio: b.bloque_inicio,
      bloque_fin: b.bloque_fin,
      practica: b.alcance === 'PRACTICA_PREPRACTICA',
    }));
  }
}
