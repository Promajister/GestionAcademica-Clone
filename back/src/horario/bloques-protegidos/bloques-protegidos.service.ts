import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AlcanceBloqueProtegido,
  EstadoHorario,
  Prisma,
  TipoContrato,
  TipoDia,
} from '@prisma/client';
import { PrismaService } from 'prisma/prisma.service';

import { CreateBloqueProtegidoDto } from './dto/create-bloque-protegido.dto';
import { UpdateBloqueProtegidoDto } from './dto/update-bloque-protegido.dto';
import { QueryBloqueProtegidoDto } from './dto/query-bloque-protegido.dto';
import { QueryAplicablesDto } from './dto/query-aplicables.dto';
import { MoverBloqueProtegidoDto } from './dto/mover-bloque-protegido.dto';
import { bloquePorNumero, mismaJornada, rangoBloques } from '../common/grilla';
import { formatoFecha } from '../common/choques';
import { rangoSemestre } from '../common/semestres';
import {
  SOLO_SEMANALES,
  leerFechaProtegido,
  vigentesEnFecha,
} from '../common/protegidos-fecha';

type Tx = Prisma.TransactionClient;

type BloqueProtegidoConRelaciones = Prisma.BloqueProtegidoGetPayload<{
  include: {
    dia: true;
    bloque: true;
    carrera: true;
    profesor: {
      include: { usuario: true };
    };
    sala: true;
  };
}>;

export interface BloqueProtegidoAgrupado {
  id_bloque_protegido: number;
  ids: number[];
  nombre: string;
  alcance: AlcanceBloqueProtegido;
  dia: string;
  id_dia: number;
  // YYYY-MM-DD si es de una sola fecha; null si se repite cada semana
  fecha: string | null;
  // Quién pide la reserva de sala de una sola fecha; null en el resto
  responsable: string | null;
  bloque_inicio: number;
  bloque_fin: number;
  bloques: number[];
  hora_inicio: string;
  hora_fin: string;
  codigo_carrera: string | null;
  semestre: number | null;
  contrato: TipoContrato | null;
  id_usuario: number | null;
  id_sala: number | null;
  sala: { id_sala: number; nombre: string } | null;
  carrera: { codigo: string; nombre: string } | null;
  profesor: {
    id_usuario: number;
    contrato: TipoContrato;
    usuario: { id: number; nombre: string; email: string } | null;
  } | null;
}

const mismaFecha = (a: Date | null, b: Date | null) =>
  (a?.getTime() ?? null) === (b?.getTime() ?? null);

@Injectable()
export class BloquesProtegidosService {
  constructor(private prisma: PrismaService) {}

  // Helper para agrupar filas consecutivas del mismo bloque protegido en un rango
  private agrupar(
    filas: BloqueProtegidoConRelaciones[],
  ): BloqueProtegidoAgrupado[] {
    // Primero los semanales; después los de una sola fecha, en orden de fecha
    const ordenadas = [...filas].sort((a, b) => {
      const porFecha = (a.fecha?.getTime() ?? 0) - (b.fecha?.getTime() ?? 0);
      if (porFecha) return porFecha;
      if (a.id_dia !== b.id_dia) return a.id_dia - b.id_dia;
      if (a.nombre !== b.nombre) return a.nombre.localeCompare(b.nombre);
      if (a.alcance !== b.alcance) return a.alcance.localeCompare(b.alcance);
      const cA = a.codigo_carrera ?? '';
      const cB = b.codigo_carrera ?? '';
      if (cA !== cB) return cA.localeCompare(cB);
      const sA = a.semestre ?? 0;
      const sB = b.semestre ?? 0;
      if (sA !== sB) return sA - sB;
      const uA = a.id_usuario ?? 0;
      const uB = b.id_usuario ?? 0;
      if (uA !== uB) return uA - uB;
      const salaA = a.id_sala ?? 0;
      const salaB = b.id_sala ?? 0;
      if (salaA !== salaB) return salaA - salaB;
      return a.id_bloque - b.id_bloque;
    });

    const grupos: BloqueProtegidoAgrupado[] = [];
    let actual: BloqueProtegidoConRelaciones[] = [];

    const mismoGrupo = (
      x: BloqueProtegidoConRelaciones,
      y: BloqueProtegidoConRelaciones,
    ) =>
      mismaFecha(x.fecha, y.fecha) &&
      x.responsable === y.responsable &&
      // Los de una fecha no se unen sobre la colación, así cada tramo se puede editar
      (!y.fecha || mismaJornada(x.id_bloque, y.id_bloque)) &&
      x.id_dia === y.id_dia &&
      x.nombre === y.nombre &&
      x.alcance === y.alcance &&
      x.codigo_carrera === y.codigo_carrera &&
      x.semestre === y.semestre &&
      x.contrato === y.contrato &&
      x.id_usuario === y.id_usuario &&
      x.id_sala === y.id_sala;

    for (const f of ordenadas) {
      if (actual.length === 0) {
        actual.push(f);
      } else {
        const prev = actual[actual.length - 1];
        if (mismoGrupo(prev, f) && f.id_bloque === prev.id_bloque + 1) {
          actual.push(f);
        } else {
          grupos.push(this.construirAgrupado(actual));
          actual = [f];
        }
      }
    }

    if (actual.length > 0) {
      grupos.push(this.construirAgrupado(actual));
    }

    return grupos;
  }

