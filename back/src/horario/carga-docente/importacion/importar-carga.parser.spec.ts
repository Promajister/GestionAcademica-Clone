import {
  CursoPlanilla,
  FilaCruda,
  FilaOmitida,
  buscarProfesor,
  leerDocente,
  leerPlanilla,
  tokensNombre,
} from './importar-carga.parser';

// Filas tomadas de las planillas reales de carga docente (1er y 2do semestre)
const fila = (n: number, o: Partial<FilaCruda>): FilaCruda => ({
  fila: n,
  curso: null,
  docente: null,
  carrera: null,
  inscritos: null,
  continuacion: false,
  ...o,
});

describe('importar-carga.parser', () => {
  it('lee un curso normal con su docente', () => {
    const [c] = leerPlanilla([
      fila(4, {
        curso: 'HG068-C-A INTRODUCCION A LA HISTORIA (4 HRS.)',
        docente: 'JAMETT IBARRA, CHRISTIAN RODRIGO 4-CONV ',
        carrera: '311-PEDAGOGÍA EN HISTORIA, GEOGRAFÍA Y CIENCIAS SOCIALES',
        inscritos: 22,
      }),
    ]) as CursoPlanilla[];
    expect(c).toMatchObject({
      clase: 'CURSO',
      fila: 4,
      codigo: 'HG068',
      tipo: 'CATEDRA',
      grupo: 'A',
      nombre: 'INTRODUCCION A LA HISTORIA',
      horas: 4,
      carreras: ['311'],
      inscritos: 22,
    });
    expect(c.docente).toMatchObject({
      texto: 'JAMETT IBARRA, CHRISTIAN RODRIGO',
      horas: 4,
      contrato: 'CONV',
    });
  });

  it('lee talleres y nombres con apellido vacío ("MARGARUCCI , IVANNA")', () => {
    const [c] = leerPlanilla([
      fila(11, {
        curso: 'HG075-T-A LECTURA Y ESCRITURA ACADEMICA (2 HRS.)',
        docente: 'MARGARUCCI , IVANNA 2-JC ',
        carrera: '311-PEDAGOGÍA EN HISTORIA, GEOGRAFÍA Y CIENCIAS SOCIALES',
        inscritos: 22,
      }),
    ]) as CursoPlanilla[];
    expect(c.tipo).toBe('TALLER');
    expect(c.docente?.tokens).toEqual(['ivanna', 'margarucci']);
  });

  it('importa sin docente cuando la celda está vacía', () => {
    const [c] = leerPlanilla([
      fila(4, {
        curso: 'HG054-T-B CARTOGRAFIA Y SISTEMAS DE INFORMACION GEOGRAFICOS (2 HRS.)',
        carrera: '229-INGENIERÍA QUÍMICA AMBIENTAL',
        inscritos: 0,
      }),
    ]) as CursoPlanilla[];
    expect(c.clase).toBe('CURSO');
    expect(c.docente).toBeNull();
  });

  it('omite las equivalencias como formato de docente no reconocido', () => {
    const [o] = leerPlanilla([
      fila(27, {
        curso: 'HG418-C-A ECONOMIA Y POLITICA (4 HRS.)',
        docente: 'MARGARUCCI , IVANNA 4-EQUI [HG079-C-A]',
        carrera: '311-PEDAGOGÍA EN HISTORIA Y GEOGRAFÍA',
        inscritos: 2,
      }),
    ]) as FilaOmitida[];
    expect(o).toMatchObject({ clase: 'OMITIDA', fila: 27 });
    expect(o.motivo).toBe(
      'Formato de docente no reconocido: "MARGARUCCI , IVANNA 4-EQUI [HG079-C-A]"',
    );
  });

  it('suma la carrera de la fila combinada (continuación) al curso de arriba', () => {
    const leidas = leerPlanilla([
      fila(28, {
        curso: 'HG411-C-A MEMORIA DE TITULO (12 HRS.)',
        carrera: '336-HISTORIA Y GEOGRAFÍA, INGRESO COMÚN,',
        inscritos: 0,
      }),
      // exceljs repite el valor de la celda combinada en la segunda fila
      fila(29, {
        curso: 'HG411-C-A MEMORIA DE TITULO (12 HRS.)',
        carrera: '336-LICENCIATURA EN HISTORIA Y GEOGRAFÍA',
        inscritos: 0,
        continuacion: true,
      }),
      fila(30, {
        curso: 'HG411-C-B MEMORIA DE TITULO (12 HRS.)',
        carrera: '336-HISTORIA Y GEOGRAFÍA, INGRESO COMÚN,',
        inscritos: 0,
      }),
    ]) as CursoPlanilla[];
    expect(leidas).toHaveLength(2);
    expect(leidas[0].carreras).toEqual(['336']);
    expect(leidas[1].grupo).toBe('B');
  });

  it('omite formatos no reconocidos e ignora filas vacías', () => {
    const leidas = leerPlanilla([
      fila(5, { curso: 'CURSO SIN CODIGO', carrera: '311-X', inscritos: 1 }),
      fila(6, {
        curso: 'HG068-X-A ALGO (4 HRS.)',
        carrera: '311-X',
        inscritos: 1,
      }),
      fila(7, {
        curso: 'HG068-C-A ALGO (4 HRS.)',
        docente: 'SIN HORAS',
        carrera: '311-X',
        inscritos: 1,
      }),
      fila(8, { curso: 'HG068-C-A ALGO (4 HRS.)', carrera: 'SIN CODIGO' }),
      fila(9, { curso: 'HG068-C-A ALGO (4 HRS.)', carrera: '311-X', inscritos: 'diez' }),
      fila(10, {}),
    ]) as FilaOmitida[];
    expect(leidas.map((o) => o.fila)).toEqual([5, 6, 7, 8, 9]);
    expect(leidas.every((o) => o.clase === 'OMITIDA')).toBe(true);
    expect(leidas[1].motivo).toMatch(/Tipo de curso/);
    expect(leidas[2].motivo).toMatch(/docente/);
    expect(leidas[3].motivo).toMatch(/Carrera/);
    expect(leidas[4].motivo).toMatch(/Inscritos/);
  });

  it('normaliza nombres sin tildes ni orden', () => {
    expect(tokensNombre('SOTO LARA, JOSÉ JULIÁN')).toEqual(
      tokensNombre('José Julián Soto Lara'),
    );
    expect(leerDocente('LEON ANCASI, JUAN PABLO 2-ETR')).toMatchObject({
      horas: 2,
      contrato: 'ETR',
    });
  });

  it('busca al profesor por nombre completo, parcial único o informa ambigüedad', () => {
    const profesores = [
      { id_usuario: 1, nombre: 'Christian Rodrigo Jamett Ibarra' },
      { id_usuario: 2, nombre: 'Ivanna Margarucci' },
      { id_usuario: 3, nombre: 'Carlos David Donoso Rojas' },
      { id_usuario: 4, nombre: 'Carlos Omar Choque Mariño' },
    ];
    expect(buscarProfesor(tokensNombre('JAMETT IBARRA, CHRISTIAN RODRIGO'), profesores)).toEqual({
      id_usuario: 1,
    });
    expect(buscarProfesor(tokensNombre('MARGARUCCI , IVANNA'), profesores)).toEqual({
      id_usuario: 2,
    });
    expect(buscarProfesor(tokensNombre('DONOSO ROJAS, CARLOS'), profesores)).toEqual({
      id_usuario: 3,
    });
    expect(buscarProfesor(tokensNombre('PEREZ, CARLOS'), profesores)).toBe('NO_REGISTRADO');
    expect(
      buscarProfesor(tokensNombre('Carlos Rojas'), [
        ...profesores,
        { id_usuario: 5, nombre: 'Carlos Rojas Pérez' },
      ]),
    ).toBe('AMBIGUO');
  });
});
