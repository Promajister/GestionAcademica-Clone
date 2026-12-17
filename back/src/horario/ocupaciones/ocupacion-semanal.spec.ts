import { Actividad } from '../propuestas/actividades';
import {
  actividadesDeFecha,
  diaDeFecha,
  diasDeSemana,
  hoyEnChile,
  lunesDe,
  semanaDeFecha,
  semanaInicial,
  semanasDelSemestre,
  semanasVecinas,
  usosDeLaSemana,
  usosPuntuales,
} from './ocupacion-semanal';

// Parte un miércoles y termina un jueves
const SEMESTRE = { inicio: '2026-08-12', fin: '2026-09-03' };
const semanas = semanasDelSemestre(SEMESTRE);

const clase = (p: Partial<Actividad> = {}): Actividad => ({
  id: 'x',
  origen: 'INTERNA',
  id_curso: 1,
  codigo: 'HG077',
  nombre: 'HISTORIA',
  grupo: 'A',
  nivel: 2,
  id_plan: 2,
  codigo_carrera: '311',
  id_dia: 3,
  dia: 'MIERCOLES',
  bloque_inicio: 1,
  bloque_fin: 2,
  id_sala: 10,
  sala: 'Sala 121',
  sala_externa: null,
  docentes: [{ id_usuario: 5, nombre: 'Docente Uno' }],
  estado: 'PROPUESTA',
  ...p,
});

const puntual = (fecha: string, id_bloque: number) => ({
  fecha: new Date(`${fecha}T00:00:00.000Z`),
  id_bloque,
});

const usos = (
  lunes: string,
  p: Partial<Parameters<typeof usosDeLaSemana>[0]> = {},
) =>
  usosDeLaSemana({
    id_sala: 10,
    dias: diasDeSemana(lunes, SEMESTRE),
    actividades: [],
    reservas: [],
    puntuales: [],
    ...p,
  });

describe('semanas del semestre (HOR-63 CA1, HOR-108)', () => {
  it('la semana va del lunes al domingo, sin correrse de día', () => {
    expect(lunesDe('2026-12-14')).toBe('2026-12-14');
    expect(lunesDe('2026-12-17')).toBe('2026-12-14');
    expect(lunesDe('2026-12-20')).toBe('2026-12-14');
    expect(diaDeFecha('2026-12-17')).toBe('JUEVES');
  });

  it('cruza el cambio de mes y el cambio de hora de Chile (06/09/2026)', () => {
    expect(lunesDe('2026-10-01')).toBe('2026-09-28');
    expect(lunesDe('2026-09-06')).toBe('2026-08-31');
    expect(lunesDe('2026-09-07')).toBe('2026-09-07');
  });

  it('hoy se calcula en la hora de Chile, no en UTC', () => {
    // 22:30 del domingo 13 en Chile ya es lunes 14 en UTC
    expect(hoyEnChile(new Date('2026-12-14T01:30:00.000Z'))).toBe('2026-12-13');
  });

  it('incluye completas la primera y la última semana', () => {
    expect(semanas).toEqual([
      { numero: 1, lunes: '2026-08-10', viernes: '2026-08-14' },
      { numero: 2, lunes: '2026-08-17', viernes: '2026-08-21' },
      { numero: 3, lunes: '2026-08-24', viernes: '2026-08-28' },
      { numero: 4, lunes: '2026-08-31', viernes: '2026-09-04' },
    ]);
  });

  it('no hay semana anterior en la primera ni siguiente en la última', () => {
    expect(semanasVecinas(semanas, semanas[0])).toEqual({
      anterior: null,
      siguiente: '2026-08-17',
    });
    expect(semanasVecinas(semanas, semanas[2])).toEqual({
      anterior: '2026-08-17',
      siguiente: '2026-08-31',
    });
    expect(semanasVecinas(semanas, semanas[3])).toEqual({
      anterior: '2026-08-24',
      siguiente: null,
    });
  });

  it('una fecha fuera del semestre no tiene semana', () => {
    expect(semanaDeFecha(semanas, '2026-08-20')?.numero).toBe(2);
    expect(semanaDeFecha(semanas, '2026-08-09')).toBeNull();
    expect(semanaDeFecha(semanas, '2026-09-07')).toBeNull();
  });

  it('abre en la semana de hoy o en la más cercana del semestre', () => {
    expect(semanaInicial(semanas, '2026-08-25').numero).toBe(3);
    expect(semanaInicial(semanas, '2026-01-05').numero).toBe(1);
    expect(semanaInicial(semanas, '2026-12-17').numero).toBe(4);
  });
});

