import { BadRequestException, ConflictException } from '@nestjs/common';
import { SOLO_SEMANALES, leerFechaProtegido } from '../common/protegidos-fecha';
import {
  choqueConBloqueProtegido,
  choqueConOcupaciones,
} from '../common/choques';
import { BloquesProtegidosService } from './bloques-protegidos.service';

jest.mock('prisma/prisma.service', () => ({ PrismaService: class {} }), {
  virtual: true,
});

const DIAS = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];
const FECHA = new Date('2026-12-15T00:00:00.000Z'); // martes

const crearPrisma = () => {
  const p: any = {
    dia: {
      findMany: jest.fn(({ where }) =>
        DIAS.map((nombre, i) => ({ id_dia: i + 1, nombre })).filter((d) =>
          where.nombre.in.includes(d.nombre),
        ),
      ),
    },
    sala: {
      findUnique: jest
        .fn()
        .mockResolvedValue({ nombre: 'Sala 121', activo: true }),
    },
    horario: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    horarioExterno: {
      findMany: jest.fn().mockResolvedValue([]),
      findFirst: jest.fn().mockResolvedValue(null),
    },
    ocupacionPuntual: { findFirst: jest.fn().mockResolvedValue(null) },
    bloqueProtegido: {
      findFirst: jest.fn().mockResolvedValue(null),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      createMany: jest.fn(),
      deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
  };
  p.$transaction = jest.fn((f) => f(p));
  return p;
};

const fila = (id: number, id_bloque: number, fecha: Date | null) => ({
  id_bloque_protegido: id,
  nombre: 'Charla',
  alcance: 'UNIVERSIDAD',
  id_dia: 2,
  id_bloque,
  fecha,
  codigo_carrera: null,
  semestre: null,
  contrato: null,
  id_usuario: null,
  id_sala: null,
  responsable: null,
  dia: { nombre: 'MARTES' },
});

describe('fecha de un bloque protegido', () => {
  it('deduce el día sin correrse por la zona horaria', () => {
    expect(leerFechaProtegido('2026-12-15')).toEqual({
      fecha: FECHA,
      dia: 'MARTES',
    });
    // Primer lunes con el horario de verano de Chile
    expect(leerFechaProtegido('2026-09-07')).toMatchObject({ dia: 'LUNES' });
  });

  it.each(['2026-12-19', '2026-12-20', '2026-02-31', '15/12/2026', ''])(
    'rechaza fin de semana, fecha inexistente u otro formato: %s',
    (f) => expect(leerFechaProtegido(f)).toHaveProperty('error'),
  );
});

describe('BloquesProtegidosService con fecha', () => {
  let prisma: any;
  let service: BloquesProtegidosService;
  const base = {
    nombre: 'Charla',
    alcance: 'UNIVERSIDAD' as const,
    bloque_inicio: 1,
    bloque_fin: 2,
  };
  const reserva = {
    ...base,
    alcance: 'SALA' as const,
    id_sala: 4,
    fecha: '2026-12-15',
    responsable: 'Ana Rojas',
  };

  beforeEach(() => {
    prisma = crearPrisma();
    service = new BloquesProtegidosService(prisma);
  });

  it('crea las filas con la fecha y su día de la semana', async () => {
    const r = await service.create({ ...base, fecha: '2026-12-15' });
    expect(r).toMatchObject({
      fecha: '2026-12-15',
      dias: ['MARTES'],
      total_creados: 2,
    });
    expect(
      prisma.bloqueProtegido.createMany.mock.calls[0][0].data,
    ).toMatchObject([
      { id_dia: 2, id_bloque: 1, fecha: FECHA },
      { id_dia: 2, id_bloque: 2, fecha: FECHA },
    ]);
  });

  it('sin fecha sigue siendo semanal', async () => {
    await service.create({ ...base, dias: ['LUNES', 'JUEVES'] });
    const { data } = prisma.bloqueProtegido.createMany.mock.calls[0][0];
    expect(data).toHaveLength(4);
    expect(data.every((d: any) => d.fecha === null)).toBe(true);
  });

  it('el duplicado se busca en la misma fecha', async () => {
    await service.create({ ...base, fecha: '2026-12-15' });
    expect(
      prisma.bloqueProtegido.findFirst.mock.calls[0][0].where.fecha,
    ).toEqual(FECHA);
  });

  it('rechaza indicar días junto con la fecha, y un sábado', async () => {
    await expect(
      service.create({ ...base, fecha: '2026-12-15', dias: ['LUNES'] }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.create({ ...base, fecha: '2026-12-19' }),
    ).rejects.toThrow('lunes a viernes');
  });

  it('una reserva de sala con fecha no pisa otra reserva ni una ocupación puntual', async () => {
    prisma.bloqueProtegido.findFirst.mockImplementation(({ where }: any) =>
      where.OR ? { nombre: 'Consejo', fecha: null, id_bloque: 1 } : null,
    );
    await expect(service.create(reserva)).rejects.toThrow(ConflictException);

    prisma.bloqueProtegido.findFirst.mockResolvedValue(null);
    prisma.ocupacionPuntual.findFirst.mockResolvedValue({ id_bloque: 2 });
    await expect(service.create(reserva)).rejects.toThrow('ocupación puntual');
    expect(prisma.bloqueProtegido.createMany).not.toHaveBeenCalled();
  });

  it('HOR-21: sobre una clase la guarda, porque tiene prioridad, y avisa qué clase cede la sala', async () => {
    prisma.horario.findMany.mockResolvedValue([
      {
        curso: { codigo_asignatura: 'HG077', grupo: 'A' },
        dia: { nombre: 'MARTES' },
        id_bloque: 1,
      },
    ]);
    const r = await service.create(reserva);
    expect(r.total_creados).toBe(2);
    expect(r.advertencias).toEqual([
      'HG077 (grupo A) el MARTES bloque 1 no tendrá la sala el 2026-12-15: la reserva tiene prioridad',
    ]);
    const { where } = prisma.horario.findMany.mock.calls[0][0];
    expect(where).toMatchObject({
      curso: { year: 2026, semestre: 2 },
      id_sala: 4,
      id_dia: 2,
      id_bloque: { in: [1, 2] },
      estado: { in: ['ACTIVO', 'PROPUESTA'] }, // el borrador no cuenta
    });
  });

  it('HOR-21: también avisa por una clase externa', async () => {
    prisma.horarioExterno.findMany.mockResolvedValue([
      {
        curso: { codigo_asignatura: 'EX010', grupo: 'B' },
        dia: { nombre: 'MARTES' },
        id_bloque: 2,
      },
    ]);
    const r = await service.create(reserva);
    expect(r.advertencias[0]).toContain('EX010 (grupo B)');
  });

  it('HOR-21: fuera de las fechas de clases no busca clases', async () => {
    const r = await service.create({ ...reserva, fecha: '2026-12-22' });
    expect(r.total_creados).toBe(2);
    expect(r.advertencias).toEqual([]);
    expect(prisma.horario.findMany).not.toHaveBeenCalled();
  });

  it('HOR-21: guarda el responsable y lo exige en la reserva de una fecha', async () => {
    const r = await service.create(reserva);
    expect(r).toMatchObject({ responsable: 'Ana Rojas', advertencias: [] });
    expect(
      prisma.bloqueProtegido.createMany.mock.calls[0][0].data,
    ).toMatchObject([
      { id_bloque: 1, responsable: 'Ana Rojas' },
      { id_bloque: 2, responsable: 'Ana Rojas' },
    ]);
    await expect(
      service.create({ ...reserva, responsable: '  ' }),
    ).rejects.toThrow('responsable');
    await expect(
      service.create({ ...reserva, responsable: undefined }),
    ).rejects.toThrow(BadRequestException);
  });

  it('HOR-21: los demás bloques no guardan responsable', async () => {
    await service.create({ ...base, fecha: '2026-12-15', responsable: 'X' });
    await service.create({ ...reserva, fecha: undefined, dias: ['LUNES'] });
    const datos = prisma.bloqueProtegido.createMany.mock.calls.flatMap(
      (c: any) => c[0].data,
    );
    expect(datos.every((d: any) => d.responsable === null)).toBe(true);
  });

  it('HOR-21: la reserva semanal solo avisa si hay clases', async () => {
    prisma.horario.findMany.mockResolvedValue([
      {
        curso: { codigo_asignatura: 'HG077', grupo: 'A' },
        dia: { nombre: 'LUNES' },
        id_bloque: 1,
      },
    ]);
    const r = await service.create({ ...reserva, fecha: undefined, dias: ['LUNES'] });
    expect(r.advertencias).toEqual([
      'HG077 (grupo A) el LUNES bloque 1 ya está en la sala: vuelve a generar la propuesta',
    ]);
  });

  it('HOR-21: editar el responsable conserva la fecha y reemplaza todo el bloque', async () => {
    const f = { ...fila(1, 1, FECHA), alcance: 'SALA', id_sala: 4, responsable: 'Ana Rojas' };
    prisma.bloqueProtegido.findUnique.mockResolvedValue(f);
    prisma.bloqueProtegido.findMany.mockResolvedValue([f]);
    await service.update(1, { responsable: 'Luis Soto' });
    expect(
      prisma.bloqueProtegido.createMany.mock.calls[0][0].data,
    ).toMatchObject([{ id_bloque: 1, fecha: FECHA, responsable: 'Luis Soto' }]);
  });

  it('editar pasa de semanal a una fecha reemplazando todo el rango', async () => {
    const filas = [fila(1, 1, null), fila(2, 2, null), fila(3, 5, null)];
    prisma.bloqueProtegido.findUnique.mockResolvedValue(filas[0]);
    prisma.bloqueProtegido.findMany.mockResolvedValue(filas);
    await service.update(1, {
      fecha: '2026-12-15',
      bloque_inicio: 3,
      bloque_fin: 4,
    });
    expect(prisma.bloqueProtegido.deleteMany.mock.calls[0][0].where).toEqual({
      id_bloque_protegido: { in: [1, 2] }, // el 5 es otro rango
    });
    expect(
      prisma.bloqueProtegido.createMany.mock.calls[0][0].data,
    ).toMatchObject([
      { id_bloque: 3, fecha: FECHA },
      { id_bloque: 4, fecha: FECHA },
    ]);
  });

  it('editar con fecha null lo vuelve semanal en el mismo día', async () => {
    prisma.bloqueProtegido.findUnique.mockResolvedValue(fila(1, 1, FECHA));
    prisma.bloqueProtegido.findMany.mockResolvedValue([fila(1, 1, FECHA)]);
    await service.update(1, { fecha: null });
    expect(
      prisma.bloqueProtegido.createMany.mock.calls[0][0].data,
    ).toMatchObject([{ id_dia: 2, id_bloque: 1, fecha: null }]);
  });

  it('no se arrastra en la semana tipo', async () => {
    prisma.bloqueProtegido.findMany.mockResolvedValue([fila(1, 1, FECHA)]);
    await expect(
      service.mover({ ids: [1], dia: 'LUNES', bloque_inicio: 1 }),
    ).rejects.toThrow('una sola fecha');
  });

  it('los aplicables a la semana tipo excluyen los de una fecha', async () => {
    await service.findAplicables({ codigo_carrera: '311', semestre: 2 });
    expect(
      prisma.bloqueProtegido.findMany.mock.calls[0][0].where,
    ).toMatchObject(SOLO_SEMANALES);
  });

  it('la lista separa cada fecha y no une sobre la colación', async () => {
    prisma.bloqueProtegido.findMany.mockResolvedValue([
      fila(1, 6, FECHA),
      fila(2, 7, FECHA),
      fila(3, 6, new Date('2026-12-22T00:00:00.000Z')),
      fila(4, 6, null),
    ]);
    const r = await service.findAll({});
    expect(r.map((b) => [b.fecha, b.bloque_inicio, b.bloque_fin])).toEqual([
      [null, 6, 6],
      ['2026-12-15', 6, 6],
      ['2026-12-15', 7, 7],
      ['2026-12-22', 6, 6],
    ]);
  });
});

describe('choques con bloques de una sola fecha', () => {
  const where = (p: any) => p.bloqueProtegido.findFirst.mock.calls[0][0].where;

  it('un bloque semanal externo solo mira las reservas semanales', async () => {
    const p = crearPrisma();
    await choqueConOcupaciones(p, { id_sala: 4, id_dia: 2, bloque_numero: 1 });
    expect(where(p)).toMatchObject({ fecha: null });
    await choqueConBloqueProtegido(p, { id_dia: 2, bloques: [1] });
    expect(p.bloqueProtegido.findMany.mock.calls[0][0].where).toMatchObject({
      fecha: null,
    });
  });

  it('una ocupación puntual respeta las reservas semanales y las de su fecha', async () => {
    const p = crearPrisma();
    p.bloqueProtegido.findFirst.mockResolvedValue({
      nombre: 'Capacitación',
      fecha: FECHA,
      dia: { nombre: 'MARTES' },
    });
    const r = await choqueConOcupaciones(p, {
      id_sala: 4,
      bloque_numero: 1,
      fecha: FECHA,
    });
    expect(where(p)).toMatchObject({
      id_dia: 2,
      OR: [{ fecha: null }, { fecha: FECHA }],
    });
    expect(r).toContain('MARTES 2026-12-15');
  });
});
