import { Injectable, NotFoundException } from '@nestjs/common';
import { EstadoHorario, TipoDia } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BLOQUES_PEDAGOGICOS } from '../common/grilla';

const DIAS_HABILES: TipoDia[] = [
  TipoDia.LUNES,
  TipoDia.MARTES,
  TipoDia.MIERCOLES,
  TipoDia.JUEVES,
  TipoDia.VIERNES,
];

// Niveles impares en 1° semestre, pares en 2° semestre (misma regla que propuestas.service.ts)
const nivelEnPeriodo = (nivel: number, periodo: number) =>
  nivel % 2 === (periodo === 1 ? 1 : 0);

@Injectable()
export class EmisionService {
  constructor(private readonly prisma: PrismaService) {}

  async obtenerCatalogos(semestre: number, year: number) {
    const [salas, profesores, cursos] = await Promise.all([
      this.prisma.sala.findMany({
        where: { activo: true },
        orderBy: { nombre: 'asc' },
      }),
      this.prisma.profesor.findMany({
        include: { usuario: { select: { nombre: true } } },
        orderBy: { usuario: { nombre: 'asc' } },
      }),
      this.prisma.curso.findMany({
        where: { year },
        include: {
          asignatura: true,
          malla: { include: { plan: true } },
        },
        orderBy: [
          { codigo_asignatura: 'asc' },
          { tipo: 'asc' },
          { grupo: 'asc' },
        ],
      }),
    ]);

    const cursosPeriodo = cursos.filter((c) =>
      c.malla ? nivelEnPeriodo(c.malla.semestre, semestre) : c.semestre === semestre,
    );

    return {
      salas: salas.map((s) => ({
        id: s.id_sala,
        label: `${s.nombre} (Cap. ${s.capacidad})`,
      })),
      profesores: profesores.map((p) => ({
        id: p.id_usuario,
        label: `${p.usuario.nombre} (${p.contrato})`,
      })),
      cursos: cursosPeriodo.map((c) => ({
        id: c.id_curso,
        label: `${c.codigo_asignatura} - ${c.asignatura.nombre} [${c.tipo} · Grupo ${c.grupo}]`,
      })),
    };
  }