  private construirAgrupado(
    items: BloqueProtegidoConRelaciones[],
  ): BloqueProtegidoAgrupado {
    const primero = items[0];
    const ultimo = items[items.length - 1];
    const bInicio = bloquePorNumero(primero.id_bloque);
    const bFin = bloquePorNumero(ultimo.id_bloque);

    return {
      id_bloque_protegido: primero.id_bloque_protegido,
      ids: items.map((i) => i.id_bloque_protegido),
      nombre: primero.nombre,
      alcance: primero.alcance,
      dia: primero.dia?.nombre ?? '',
      id_dia: primero.id_dia,
      fecha: primero.fecha ? formatoFecha(primero.fecha) : null,
      responsable: primero.responsable ?? null,
      bloque_inicio: primero.id_bloque,
      bloque_fin: ultimo.id_bloque,
      bloques: items.map((i) => i.id_bloque),
      hora_inicio: bInicio?.hora_inicio ?? '',
      hora_fin: bFin?.hora_fin ?? '',
      codigo_carrera: primero.codigo_carrera ?? null,
      semestre: primero.semestre ?? null,
      contrato: primero.contrato ?? null,
      id_usuario: primero.id_usuario ?? null,
      id_sala: primero.id_sala ?? null,
      sala: primero.sala
        ? { id_sala: primero.sala.id_sala, nombre: primero.sala.nombre }
        : null,
      carrera: primero.carrera
        ? { codigo: primero.carrera.codigo, nombre: primero.carrera.nombre }
        : null,
      profesor: primero.profesor
        ? {
            id_usuario: primero.profesor.id_usuario,
            contrato: primero.profesor.contrato,
            usuario: primero.profesor.usuario
              ? {
                  id: primero.profesor.usuario.id,
                  nombre: primero.profesor.usuario.nombre,
                  email: primero.profesor.usuario.email,
                }
              : null,
          }
        : null,
    };
  }

  // ---------- GET /horario/bloques-protegidos ----------
  async findAll(
    q: QueryBloqueProtegidoDto,
  ): Promise<BloqueProtegidoAgrupado[]> {
    const where: Prisma.BloqueProtegidoWhereInput = {};

    if (q.tipo) where.fecha = q.tipo === 'FECHA' ? { not: null } : null;
    if (q.alcance) where.alcance = q.alcance;
    if (q.dia) where.dia = { nombre: q.dia as TipoDia };
    if (q.codigo_carrera) where.codigo_carrera = q.codigo_carrera;
    if (q.semestre !== undefined) where.semestre = q.semestre;
    if (q.id_usuario !== undefined) where.id_usuario = q.id_usuario;
    if (q.id_sala !== undefined) where.id_sala = q.id_sala;

    const filas = await this.prisma.bloqueProtegido.findMany({
      where,
      include: {
        dia: true,
        bloque: true,
        carrera: true,
        profesor: {
          include: { usuario: true },
        },
        sala: true,
      },
      orderBy: [{ id_dia: 'asc' }, { id_bloque: 'asc' }],
    });

    return this.agrupar(filas);
  }

