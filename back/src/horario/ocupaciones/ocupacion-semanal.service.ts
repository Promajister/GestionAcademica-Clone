import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AlcanceBloqueProtegido } from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';
import { rangoSemestre } from '../common/semestres';
import { PropuestasService } from '../propuestas/propuestas.service';
import { QueryOcupacionSemanalDto } from './dto/query-ocupacion-semanal.dto';
import {
  UsoPuntual,
  aFechaUtc,
  diasDeSemana,
  hoyEnChile,
  semanaDeFecha,
  semanaInicial,
  semanasDelSemestre,
  semanasVecinas,
  sumarDias,
  usosDeLaSemana,
  usosPuntuales,
} from './ocupacion-semanal';

@Injectable()
export class OcupacionSemanalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly propuestas: PropuestasService,
  ) {}

  // HOR-106: clases, reservas semanales y ocupaciones puntuales de una sala en una semana.
  // Las clases salen de PropuestasService.clases(), como en Grilla semanal: por plan, el
  // horario vigente o la propuesta guardada (nunca el borrador), más las externas.
  async consultar(q: QueryOcupacionSemanalDto) {
    const sala = await this.prisma.sala.findUnique({
      where: { id_sala: q.id_sala },
      select: { id_sala: true, nombre: true, tipo: true, capacidad: true },
    });
    if (!sala) throw new NotFoundException('Sala no encontrada');

    const { year, periodo, actividades } = await this.propuestas.clases(q);
    const semestre = rangoSemestre(year, periodo as 1 | 2);
    const semanas = semanasDelSemestre(semestre);
    const semana = q.fecha
      ? semanaDeFecha(semanas, q.fecha)
      : semanaInicial(semanas, hoyEnChile());
    if (!semana) {
      throw new BadRequestException(
        `La fecha ${q.fecha} está fuera del semestre (${semestre.inicio} a ${semestre.fin})`,
      );
    }

    const [reservas, puntuales] = await Promise.all([
      this.prisma.bloqueProtegido.findMany({
        where: { alcance: AlcanceBloqueProtegido.SALA, id_sala: sala.id_sala },
        select: {
          nombre: true,
          id_bloque: true,
          dia: { select: { nombre: true } },
        },
      }),
      this.prisma.ocupacionPuntual.findMany({
        where: {
          id_sala: sala.id_sala,
          fecha: {
            gte: aFechaUtc(semana.lunes),
            lt: aFechaUtc(sumarDias(semana.lunes, 7)),
          },
        },
        select: { fecha: true, id_bloque: true },
      }),
    ]);

    // La grilla va de lunes a viernes; lo del fin de semana se informa aparte
    const sabado = aFechaUtc(sumarDias(semana.lunes, 5));
    const fin_de_semana: UsoPuntual[] = usosPuntuales(
      puntuales.filter((o) => o.fecha >= sabado),
    );
    const dias = diasDeSemana(semana.lunes, semestre);

    return {
      year,
      periodo,
      semestre,
      sala,
      semanas,
      semana: { ...semana, ...semanasVecinas(semanas, semana) },
      dias,
      usos: usosDeLaSemana({
        id_sala: sala.id_sala,
        dias,
        actividades,
        reservas: reservas.map((r) => ({
          nombre: r.nombre,
          dia: r.dia.nombre,
          id_bloque: r.id_bloque,
        })),
        puntuales: puntuales.filter((o) => o.fecha < sabado),
      }),
      fin_de_semana,
    };
  }
}