describe('usos de la sala en la semana (HOR-63 CA2)', () => {
  it('une clases, reservas y ocupaciones puntuales, cada una con su fecha', () => {
    const r = usos('2026-08-17', {
      actividades: [clase()],
      reservas: [
        { nombre: 'Consejo', dia: 'LUNES', id_bloque: 8, fecha: null },
        { nombre: 'Consejo', dia: 'LUNES', id_bloque: 7, fecha: null },
      ],
      puntuales: [puntual('2026-08-21', 3)],
    });
    expect(
      r.map((u) => [u.tipo, u.dia, u.fecha, u.bloque_inicio, u.bloque_fin]),
    ).toEqual([
      ['RESERVA', 'LUNES', '2026-08-17', 7, 8],
      ['CLASE', 'MIERCOLES', '2026-08-19', 1, 2],
      ['PUNTUAL', 'VIERNES', '2026-08-21', 3, 3],
    ]);
    expect(r[1]).toMatchObject({ hora_inicio: '08:00', hora_fin: '09:30' });
  });

  it('una ocupación sobre una clase no la oculta: se entregan las dos', () => {
    const r = usos('2026-08-17', {
      actividades: [clase()],
      puntuales: [puntual('2026-08-19', 1)],
    });
    expect(r.map((u) => u.tipo)).toEqual(['CLASE', 'PUNTUAL']);
  });

  it('no incluye clases de otra sala ni externas sin sala del departamento', () => {
    expect(
      usos('2026-08-17', {
        actividades: [
          clase({ id_sala: 11 }),
          clase({ origen: 'EXTERNA', id_sala: null, sala_externa: 'A-1' }),
        ],
      }),
    ).toEqual([]);
  });

  it('fuera del semestre no hay clases, pero sí ocupaciones puntuales', () => {
    const r = usos('2026-08-10', {
      actividades: [clase({ dia: 'MARTES', id_dia: 2 }), clase()],
      puntuales: [puntual('2026-08-11', 1)],
    });
    expect(r.map((u) => [u.tipo, u.fecha])).toEqual([
      ['PUNTUAL', '2026-08-11'],
      ['CLASE', '2026-08-12'],
    ]);
  });

  it('una reserva de una sola fecha aparece solo en su semana', () => {
    const reservas = [1, 2].map((id_bloque) => ({
      nombre: 'Capacitación',
      dia: 'MARTES',
      id_bloque,
      fecha: new Date('2026-08-18T00:00:00.000Z'),
    }));
    expect(usos('2026-08-17', { reservas })).toMatchObject([
      {
        tipo: 'RESERVA',
        semanal: false,
        nombre: 'Capacitación',
        fecha: '2026-08-18',
        bloque_inicio: 1,
        bloque_fin: 2,
      },
    ]);
    expect(usos('2026-08-24', { reservas })).toEqual([]);
  });

  it('no une una reserva semanal con una de una fecha del mismo nombre', () => {
    const r = usos('2026-08-17', {
      reservas: [
        { nombre: 'Consejo', dia: 'LUNES', id_bloque: 1, fecha: null },
        {
          nombre: 'Consejo',
          dia: 'LUNES',
          id_bloque: 2,
          fecha: new Date('2026-08-17T00:00:00.000Z'),
        },
      ],
    });
    expect(r.map((u) => [u.bloque_inicio, u.bloque_fin])).toEqual([
      [1, 1],
      [2, 2],
    ]);
  });

  it('las actividades de otros alcances se agrupan por fecha y destinatario', () => {
    const fila = (fecha: string, id_bloque: number, semestre: number) => ({
      nombre: 'Charla',
      alcance: 'ESTUDIANTES',
      codigo_carrera: '311',
      semestre,
      contrato: null,
      docente: null,
      fecha: new Date(`${fecha}T00:00:00.000Z`),
      id_bloque,
    });
    const r = actividadesDeFecha([
      fila('2026-08-20', 4, 2),
      fila('2026-08-20', 3, 2),
      fila('2026-08-20', 5, 4),
      fila('2026-08-18', 1, 2),
    ]);
    expect(
      r.map((a) => [a.dia, a.semestre, a.bloque_inicio, a.bloque_fin]),
    ).toEqual([
      ['MARTES', 2, 1, 1],
      ['JUEVES', 2, 3, 4],
      ['JUEVES', 4, 5, 5],
    ]);
  });

  it('une bloques seguidos, sin cruzar la colación ni mezclar fechas', () => {
    const r = usosPuntuales([
      puntual('2026-08-18', 7),
      puntual('2026-08-18', 6),
      puntual('2026-08-18', 5),
      puntual('2026-08-19', 8),
    ]);
    expect(r.map((u) => [u.fecha, u.bloque_inicio, u.bloque_fin])).toEqual([
      ['2026-08-18', 5, 6],
      ['2026-08-18', 7, 7],
      ['2026-08-19', 8, 8],
    ]);
  });
});