  // ---------- GET /horario/bloques-protegidos/aplicables ----------
  // Los de la semana tipo: no incluye los de una sola fecha
  async findAplicables(
    q: QueryAplicablesDto,
  ): Promise<BloqueProtegidoAgrupado[]> {
    let contratoProfesor: TipoContrato | null = null;
    if (q.id_usuario) {
      const prof = await this.prisma.profesor.findUnique({
        where: { id_usuario: q.id_usuario },
        select: { contrato: true },
      });
      if (prof) {
        contratoProfesor = prof.contrato;
      }
    }

    const condicionesAlcance: Prisma.BloqueProtegidoWhereInput[] = [];

    // Para grupo (carrera + semestre) o consulta institucional
    if (q.codigo_carrera || (!q.codigo_carrera && !q.id_usuario)) {
      condicionesAlcance.push({ alcance: 'UNIVERSIDAD' });
      condicionesAlcance.push({ alcance: 'FACULTAD' });
    }

    if (q.codigo_carrera) {
      condicionesAlcance.push({
        alcance: 'CARRERA',
        codigo_carrera: q.codigo_carrera,
      });
      if (q.semestre !== undefined && q.semestre !== null) {
        condicionesAlcance.push({
          alcance: { in: ['ESTUDIANTES', 'PRACTICA_PREPRACTICA'] },
          codigo_carrera: q.codigo_carrera,
          semestre: q.semestre,
        });
      }
    }

    // Para académico
    if (q.id_usuario) {
      condicionesAlcance.push({
        alcance: 'ACADEMICO_INDIVIDUAL',
        id_usuario: q.id_usuario,
      });
      if (contratoProfesor) {
        condicionesAlcance.push({
          alcance: 'ACADEMICOS',
          OR: [{ contrato: null }, { contrato: contratoProfesor }],
        });
      } else {
        condicionesAlcance.push({
          alcance: 'ACADEMICOS',
        });
      }
    }

    // Reservas de una sala
    if (q.id_sala) {
      condicionesAlcance.push({ alcance: 'SALA', id_sala: q.id_sala });
    }

    if (condicionesAlcance.length === 0) {
      return [];
    }

    const filas = await this.prisma.bloqueProtegido.findMany({
      where: { ...SOLO_SEMANALES, OR: condicionesAlcance },
      include: {
        dia: true,
        bloque: true,
        carrera: true,
        profesor: {
          include: { usuario: true },
        },
        sala: true,
      },
      orderBy: [{ id_dia: 'asc' }, { id_bloque: 'asc' }],
    });

    return this.agrupar(filas);
  }

  // ---------- GET /horario/bloques-protegidos/profesores ----------
  async listProfesores() {
    return this.prisma.profesor.findMany({
      include: {
        usuario: {
          select: { id: true, nombre: true, email: true },
        },
      },
      orderBy: { usuario: { nombre: 'asc' } },
    });
  }

  // ---------- GET /horario/bloques-protegidos/:id ----------
  async findOne(id: number) {
    const bloque = await this.prisma.bloqueProtegido.findUnique({
      where: { id_bloque_protegido: id },
      include: {
        dia: true,
        bloque: true,
        carrera: true,
        profesor: {
          include: { usuario: true },
        },
        sala: true,
      },
    });
    if (!bloque) {
      throw new NotFoundException('Bloque protegido no encontrado');
    }
    return this.conFechaTexto(bloque);
  }

  // Como texto, para que el interceptor global de fechas no corra el día
  private conFechaTexto<T extends { fecha: Date | null }>(fila: T) {
    return { ...fila, fecha: fila.fecha ? formatoFecha(fila.fecha) : null };
  }

  // ---------- POST /horario/bloques-protegidos ----------
  async create(dto: CreateBloqueProtegidoDto) {
    return this.prisma.$transaction(async (tx) => {
      const r = await this.registrar(tx, dto);
      return { mensaje: 'Bloques protegidos creados correctamente', ...r };
    });
  }

