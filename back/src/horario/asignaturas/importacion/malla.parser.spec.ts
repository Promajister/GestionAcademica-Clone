import {
  CeldaCruda,
  esPropia,
  leerMalla,
  semestreDeTitulo,
} from './malla.parser';

const planilla = (...filas: CeldaCruda[][]): CeldaCruda[][] => [
  ['Plan de Estudio', 'LICENCIATURA EN HISTORIA Y GEOGRAFÍA'],
  [],
  ['Año', '2005 versión 3', 'Decreto', '00.79/2005'],
  ['PM', 'Código', 'Asignatura', 'HC', 'HT', 'HL', 'SCT'],
  ...filas,
];

describe('malla.parser', () => {
  it('lee el plan y las asignaturas con el semestre de su sección', () => {
    const m = leerMalla(
      planilla(
        ['PRIMERO SEMESTRE'],
        [1, 'HG251', 'INTRODUCCION A LAS CIENCIAS SOCIALES', 6, 0, 0, 0],
        [],
        ['DÉCIMO SEMESTRE'],
        ['50', 'hg-411', ' MEMORIA  DE TITULO ', '12', null, '', 0],
      ),
    )!;
    expect(m).toMatchObject({
      carrera: 'LICENCIATURA EN HISTORIA Y GEOGRAFÍA',
      year: 2005,
      version: '3',
      omitidas: [],
    });
    expect(m.filas).toEqual([
      {
        fila: 6,
        codigo: 'HG251',
        nombre: 'INTRODUCCION A LAS CIENCIAS SOCIALES',
        semestre: 1,
        catedra: 6,
        taller: 0,
        lab: 0,
      },
      {
        fila: 9,
        codigo: 'HG411',
        nombre: 'MEMORIA DE TITULO',
        semestre: 10,
        catedra: 12,
        taller: 0,
        lab: 0,
      },
    ]);
  });

  it('informa las filas con problemas e ignora las vacías', () => {
    const m = leerMalla(
      planilla(
        [1, 'HG001', 'SIN SEMESTRE', 4, 0, 0],
        ['SEGUNDO SEMESTRE'],
        [2, 'X', 'CODIGO MALO', 4, 0, 0],
        [3, 'HG002', '', 4, 0, 0],
        [4, 'HG003', 'HORAS MALAS', 'cuatro', 0, 0],
        [5, 'HG004', 'SIN HORAS', 0, 0, 0],
        [6, null, null, null],
        [7, null, 'SIN CODIGO', 4, 0, 0],
      ),
    )!;
    expect(m.filas).toEqual([]);
    expect(m.omitidas.map((o) => [o.fila, o.motivo.slice(0, 22)])).toEqual([
      [5, 'La fila no está bajo n'],
      [7, 'Código no reconocido: '],
      [8, 'Falta el nombre de la '],
      [9, 'Las horas (HC, HT, HL)'],
      [10, 'La asignatura no tiene'],
      [12, 'Falta el código'],
    ]);
  });

  it('una asignatura con la palabra "semestre" en el nombre no es un título', () => {
    const m = leerMalla(
      planilla(
        ['TERCERO SEMESTRE'],
        [1, 'HG010', 'PRIMER SEMESTRE DE TALLER', 2, 0, 0],
      ),
    )!;
    expect(m.filas).toHaveLength(1);
    expect(m.filas[0].semestre).toBe(3);
  });

  it('reconoce los títulos de semestre', () => {
    expect(
      [
        'PRIMERO SEMESTRE',
        'Primer semestre',
        'SÉPTIMO SEMESTRE',
        'SEMESTRE 4',
        '2° SEMESTRE',
        'HISTORIA',
      ].map(semestreDeTitulo),
    ).toEqual([1, 1, 7, 4, 2, null]);
  });

  it('sin los encabezados no es una malla', () => {
    expect(leerMalla([['#', 'Cursos', 'Docente', 'Carreras']])).toBeNull();
  });

  it('son propias las HG y los electivos', () => {
    expect(
      ['HG076', 'YY023', 'XX027', 'DU113', 'ED555', 'FP131'].map(esPropia),
    ).toEqual([true, true, true, false, false, false]);
  });
});
