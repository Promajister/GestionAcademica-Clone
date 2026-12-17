import {
  DestinoMover,
  OcupacionMover,
  SesionAMover,
  choqueAlMover,
  docentesSinDisponibilidad,
  esParAlineado,
} from './reglas-mover';

const sesion: SesionAMover = {
  id_curso: 10,
  id_plan: 1,
  nivel: 3,
  codigo: 'IN301',
  grupo: 'A',
  inscritos: 30,
};

const destino = (o: Partial<DestinoMover> = {}): DestinoMover => ({
  id_dia: 2,
  dia: 'Martes',
  bloques: [3, 4],
  id_sala: 5,
  sala: 'Sala 5',
  capacidad: 40,
  ...o,
});

const ocup = (o: Partial<OcupacionMover>): OcupacionMover => ({
  origen: 'INTERNA',
  id_curso: 99,
  id_plan: 1,
  nivel: 3,
  codigo: 'IN302',
  grupo: 'A',
  nombre: 'Otra',
  id_dia: 2,
  id_bloque: 3,
  id_sala: 7,
  sala: 'Sala 7',
  ...o,
});

describe('reglas-mover', () => {
  it('acepta un par alineado libre', () => {
    expect(choqueAlMover(sesion, destino(), [])).toBeNull();
  });

  it('R1: rechaza pares no alineados o fuera de la grilla', () => {
    expect(esParAlineado([2, 3])).toBe(false);
    expect(esParAlineado([12, 13])).toBe(false);
    expect(esParAlineado([5])).toBe(true);
    expect(choqueAlMover(sesion, destino({ bloques: [4, 5] }), [])).toMatch(/par de bloques/);
  });

  it('permite otra sesión del mismo curso el mismo día, en otros bloques', () => {
    const o = [ocup({ id_curso: 10, codigo: 'IN301', id_bloque: 9, id_sala: 1 })];
    expect(choqueAlMover(sesion, destino(), o)).toBeNull();
  });

  it('rechaza dejar el mismo curso dos veces en el mismo bloque', () => {
    const o = [ocup({ id_curso: 10, codigo: 'IN301', id_bloque: 3, id_sala: 1 })];
    expect(choqueAlMover(sesion, destino(), o)).toMatch(/mismo nivel/);
  });

  it('R2: rechaza una sala ocupada, también por una reserva o una externa', () => {
    expect(
      choqueAlMover(sesion, destino(), [ocup({ id_plan: 2, id_sala: 5 })]),
    ).toMatch(/ocupada/);
    expect(
      choqueAlMover(sesion, destino(), [
        ocup({ origen: 'RESERVA', id_curso: null, id_sala: 5, nombre: 'Reunión' }),
      ]),
    ).toMatch(/reserva «Reunión»/);
    expect(
      choqueAlMover(sesion, destino(), [ocup({ origen: 'EXTERNA', id_plan: null, id_sala: 5 })]),
    ).toMatch(/ocupada/);
  });

  it('R3: rechaza otra clase del mismo plan y nivel, salvo otro grupo de la misma asignatura', () => {
    expect(choqueAlMover(sesion, destino(), [ocup({})])).toMatch(/mismo nivel/);
    expect(
      choqueAlMover(sesion, destino(), [ocup({ codigo: 'IN301', grupo: 'B' })]),
    ).toBeNull();
    // Otro nivel u otro plan en otra sala no chocan
    expect(choqueAlMover(sesion, destino(), [ocup({ nivel: 5 })])).toBeNull();
    expect(choqueAlMover(sesion, destino(), [ocup({ id_plan: 2 })])).toBeNull();
  });

  it('R4: rechaza una sala sin capacidad, salvo cursos sin inscritos', () => {
    expect(choqueAlMover(sesion, destino({ capacidad: 20 }), [])).toMatch(/capacidad/);
    expect(
      choqueAlMover({ ...sesion, inscritos: 0 }, destino({ capacidad: 20 }), []),
    ).toBeNull();
  });

  it('advierte docentes por horas sin disponibilidad en el destino', () => {
    const avisos = docentesSinDisponibilidad(
      [
        { nombre: 'Ana', contrato: 'HORAS', disponibilidad: new Set(['2|3']) },
        { nombre: 'Luis', contrato: 'PLANTA', disponibilidad: new Set() },
        { nombre: 'Eva', contrato: 'HORAS', disponibilidad: new Set(['2|3', '2|4']) },
      ],
      destino(),
    );
    expect(avisos).toEqual(['Ana no declaró disponibilidad el Martes B3–B4']);
  });
});