  // Valida e inserta un bloque protegido, semanal (días × bloques) o de una sola fecha
  private async registrar(tx: Tx, dto: CreateBloqueProtegidoDto) {
    // 1. Validar rango de bloques
    if (dto.bloque_fin < dto.bloque_inicio) {
      throw new BadRequestException(
        'bloque_fin no puede ser menor que bloque_inicio',
      );
    }
    if (
      dto.bloque_inicio < 1 ||
      dto.bloque_inicio > 12 ||
      dto.bloque_fin < 1 ||
      dto.bloque_fin > 12
    ) {
      throw new BadRequestException(
        'Los bloques deben estar en el rango de 1 a 12',
      );
    }
    if (!mismaJornada(dto.bloque_inicio, dto.bloque_fin)) {
      throw new BadRequestException(
        'Un rango no puede cruzar la colación entre los bloques 6 y 7',
      );
    }

    // 2. Normalizar días; con fecha, el día se deduce de ella
    let fecha: Date | null = null;
    let diasNombres = (
      dto.dias && dto.dias.length > 0 ? dto.dias : dto.dia ? [dto.dia] : []
    ).map((d) => d.trim().toUpperCase());

    if (dto.fecha) {
      if (diasNombres.length > 0) {
        throw new BadRequestException(
          'Un bloque de una sola fecha no lleva días: se deducen de la fecha',
        );
      }
      const leida = leerFechaProtegido(dto.fecha);
      if ('error' in leida) throw new BadRequestException(leida.error);
      fecha = leida.fecha;
      diasNombres = [leida.dia];
    }

    if (diasNombres.length === 0) {
      throw new BadRequestException('Debe indicar al menos un día');
    }

    const diasValidosPermitidos = [
      'LUNES',
      'MARTES',
      'MIERCOLES',
      'JUEVES',
      'VIERNES',
    ];
    for (const d of diasNombres) {
      if (!diasValidosPermitidos.includes(d)) {
        throw new BadRequestException(
          `Día no válido o no permitido: ${d}. Solo se permiten días de lunes a viernes`,
        );
      }
    }

    const diasEncontrados = await tx.dia.findMany({
      where: { nombre: { in: diasNombres as TipoDia[] } },
    });
    if (diasEncontrados.length !== diasNombres.length) {
      throw new BadRequestException(
        'Uno o más días especificados no existen en el sistema',
      );
    }

    // 3. Validar destinatarios según el alcance
    await this.validarDestinatario(tx, dto);

    // 4. Validar colisión / duplicado exacto (en fechas distintas no es duplicado)
    const bloquesNums = rangoBloques(dto.bloque_inicio, dto.bloque_fin);
    const cuando = (dia: string) =>
      fecha ? `${dia} ${formatoFecha(fecha)}` : dia;
    for (const dia of diasEncontrados) {
      for (const bNum of bloquesNums) {
        const duplicado = await tx.bloqueProtegido.findFirst({
          where: {
            id_dia: dia.id_dia,
            id_bloque: bNum,
            fecha,
            nombre: dto.nombre,
            alcance: dto.alcance,
            codigo_carrera: dto.codigo_carrera ?? null,
            semestre: dto.semestre ?? null,
            contrato: dto.contrato ?? null,
            id_usuario: dto.id_usuario ?? null,
            id_sala: dto.id_sala ?? null,
          },
        });
        if (duplicado) {
          throw new ConflictException(
            `Ya existe un bloque protegido idéntico para ${cuando(dia.nombre)} bloque ${bNum}`,
          );
        }
      }
    }

    const reservaSala =
      dto.alcance === AlcanceBloqueProtegido.SALA && dto.id_sala
        ? dto.id_sala
        : null;
    // HOR-21: la reserva de una sola fecha es una ocupación puntual: lleva responsable
    const responsable = reservaSala && fecha ? dto.responsable?.trim() || null : null;
    if (reservaSala && fecha && !responsable) {
      throw new BadRequestException(
        'Una reserva de sala de una sola fecha debe indicar el responsable',
      );
    }
    if (reservaSala && fecha) {
      await this.rechazarSalaOcupada(
        tx,
        reservaSala,
        fecha,
        diasEncontrados[0].id_dia,
        bloquesNums,
      );
    }

    // 5. Expandir días × bloques e insertar
    const registrosAInsertar: Prisma.BloqueProtegidoCreateManyInput[] = [];
    for (const dia of diasEncontrados) {
      for (const bNum of bloquesNums) {
        registrosAInsertar.push({
          nombre: dto.nombre,
          alcance: dto.alcance,
          id_dia: dia.id_dia,
          id_bloque: bNum,
          fecha,
          responsable,
          codigo_carrera: dto.codigo_carrera ?? null,
          semestre: dto.semestre ?? null,
          contrato: dto.contrato ?? null,
          id_usuario: dto.id_usuario ?? null,
          id_sala: dto.id_sala ?? null,
        });
      }
    }

    await tx.bloqueProtegido.createMany({
      data: registrosAInsertar,
    });

    // Con clases en esos bloques solo se avisa. Semanal: la propuesta se vuelve a generar
    // respetándola. De una fecha: tiene prioridad, ese día la clase no tiene la sala
    const advertencias = !reservaSala
      ? []
      : fecha
        ? (
            await this.clasesEnFecha(
              tx,
              reservaSala,
              diasEncontrados[0].id_dia,
              bloquesNums,
              fecha,
            )
          ).map(
            (c) =>
              `${c} no tendrá la sala el ${formatoFecha(fecha)}: la reserva tiene prioridad`,
          )
        : await this.clasesEnReserva(
            tx,
            reservaSala,
            diasEncontrados.map((d) => d.id_dia),
            bloquesNums,
          );

    return {
      advertencias,
      total_creados: registrosAInsertar.length,
      nombre: dto.nombre,
      alcance: dto.alcance,
      dias: diasNombres,
      fecha: fecha ? formatoFecha(fecha) : null,
      responsable,
      bloque_inicio: dto.bloque_inicio,
      bloque_fin: dto.bloque_fin,
    };
  }

  // HOR-21 CA2: una reserva de una sola fecha no puede pisar otra reserva (semanal o de ese
  // día) ni una ocupación puntual. Sobre una clase sí: es un bloqueo y tiene prioridad (decisión
  // del PO, 17/12); se avisa qué clases no tendrán la sala ese día
  private async rechazarSalaOcupada(
    tx: Tx,
    id_sala: number,
    fecha: Date,
    id_dia: number,
    bloques: number[],
  ) {
    const reserva = await tx.bloqueProtegido.findFirst({
      where: {
        alcance: AlcanceBloqueProtegido.SALA,
        id_sala,
        id_dia,
        id_bloque: { in: bloques },
        ...vigentesEnFecha(fecha),
      },
      orderBy: { id_bloque: 'asc' },
    });
    if (reserva) {
      throw new ConflictException(
        `La sala ya está reservada («${reserva.nombre}», ${reserva.fecha ? 'solo ese día' : 'todas las semanas'}) el ${formatoFecha(fecha)} bloque ${reserva.id_bloque}`,
      );
    }
    const puntual = await tx.ocupacionPuntual.findFirst({
      where: { id_sala, fecha, id_bloque: { in: bloques } },
      orderBy: { id_bloque: 'asc' },
    });
    if (puntual) {
      throw new ConflictException(
        `La sala tiene una ocupación puntual el ${formatoFecha(fecha)} bloque ${puntual.id_bloque}`,
      );
    }
  }

