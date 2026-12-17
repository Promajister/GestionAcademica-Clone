import { Actividad } from '../propuestas/actividades';
import { FILAS_HOJA, actividadesDeHoja, estadoDeHoja } from './hoja';

const clase = (cambios: Partial<Actividad>): Actividad => ({
  id: 'x',
  origen: 'INTERNA',
  id_curso: 1,
  codigo: 'HG077',
  nombre: 'MUNDO ANTIGUO',
  grupo: 'A',
  nivel: 2,
  id_plan: 10,
  codigo_carrera: '311',
  id_dia: 1,
  dia: 'LUNES',
  bloque_inicio: 1,
  bloque_fin: 2,
  id_sala: 5,
  sala: 'Sala 121',
  sala_externa: null,
  docentes: [],
  estado: 'PROPUESTA',
  ...cambios,
});
const docente = (id_usuario: number) =>
  ({ id_usuario, nombre: `D${id_usuario}` }) as Actividad['docentes'][number];

describe('Hoja de horario institucional (HOR-99)', () => {
  const clases = [
    clase({ id: 'a', docentes: [docente(1)] }),
    clase({ id: 'b', nivel: 4, docentes: [docente(1), docente(2)] }),
    clase({ id: 'c', id_plan: 20, id_sala: 6 }),
    clase({ id: 'd', origen: 'EXTERNA', id_sala: null, estado: null }),
  ];
  const ids = (xs: Actividad[]) => xs.map((x) => x.id);

  it('por curso: solo ese plan y semestre, con sus externas', () => {
    expect(
      ids(actividadesDeHoja(clases, { tipo: 'CURSO', id: 10, nivel: 2 })),
    ).toEqual(['a', 'd']);
  });

  it('por profesor: todas sus clases, también las compartidas', () => {
    expect(ids(actividadesDeHoja(clases, { tipo: 'PROFESOR', id: 1 }))).toEqual(
      ['a', 'b'],
    );
    expect(ids(actividadesDeHoja(clases, { tipo: 'PROFESOR', id: 2 }))).toEqual(
      ['b'],
    );
  });

  it('por sala: de cualquier plan y semestre', () => {
    expect(ids(actividadesDeHoja(clases, { tipo: 'SALA', id: 5 }))).toEqual([
      'a',
      'b',
    ]);
  });

  it('el estado ignora las externas', () => {
    expect(estadoDeHoja(clases)).toBe('PROPUESTA');
    expect(estadoDeHoja([clases[3]])).toBeNull();
    expect(estadoDeHoja([clases[0], clase({ estado: 'ACTIVO' })])).toBe(
      'MIXTO',
    );
  });

  it('seis filas de dos bloques, con las horas de la hoja del departamento', () => {
    expect(
      FILAS_HOJA.map(
        (f) =>
          `${f.hora_inicio}-${f.hora_fin} (${f.bloque_inicio}-${f.bloque_fin})`,
      ),
    ).toEqual([
      '08:00-09:30 (1-2)',
      '09:40-11:10 (3-4)',
      '11:20-12:50 (5-6)',
      '14:45-16:15 (7-8)',
      '16:20-17:50 (9-10)',
      '17:55-19:25 (11-12)',
    ]);
  });
});
