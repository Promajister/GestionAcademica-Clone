import { Actividad } from './actividades';
import { clasesDelDocente, origenDelHorario } from './mi-horario';

const ANA = { id_usuario: 7, nombre: 'Ana Pérez' };
const LUIS = { id_usuario: 8, nombre: 'Luis Soto' };

const actividad = (
  id_curso: number,
  id_dia: number,
  bloque_inicio: number,
  bloque_fin: number,
  extra: Partial<Actividad> = {},
): Actividad => ({
  id: `a${id_curso}-${id_dia}-${bloque_inicio}`,
  origen: 'INTERNA',
  id_curso,
  codigo: `HG${id_curso}`,
  nombre: `Curso ${id_curso}`,
  grupo: 'A',
  nivel: 2,
  id_plan: 2,
  codigo_carrera: '311',
  id_dia,
  dia: 'LUNES',
  bloque_inicio,
  bloque_fin,
  id_sala: 1,
  sala: 'Sala 121',
  sala_externa: null,
  docentes: [ANA],
  estado: 'PROPUESTA',
  ...extra,
});

describe('clasesDelDocente (HOR-97)', () => {
  it('CA2: solo trae las clases del docente, con sala, día, bloques y horas', () => {
    const clases = clasesDelDocente(
      [
        actividad(1, 1, 3, 4),
        actividad(2, 1, 5, 6, { docentes: [LUIS], sala: 'Sala 104' }),
      ],
      ANA.id_usuario,
    );
    expect(clases).toHaveLength(1);
    expect(clases[0]).toMatchObject({
      codigo: 'HG1',
      dia: 'LUNES',
      bloque_inicio: 3,
      bloque_fin: 4,
      hora_inicio: '09:40',
      hora_fin: '11:10',
      sala: 'Sala 121',
    });
  });

  it('incluye las clases que comparte con otro docente (co-docencia)', () => {
    const clases = clasesDelDocente(
      [actividad(1, 2, 1, 2, { docentes: [LUIS, ANA] })],
      ANA.id_usuario,
    );
    expect(clases.map((c) => c.codigo)).toEqual(['HG1']);
  });

  it('ordena por día y luego por bloque', () => {
    const clases = clasesDelDocente(
      [actividad(1, 3, 1, 2), actividad(2, 1, 7, 8), actividad(3, 1, 1, 2)],
      ANA.id_usuario,
    );
    expect(clases.map((c) => `${c.id_dia}-${c.bloque_inicio}`)).toEqual([
      '1-1',
      '1-7',
      '3-1',
    ]);
  });

  it('usa la sala externa cuando la clase no está en una sala del departamento', () => {
    const [c] = clasesDelDocente(
      [
        actividad(1, 1, 1, 2, {
          id_sala: null,
          sala: null,
          sala_externa: 'Aula E-3',
        }),
      ],
      ANA.id_usuario,
    );
    expect(c.sala).toBe('Aula E-3');
  });

  it('sin clases asignadas devuelve una lista vacía', () => {
    expect(clasesDelDocente([actividad(1, 1, 1, 2)], 99)).toEqual([]);
  });
});

describe('origenDelHorario (HOR-97)', () => {
  it('indica si el horario es el vigente, la propuesta guardada o una mezcla', () => {
    const vigente = clasesDelDocente(
      [actividad(1, 1, 1, 2, { estado: 'ACTIVO' })],
      7,
    );
    const propuesta = clasesDelDocente([actividad(1, 1, 1, 2)], 7);
    const mixto = clasesDelDocente(
      [actividad(1, 1, 1, 2, { estado: 'ACTIVO' }), actividad(2, 2, 1, 2)],
      7,
    );
    expect(origenDelHorario(vigente)).toBe('ACTIVO');
    expect(origenDelHorario(propuesta)).toBe('PROPUESTA');
    expect(origenDelHorario(mixto)).toBe('MIXTO');
    expect(origenDelHorario([])).toBeNull();
  });
});