  // Clases que usan la sala el día de la semana de la fecha, si la fecha cae dentro de las
  // clases de un semestre. Cuentan el horario vigente y la propuesta guardada (lo mismo que
  // muestra "Por semana"), no el borrador, más las asignaturas externas
  private async clasesEnFecha(
    tx: Tx,
    id_sala: number,
    id_dia: number,
    bloques: number[],
    fecha: Date,
  ): Promise<string[]> {
    const year = fecha.getUTCFullYear();
    const texto = formatoFecha(fecha);
    const periodo = ([1, 2] as const).find((p) => {
      const r = rangoSemestre(year, p);
      return texto >= r.inicio && texto <= r.fin;
    });
    if (!periodo) return [];
    const filtro = {
      curso: { year, semestre: periodo },
      id_sala,
      id_dia,
      id_bloque: { in: bloques },
    };
    const [propias, externas] = await Promise.all([
      tx.horario.findMany({
        where: {
          ...filtro,
          estado: { in: [EstadoHorario.ACTIVO, EstadoHorario.PROPUESTA] },
        },
        include: { dia: true, curso: true },
      }),
      tx.horarioExterno.findMany({
        where: filtro,
        include: { dia: true, curso: true },
      }),
    ]);
    return this.describirClases([...propias, ...externas]).map(
      ({ clase, rango }) => `${clase} ${rango}`,
    );
  }

  // Una línea por clase y día, con su rango de bloques (ej. "HG057 (grupo A) el LUNES bloques 1-2")
  private describirClases(
    filas: {
      curso: { codigo_asignatura: string; grupo: string };
      dia: { nombre: string };
      id_bloque: number;
    }[],
  ): { clase: string; rango: string }[] {
    const porClase = new Map<string, number[]>();
    for (const h of filas) {
      const k = `${h.curso.codigo_asignatura} (grupo ${h.curso.grupo}) el ${h.dia.nombre}`;
      porClase.set(k, [...(porClase.get(k) ?? []), h.id_bloque]);
    }
    return [...porClase].map(([clase, bs]) => {
      const u = [...new Set(bs)].sort((a, b) => a - b);
      const rango = u.length > 1 ? `bloques ${u[0]}-${u[u.length - 1]}` : `bloque ${u[0]}`;
      return { clase, rango };
    });
  }

  // ---------- PATCH /horario/bloques-protegidos/:id ----------
  // Con rango, días o fecha se edita el bloque completo como se ve en la lista (todas sus
  // filas seguidas). Sin ellos, solo los datos de la fila indicada
  async update(id: number, dto: UpdateBloqueProtegidoDto) {
    const bloque = await this.prisma.bloqueProtegido.findUnique({
      where: { id_bloque_protegido: id },
      include: { dia: true },
    });
    if (!bloque) {
      throw new NotFoundException('Bloque protegido no encontrado');
    }

    if (
      dto.bloque_inicio !== undefined ||
      dto.bloque_fin !== undefined ||
      dto.fecha !== undefined ||
      // El responsable se edita en todo el bloque, con las mismas validaciones que al crearlo
      dto.responsable !== undefined ||
      dto.dias?.length ||
      dto.dia
    ) {
      return this.editarRango(bloque, dto);
    }
    if (bloque.fecha && dto.id_dia !== undefined) {
      throw new BadRequestException(
        'El día de un bloque de una sola fecha se cambia con su fecha',
      );
    }

    const data: Prisma.BloqueProtegidoUncheckedUpdateInput = {};
    if (dto.nombre !== undefined) data.nombre = dto.nombre;
    if (dto.alcance !== undefined) data.alcance = dto.alcance;
    if (dto.id_dia !== undefined) data.id_dia = dto.id_dia;
    if (dto.id_bloque !== undefined) data.id_bloque = dto.id_bloque;
    if (dto.codigo_carrera !== undefined)
      data.codigo_carrera = dto.codigo_carrera;
    if (dto.semestre !== undefined) data.semestre = dto.semestre;
    if (dto.contrato !== undefined) data.contrato = dto.contrato;
    if (dto.id_usuario !== undefined) data.id_usuario = dto.id_usuario;
    if (dto.id_sala !== undefined) data.id_sala = dto.id_sala;

    const fila = await this.prisma.bloqueProtegido.update({
      where: { id_bloque_protegido: id },
      data,
      include: {
        dia: true,
        bloque: true,
        carrera: true,
        profesor: {
          include: { usuario: true },
        },
        sala: true,
      },
    });
    return this.conFechaTexto(fila);
  }

