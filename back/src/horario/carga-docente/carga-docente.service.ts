import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TipoOrigen } from '@prisma/client';

import { AsignarCargaDto } from './dto/create-carga.dto';
import { PrismaService } from '../../../prisma/prisma.service';
import { horasSemanalesDelCurso } from '../common/horas-curso';

@Injectable()
export class CargaDocenteService {
  constructor(private prisma: PrismaService) {}

  // Resuelve CA4 (solo activos) y CA3 (cálculo total de bloques/horas)
  async obtenerProfesoresParaAsignacion() {
    const profesores = await this.prisma.profesor.findMany({
      where: { usuario: { activo: true } },
      include: {
        cargaDocentes: true, // Incluimos sus cargas para calcular el total (HOR-43)
        usuario: true,
      },
      orderBy: { usuario: { nombre: 'asc' } },
    });

    return profesores.map((profesor) => ({
      id_usuario: profesor.id_usuario,
      nombre: profesor.usuario.nombre,
      contrato: profesor.contrato,
      // CA3: Sumamos las horas de todas las cargas que ya tiene asignadas
      total_horas_asignadas: profesor.cargaDocentes.reduce(
        (total, carga) => total + carga.cantidad_horas,
        0,
      ),
    }));
  }

  // Resuelve CA2 (Identificar pendientes). Solo asignaturas propias.
  // Sin semestre se listan todos los niveles; cada curso trae su malla y plan para filtrar en pantalla
  async obtenerCursosConEstadoPendiente(
    semestreActual: number | undefined,
    yearActual: number,
  ) {
    const cursos = await this.prisma.curso.findMany({
      where: {
        // `semestre` del filtro es el nivel de la malla (curso.semestre es el período del año)
        ...(semestreActual != null && { malla: { semestre: semestreActual } }),
        year: yearActual,
        asignatura: { origen: TipoOrigen.INTERNA },
      },
      include: {
        asignatura: true,
        malla: { include: { plan: true } },
        cargaDocentes: {
          include: { profesor: { include: { usuario: true } } },
        },
      },
      orderBy: [{ codigo_asignatura: 'asc' }, { grupo: 'asc' }],
    });

    return cursos.map((curso) => ({
      ...curso,
      // CA2: Si el arreglo de cargaDocentes está vacío, es true (pendiente)
      es_pendiente: curso.cargaDocentes.length === 0,
    }));
  }

  // Resuelve CA1 (Asignar uno o más profesores)
  async asignarCarga(dto: AsignarCargaDto) {
    const curso = await this.prisma.curso.findUnique({
      where: { id_curso: dto.id_curso },
      include: { asignatura: true },
    });
    if (!curso) {
      throw new NotFoundException('El curso no existe');
    }
    if (curso.asignatura.origen !== TipoOrigen.INTERNA) {
      throw new BadRequestException(
        'Solo se asigna carga docente a asignaturas propias',
      );
    }

    // Entre todos los profesores no se superan las horas semanales del curso, que dependen de su
    // tipo (cátedra, taller o laboratorio). Sin horas definidas para ese tipo no hay límite
    const horasCurso = horasSemanalesDelCurso(curso.tipo, curso.asignatura);
    const horasAsignadas = dto.profesores.reduce(
      (total, prof) => total + prof.cantidad_horas,
      0,
    );
    if (horasCurso > 0 && horasAsignadas > horasCurso) {
      throw new BadRequestException(
        `La suma de horas asignadas (${horasAsignadas} hrs) supera las horas semanales del curso (${horasCurso} hrs)`,
      );
    }

    const ids = dto.profesores.map((p) => p.id_usuario);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('Un profesor está repetido en la lista');
    }

    // CA4: solo profesores registrados y activos
    const activos = await this.prisma.profesor.findMany({
      where: { id_usuario: { in: ids }, usuario: { activo: true } },
      select: { id_usuario: true },
    });
    if (activos.length !== ids.length) {
      throw new BadRequestException(
        'Todos los profesores deben estar registrados como docentes y activos',
      );
    }

    // Reemplaza las asignaciones del curso en una sola transacción
    return this.prisma.$transaction([
      this.prisma.cargaDocente.deleteMany({
        where: { id_curso: dto.id_curso },
      }),
      this.prisma.cargaDocente.createMany({
        data: dto.profesores.map((prof) => ({
          id_curso: dto.id_curso,
          id_usuario: prof.id_usuario,
          cantidad_horas: prof.cantidad_horas,
        })),
      }),
    ]);
  }

  async eliminarCarga(id_curso: number, id_usuario: number) {
    const carga = await this.prisma.cargaDocente.findFirst({
      where: { id_curso, id_usuario },
    });
    if (!carga) {
      throw new NotFoundException('La asignación no existe');
    }

    return this.prisma.cargaDocente.delete({
      where: { id_carga: carga.id_carga },
    });
  }
}
