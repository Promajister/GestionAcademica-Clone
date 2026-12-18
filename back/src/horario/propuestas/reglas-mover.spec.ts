import {
  DestinoMover,
  OcupacionMover,
  SesionAMover,
  EntradaDestinos,
  choqueAlMover,
  destinosDeSesion,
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

  describe('destinosDeSesion (marcas al arrastrar)', () => {
    // Sesión de 2 bloques el lunes B1-B2 en la sala 5; un solo día para acotar
    const entrada = (o: Partial<EntradaDestinos> = {}): EntradaDestinos => ({
      sesion,
      largo: 2,
      actual: { id_dia: 1, bloque_inicio: 1, id_sala: 5 },
      dias: [{ id_dia: 2, clave: 'MARTES', nombre: 'Martes' }],
      salas: [
        { id_sala: 5, nombre: 'Sala 5', capacidad: 40 },
        { id_sala: 8, nombre: 'Sala 8', capacidad: 60 },
        { id_sala: 6, nombre: 'Sala 6', capacidad: 35 },
      ],
      docentes: [],
      ocupacion: [],
      protegidos: [],
      ...o,
    });
    const en = (r: ReturnType<typeof destinosDeSesion>, b: number) =>
      r.find((d) => d.bloque_inicio === b);

    it('ofrece solo pares alineados, sin el lugar actual', () => {
      const r = destinosDeSesion(
        entrada({ dias: [{ id_dia: 1, clave: 'LUNES', nombre: 'Lunes' }] }),
      );
      expect(r.map((d) => d.bloque_inicio)).toEqual([3, 5, 7, 9, 11]);
      expect(r.every((d) => d.estado === 'VALIDO' && d.id_sala === 5)).toBe(true);
    });

    it('con la sala ocupada propone la sala libre más pequeña que alcanza (CAMBIA_SALA)', () => {
      const r = destinosDeSesion(
        entrada({ ocupacion: [ocup({ id_plan: 2, id_sala: 5, id_bloque: 3 })] }),
      );
      expect(en(r, 3)).toMatchObject({ estado: 'CAMBIA_SALA', id_sala: 6, sala: 'Sala 6' });
      expect(en(r, 5)).toMatchObject({ estado: 'VALIDO', id_sala: 5 });
    });

    it('omite el destino si choca con el mismo nivel (ninguna sala lo arregla)', () => {
      const r = destinosDeSesion(entrada({ ocupacion: [ocup({ id_bloque: 4 })] }));
      expect(en(r, 3)).toBeUndefined();
    });

    it('advierte cruce de docente, bloque protegido y falta de disponibilidad', () => {
      const r = destinosDeSesion(
        entrada({
          docentes: [
            { id_usuario: 7, nombre: 'Ana', contrato: 'HORAS', disponibilidad: new Set(['2|3', '2|4']) },
          ],
          ocupacion: [ocup({ id_plan: 2, id_sala: 9, id_bloque: 3, docentes: [7] })],
          protegidos: [{ id_dia: 2, id_bloque: 5, nombre: 'Consejo' }],
        }),
      );
      expect(en(r, 3)).toMatchObject({ estado: 'VALIDO', cruce_docente: true });
      expect(en(r, 3)!.avisos[0]).toMatch(/Ana tiene otra clase/);
      expect(en(r, 5)!.cruce_docente).toBe(false);
      expect(en(r, 5)!.avisos).toEqual([
        'Ana no declaró disponibilidad el Martes B5–B6',
        'Cae en el bloque protegido «Consejo»',
      ]);
    });
  });
});