  async obtenerHorarioInstitucional(
    semestre: number,
    year: number,
    tipoFiltro: 'SALA' | 'PROFESOR' | 'CURSO',
    valorId: number,
  ) {
    const dias = await this.prisma.dia.findMany({
      where: { nombre: { in: DIAS_HABILES } },
      orderBy: { id_dia: 'asc' },
    });

    let tituloFiltro = '';
    let subtituloFiltro = '';
    let planTitulo = 'PLAN ICCI 2019';

    if (tipoFiltro === 'SALA') {
      const sala = await this.prisma.sala.findUnique({
        where: { id_sala: valorId },
      });
      if (!sala) throw new NotFoundException('Sala no encontrada');
      tituloFiltro = `SALA: ${sala.nombre}`;
      subtituloFiltro = `Capacidad: ${sala.capacidad} alumnos · Tipo: ${sala.tipo}`;
    } else if (tipoFiltro === 'PROFESOR') {
      const prof = await this.prisma.profesor.findUnique({
        where: { id_usuario: valorId },
        include: { usuario: { select: { nombre: true } } },
      });
      if (!prof) throw new NotFoundException('Profesor no encontrado');
      tituloFiltro = `DOCENTE: ${prof.usuario.nombre}`;
      subtituloFiltro = `Contrato: ${prof.contrato}`;
    } else if (tipoFiltro === 'CURSO') {
      const curso = await this.prisma.curso.findUnique({
        where: { id_curso: valorId },
        include: {
          asignatura: true,
          malla: { include: { plan: true } },
        },
      });
      if (!curso) throw new NotFoundException('Curso no encontrado');
      tituloFiltro = `CURSO: ${curso.codigo_asignatura} - ${curso.asignatura.nombre}`;
      subtituloFiltro = `Actividad: ${curso.tipo} · Grupo: ${curso.grupo}`;
      if (curso.malla?.plan) {
        planTitulo = `PLAN ${curso.malla.plan.codigo_carrera} (${curso.malla.plan.year})`;
      }
    }

    // 1. Obtener filas vigentes en pantalla (ACTIVO por plan; si no existe, PROPUESTA)
    const filasBrutas = await this.prisma.horario.findMany({
      where: {
        estado: { in: [EstadoHorario.ACTIVO, EstadoHorario.PROPUESTA] },
        curso: { year },
        dia: { nombre: { in: DIAS_HABILES } },
      },
      include: {
        sala: true,
        dia: true,
        curso: {
          include: {
            asignatura: true,
            malla: { include: { plan: true } },
            cargaDocentes: {
              include: {
                profesor: { include: { usuario: { select: { nombre: true } } } },
              },
            },
          },
        },
      },
    });

    const filasPeriodo = filasBrutas.filter((f) =>
      f.curso.malla ? nivelEnPeriodo(f.curso.malla.semestre, semestre) : f.curso.semestre === semestre,
    );

    const planesActivos = new Set(
      filasPeriodo
        .filter((f) => f.estado === EstadoHorario.ACTIVO)
        .map((f) => f.curso.malla?.id_plan ?? null),
    );

    const filasVigentes = filasPeriodo.filter((f) =>
      planesActivos.has(f.curso.malla?.id_plan ?? null)
        ? f.estado === EstadoHorario.ACTIVO
        : f.estado === EstadoHorario.PROPUESTA,
    );

    // 2. Obtener asignaturas externas del período
    const externosBrutos = await this.prisma.horarioExterno.findMany({
      where: {
        curso: { year },
        dia: { nombre: { in: DIAS_HABILES } },
      },
      include: {
        sala: true,
        dia: true,
        curso: {
          include: {
            asignatura: true,
            malla: true,
          },
        },
      },
    });

    const externosPeriodo = externosBrutos.filter((x) =>
      nivelEnPeriodo(x.curso.malla?.semestre ?? x.curso.semestre, semestre),
    );

    // 3. Filtrar según criterio elegido (SALA, PROFESOR o CURSO)
    const internasFiltradas = filasVigentes.filter((f) => {
      if (tipoFiltro === 'SALA') return f.id_sala === valorId;
      if (tipoFiltro === 'PROFESOR') {
        return f.curso.cargaDocentes.some((cd) => cd.id_usuario === valorId);
      }
      return f.id_curso === valorId;
    });

    const externasFiltradas = externosPeriodo.filter((x) => {
      if (tipoFiltro === 'SALA') return x.id_sala === valorId;
      if (tipoFiltro === 'CURSO') return x.id_curso === valorId;
      return false; // Profesores del departamento no dictan ramos externos
    });

    const estadosPresentes = new Set(internasFiltradas.map((f) => f.estado));
    const estadoReporte =
      estadosPresentes.size === 0
        ? 'SIN_HORARIO'
        : estadosPresentes.size > 1
          ? 'MIXTO'
          : [...estadosPresentes][0];

    const celdas = [
      ...internasFiltradas.map((h) => ({
        id_dia: h.id_dia,
        bloque_numero: h.id_bloque,
        codigo: h.curso.codigo_asignatura,
        asignatura: h.curso.asignatura.nombre,
        tipo_curso: h.curso.tipo,
        grupo: h.curso.grupo,
        docentes: h.curso.cargaDocentes.map((cd) => cd.profesor.usuario.nombre),
        sala: h.sala.nombre,
        origen: 'INTERNA' as const,
      })),
      ...externasFiltradas.map((he) => ({
        id_dia: he.id_dia,
        bloque_numero: he.id_bloque,
        codigo: he.curso.codigo_asignatura,
        asignatura: he.curso.asignatura.nombre,
        tipo_curso: he.curso.tipo,
        grupo: he.curso.grupo,
        docentes: ['Docente Externo'],
        sala: he.sala?.nombre ?? he.sala_externa ?? 'Sala externa',
        origen: 'EXTERNA' as const,
      })),
    ];

    return {
      estado_horario: estadoReporte,
      semestre,
      year,
      planTitulo,
      tipoFiltro,
      tituloFiltro,
      subtituloFiltro,
      dias,
      bloques: BLOQUES_PEDAGOGICOS,
      celdas,
    };
  }
}