  // Reemplaza las filas del bloque por las del formulario, con las mismas validaciones que
  // al crearlo. Permite pasar de semanal a una sola fecha y al revés
  private async editarRango(
    bloque: Prisma.BloqueProtegidoGetPayload<{ include: { dia: true } }>,
    dto: UpdateBloqueProtegidoDto,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const filas = await this.filasSeguidas(tx, bloque);
      const fecha =
        dto.fecha !== undefined
          ? dto.fecha
          : bloque.fecha
            ? formatoFecha(bloque.fecha)
            : null;
      const dias = dto.dias?.length ? dto.dias : dto.dia ? [dto.dia] : null;
      // Si cambia el alcance, el destinatario es el que viene con él
      const destinatario = dto.alcance ? dto : bloque;

      await tx.bloqueProtegido.deleteMany({
        where: {
          id_bloque_protegido: { in: filas.map((f) => f.id_bloque_protegido) },
        },
      });
      const r = await this.registrar(tx, {
        nombre: dto.nombre ?? bloque.nombre,
        alcance: dto.alcance ?? bloque.alcance,
        bloque_inicio: dto.bloque_inicio ?? filas[0].id_bloque,
        bloque_fin: dto.bloque_fin ?? filas[filas.length - 1].id_bloque,
        fecha,
        dias: dias ?? (fecha ? undefined : [bloque.dia.nombre]),
        codigo_carrera: destinatario.codigo_carrera ?? undefined,
        semestre: destinatario.semestre ?? undefined,
        contrato: destinatario.contrato ?? undefined,
        id_usuario: destinatario.id_usuario ?? undefined,
        id_sala: destinatario.id_sala ?? undefined,
        responsable:
          dto.responsable !== undefined
            ? dto.responsable
            : (bloque.responsable ?? undefined),
      });
      return { mensaje: 'Bloque protegido actualizado correctamente', ...r };
    });
  }

  // Filas del mismo bloque protegido (nombre, alcance, destinatario, día y fecha)
  private mismoBloque(b: {
    nombre: string;
    alcance: AlcanceBloqueProtegido;
    id_dia: number;
    fecha: Date | null;
    responsable: string | null;
    codigo_carrera: string | null;
    semestre: number | null;
    contrato: TipoContrato | null;
    id_usuario: number | null;
    id_sala: number | null;
  }) {
    return {
      nombre: b.nombre,
      alcance: b.alcance,
      id_dia: b.id_dia,
      fecha: b.fecha,
      responsable: b.responsable,
      codigo_carrera: b.codigo_carrera,
      semestre: b.semestre,
      contrato: b.contrato,
      id_usuario: b.id_usuario,
      id_sala: b.id_sala,
    };
  }

  // Las filas seguidas que la lista muestra como un solo rango junto a la indicada
  private async filasSeguidas(
    tx: Tx,
    bloque: Parameters<BloquesProtegidosService['mismoBloque']>[0] & {
      id_bloque: number;
      id_bloque_protegido: number;
    },
  ) {
    const filas = await tx.bloqueProtegido.findMany({
      where: this.mismoBloque(bloque),
      orderBy: { id_bloque: 'asc' },
    });
    const pos = filas.findIndex(
      (f) => f.id_bloque_protegido === bloque.id_bloque_protegido,
    );
    if (pos < 0) {
      throw new NotFoundException(
        'El bloque protegido ya no existe; recarga la lista',
      );
    }
    const unidas = (i: number) =>
      filas[i + 1].id_bloque === filas[i].id_bloque + 1 &&
      (!bloque.fecha ||
        mismaJornada(filas[i].id_bloque, filas[i + 1].id_bloque));
    let desde = pos;
    let hasta = pos;
    while (desde > 0 && unidas(desde - 1)) desde--;
    while (hasta < filas.length - 1 && unidas(hasta)) hasta++;
    return filas.slice(desde, hasta + 1);
  }

  // ---------- PATCH /horario/bloques-protegidos/mover ----------
  // Mueve un bloque registrado (sus filas seguidas) a otro día y bloque de inicio
  async mover(dto: MoverBloqueProtegidoDto) {
    return this.prisma.$transaction(async (tx) => {
      const ids = [...new Set(dto.ids)];
      const filas = await tx.bloqueProtegido.findMany({
        where: { id_bloque_protegido: { in: ids } },
        include: { dia: true },
        orderBy: { id_bloque: 'asc' },
      });
      if (filas.length !== ids.length) {
        throw new NotFoundException(
          'El bloque protegido ya no existe; recarga la lista',
        );
      }

      // Deben ser los bloques seguidos de un mismo bloque protegido
      const p = filas[0];
      // La grilla donde se arrastra es la semana tipo
      if (filas.some((f) => f.fecha)) {
        throw new BadRequestException(
          'Un bloque de una sola fecha no se arrastra: edita su fecha',
        );
      }
      const mismoGrupo = filas.every(
        (f, i) =>
          f.id_dia === p.id_dia &&
          f.nombre === p.nombre &&
          f.alcance === p.alcance &&
          f.codigo_carrera === p.codigo_carrera &&
          f.semestre === p.semestre &&
          f.contrato === p.contrato &&
          f.id_usuario === p.id_usuario &&
          f.id_sala === p.id_sala &&
          f.id_bloque === p.id_bloque + i,
      );
      if (!mismoGrupo) {
        throw new BadRequestException(
          'Solo se mueven los bloques seguidos de un mismo bloque protegido',
        );
      }

      const largo = filas.length;
      const fin = dto.bloque_inicio + largo - 1;
      if (fin > 12 || !mismaJornada(dto.bloque_inicio, fin)) {
        throw new BadRequestException(
          `Un bloque de ${largo} bloque(s) no cabe desde el bloque ${dto.bloque_inicio}: no puede cruzar la colación ni pasar del bloque 12`,
        );
      }

      const dia = await tx.dia.findFirst({
        where: { nombre: dto.dia as TipoDia },
      });
      if (!dia) {
        throw new BadRequestException(`Día no válido: ${dto.dia}`);
      }
      if (dia.id_dia === p.id_dia && dto.bloque_inicio === p.id_bloque) {
        throw new BadRequestException('El bloque ya está en ese lugar');
      }

      const duplicado = await tx.bloqueProtegido.findFirst({
        where: {
          ...SOLO_SEMANALES,
          id_bloque_protegido: { notIn: ids },
          id_dia: dia.id_dia,
          id_bloque: { in: rangoBloques(dto.bloque_inicio, fin) },
          nombre: p.nombre,
          alcance: p.alcance,
          codigo_carrera: p.codigo_carrera,
          semestre: p.semestre,
          contrato: p.contrato,
          id_usuario: p.id_usuario,
          id_sala: p.id_sala,
        },
      });
      if (duplicado) {
        throw new ConflictException(
          `Ya existe un bloque protegido idéntico el ${dia.nombre} bloque ${duplicado.id_bloque}`,
        );
      }

      for (const [i, f] of filas.entries()) {
        await tx.bloqueProtegido.update({
          where: { id_bloque_protegido: f.id_bloque_protegido },
          data: { id_dia: dia.id_dia, id_bloque: dto.bloque_inicio + i },
        });
      }

      return {
        mensaje: `'${p.nombre}' movido al ${dia.nombre} bloques ${dto.bloque_inicio}-${fin}`,
        ids,
        // Para deshacer desde la pantalla
        desde: { dia: p.dia.nombre, bloque_inicio: p.id_bloque },
      };
    });
  }

  // ---------- DELETE /horario/bloques-protegidos/:id ----------
  async remove(id: number, grupo?: boolean) {
    const bloque = await this.prisma.bloqueProtegido.findUnique({
      where: { id_bloque_protegido: id },
    });
    if (!bloque) {
      throw new NotFoundException('Bloque protegido no encontrado');
    }

    if (grupo) {
      // De una sola fecha: solo el tramo elegido (mañana y tarde se listan por separado)
      const where: Prisma.BloqueProtegidoWhereInput = bloque.fecha
        ? {
            id_bloque_protegido: {
              in: (await this.filasSeguidas(this.prisma, bloque)).map(
                (f) => f.id_bloque_protegido,
              ),
            },
          }
        : this.mismoBloque(bloque);
      const res = await this.prisma.bloqueProtegido.deleteMany({ where });
      return {
        mensaje: 'Rango de bloques protegidos eliminado correctamente',
        eliminados: res.count,
      };
    }

    await this.prisma.bloqueProtegido.delete({
      where: { id_bloque_protegido: id },
    });
    return {
      mensaje: 'Bloque protegido eliminado correctamente',
      eliminados: 1,
    };
  }

  // Clases que ya están en la sala en los bloques de una reserva semanal (horario vigente,
  // propuesta guardada o borrador: cualquiera de ellas tendría que regenerarse)
  private async clasesEnReserva(
    tx: Tx,
    id_sala: number,
    dias: number[],
    bloques: number[],
  ): Promise<string[]> {
    const filtro = {
      id_sala,
      id_dia: { in: dias },
      id_bloque: { in: bloques },
    };
    const [propias, externas] = await Promise.all([
      tx.horario.findMany({
        where: filtro,
        include: { dia: true, curso: true },
      }),
      tx.horarioExterno.findMany({
        where: filtro,
        include: { dia: true, curso: true },
      }),
    ]);
    return this.describirClases([...propias, ...externas]).map(
      ({ clase, rango }) =>
        `${clase} ${rango} ya está en la sala: vuelve a generar la propuesta`,
    );
  }

  private async validarDestinatario(tx: Tx, dto: CreateBloqueProtegidoDto) {
    if (
      dto.alcance !== AlcanceBloqueProtegido.SALA &&
      dto.id_sala !== undefined
    ) {
      throw new BadRequestException(
        `El alcance ${dto.alcance} no admite sala`,
      );
    }
    switch (dto.alcance) {
      case AlcanceBloqueProtegido.UNIVERSIDAD:
      case AlcanceBloqueProtegido.FACULTAD: {
        if (
          dto.codigo_carrera ||
          dto.semestre !== undefined ||
          dto.contrato ||
          dto.id_usuario !== undefined
        ) {
          throw new BadRequestException(
            `El alcance ${dto.alcance} no admite destinatario (carrera, semestre, contrato ni docente)`,
          );
        }
        break;
      }

      case AlcanceBloqueProtegido.CARRERA: {
        if (!dto.codigo_carrera) {
          throw new BadRequestException(
            'El alcance CARRERA requiere especificar codigo_carrera',
          );
        }
        if (
          dto.semestre !== undefined ||
          dto.contrato ||
          dto.id_usuario !== undefined
        ) {
          throw new BadRequestException(
            'El alcance CARRERA no admite semestre, contrato ni docente',
          );
        }
        const carrera = await tx.carrera.findUnique({
          where: { codigo: dto.codigo_carrera },
        });
        if (!carrera) {
          throw new BadRequestException(
            `La carrera con código ${dto.codigo_carrera} no existe`,
          );
        }
        break;
      }

      case AlcanceBloqueProtegido.ESTUDIANTES:
      case AlcanceBloqueProtegido.PRACTICA_PREPRACTICA: {
        if (!dto.codigo_carrera || dto.semestre === undefined) {
          throw new BadRequestException(
            `El alcance ${dto.alcance} requiere especificar codigo_carrera y semestre`,
          );
        }
        if (dto.contrato || dto.id_usuario !== undefined) {
          throw new BadRequestException(
            `El alcance ${dto.alcance} no admite contrato ni docente`,
          );
        }
        const carrera = await tx.carrera.findUnique({
          where: { codigo: dto.codigo_carrera },
        });
        if (!carrera) {
          throw new BadRequestException(
            `La carrera con código ${dto.codigo_carrera} no existe`,
          );
        }
        const malla = await tx.malla.findFirst({
          where: {
            semestre: dto.semestre,
            plan: { codigo_carrera: dto.codigo_carrera },
          },
        });
        if (!malla) {
          throw new BadRequestException(
            `El semestre ${dto.semestre} no existe en ninguna malla de la carrera ${dto.codigo_carrera}`,
          );
        }
        break;
      }

      case AlcanceBloqueProtegido.ACADEMICOS: {
        if (
          dto.codigo_carrera ||
          dto.semestre !== undefined ||
          dto.id_usuario !== undefined
        ) {
          throw new BadRequestException(
            'El alcance ACADEMICOS no admite carrera, semestre ni docente individual',
          );
        }
        break;
      }

      case AlcanceBloqueProtegido.ACADEMICO_INDIVIDUAL: {
        if (dto.id_usuario === undefined) {
          throw new BadRequestException(
            'El alcance ACADEMICO_INDIVIDUAL requiere especificar id_usuario',
          );
        }
        if (dto.codigo_carrera || dto.semestre !== undefined || dto.contrato) {
          throw new BadRequestException(
            'El alcance ACADEMICO_INDIVIDUAL no admite carrera, semestre ni contrato',
          );
        }
        const prof = await tx.profesor.findUnique({
          where: { id_usuario: dto.id_usuario },
        });
        if (!prof) {
          throw new BadRequestException(
            `El docente con id_usuario ${dto.id_usuario} no existe en Profesor`,
          );
        }
        break;
      }

      case AlcanceBloqueProtegido.SALA: {
        if (dto.id_sala === undefined) {
          throw new BadRequestException(
            'El alcance SALA requiere especificar la sala (id_sala)',
          );
        }
        if (
          dto.codigo_carrera ||
          dto.semestre !== undefined ||
          dto.contrato ||
          dto.id_usuario !== undefined
        ) {
          throw new BadRequestException(
            'El alcance SALA no admite carrera, semestre, contrato ni docente',
          );
        }
        const sala = await tx.sala.findUnique({
          where: { id_sala: dto.id_sala },
        });
        if (!sala || !sala.activo) {
          throw new BadRequestException(
            `La sala ${dto.id_sala} no existe o no está activa`,
          );
        }
        break;
      }
    }
  }
}
