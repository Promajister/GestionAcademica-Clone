import { BadRequestException, Injectable } from '@nestjs/common';
import { Workbook, Cell, CellValue } from 'exceljs';
import { PrismaService } from '../../../../prisma/prisma.service';
import {
  CursoPlanilla,
  FilaCruda,
  ProfesorBuscable,
  buscarProfesor,
  leerPlanilla,
} from './importar-carga.parser';

// HU "Importar carga docente" (HOR-111)
//
// Lee la planilla de carga docente y registra cada curso con su profesor en el año y
// período indicados. No crea asignaturas ni profesores: si falta alguno, la fila se
// omite. Cada fila se guarda por separado, así una fila con problemas no detiene al resto.
//
// Por cada fila válida (ver importar-carga.parser.ts para el formato):
//   1. La asignatura debe estar registrada                  → si no, se omite
//   2. La asignatura debe estar en la malla de la carrera   → si no, se omite
//   3. Si trae docente, debe estar registrado (y ser uno)   → si no, se omite
//   4. Curso (asignatura + tipo + grupo + año + período): si ya existe se actualizan
//      sus inscritos y su malla; si no, se crea (CA2: no se duplica)
//   5. Carga docente: si el profesor ya está en el curso se actualizan sus horas;
//      si no, se agrega. Sin docente, el curso queda sin carga.
// Nada se borra.

export interface FilaOmitidaResp {
  fila: number;
  curso: string | null;
  motivo: string;
}

export interface ResultadoImportacion {
  year: number;
  periodo: number;
  filas_leidas: number;
  cursos_creados: number;
  cursos_actualizados: number;
  cargas_creadas: number;
  cargas_actualizadas: number;
  // Revisión previa: nada se guardó
  simulacion: boolean;
  // Cursos de semestres de la malla que no se dictan en el período elegido (ej. nivel 4 en el
  // primer semestre). Si son la mayoría, probablemente se eligió mal el período
  fuera_de_periodo: number;
  // Cursos que ya tenían otro docente: el de la planilla se agrega, el anterior se mantiene
  otro_docente: { fila: number; curso: string; docente: string; anteriores: string[] }[];
  // Asignaturas de la planilla que no están registradas, sin repetir
  asignaturas_faltantes: { codigo: string; nombre: string }[];
  // Cursos importados sin docente
  sin_docente: { fila: number; curso: string }[];
  // CA3: filas que no se importaron, con su número de fila en Excel y el motivo
  omitidas: FilaOmitidaResp[];
}

const ENCABEZADOS = {
  curso: 'cursos',
  docente: 'docente',
  carrera: 'carreras',
  inscritos: 'inscritos',
} as const;

const normalizar = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();

// Valor de una celda como texto o número (texto enriquecido, fórmulas, hipervínculos)
function valorCelda(v: CellValue): string | number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return v;
  if (v instanceof Date) return v.toISOString();
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('result' in v) return valorCelda(v.result as CellValue);
    if ('text' in v) return String(v.text);
  }
  return String(v);
}

const texto = (v: string | number | null) => (v === null ? null : String(v));

// Celda combinada que no es la primera del rango (exceljs repite ahí el valor)
const esContinuacion = (c: Cell) => c.isMerged && c.master.address !== c.address;

@Injectable()
export class ImportarCargaService {
  constructor(private prisma: PrismaService) {}

  async importar(
    archivo: Buffer,
    year: number,
    periodo: number,
    simular = false,
  ): Promise<ResultadoImportacion> {
    const filas = await this.leerExcel(archivo);
    const leidas = leerPlanilla(filas);

    const resultado: ResultadoImportacion = {
      year,
      periodo,
      filas_leidas: leidas.length,
      cursos_creados: 0,
      cursos_actualizados: 0,
      cargas_creadas: 0,
      cargas_actualizadas: 0,
      simulacion: simular,
      fuera_de_periodo: 0,
      otro_docente: [],
      asignaturas_faltantes: [],
      sin_docente: [],
      omitidas: [],
    };

    // Lo que se consulta una sola vez
    const cursosPlanilla = leidas.filter((f): f is CursoPlanilla => f.clase === 'CURSO');
    const codigos = [...new Set(cursosPlanilla.map((c) => c.codigo))];
    const [asignaturas, mallas, profesores] = await Promise.all([
      this.prisma.asignatura.findMany({
        where: { codigo: { in: codigos } },
        select: { codigo: true },
      }),
      this.prisma.malla.findMany({
        where: { codigo_asignatura: { in: codigos } },
        include: { plan: true },
      }),
      this.prisma.profesor.findMany({ include: { usuario: true } }),
    ]);
    const asignaturasRegistradas = new Set(asignaturas.map((a) => a.codigo));
    const buscables: ProfesorBuscable[] = profesores.map((p) => ({
      id_usuario: p.id_usuario,
      nombre: p.usuario.nombre,
    }));

    for (const f of leidas) {
      if (f.clase === 'OMITIDA') {
        resultado.omitidas.push({ fila: f.fila, curso: f.texto_curso, motivo: f.motivo });
        continue;
      }
      const omitir = (motivo: string) =>
        resultado.omitidas.push({ fila: f.fila, curso: f.texto_curso, motivo });

      // 1. Asignatura registrada
      if (!asignaturasRegistradas.has(f.codigo)) {
        omitir(`La asignatura ${f.codigo} no está registrada en el sistema`);
        if (!resultado.asignaturas_faltantes.some((a) => a.codigo === f.codigo)) {
          resultado.asignaturas_faltantes.push({ codigo: f.codigo, nombre: f.nombre });
        }
        continue;
      }

      // 2. Malla de la carrera (si hay varios planes, el más reciente)
      const malla = mallas
        .filter(
          (m) => m.codigo_asignatura === f.codigo && f.carreras.includes(m.plan.codigo_carrera),
        )
        .sort(
          (a, b) =>
            f.carreras.indexOf(a.plan.codigo_carrera) -
              f.carreras.indexOf(b.plan.codigo_carrera) ||
            b.plan.year - a.plan.year ||
            b.id_malla - a.id_malla,
        )[0];
      if (!malla) {
        omitir(
          `La asignatura ${f.codigo} no está en la malla de la carrera ${f.carreras.join(' / ')}`,
        );
        continue;
      }

      // 3. Docente registrado
      let idDocente: number | null = null;
      if (f.docente) {
        const encontrado = buscarProfesor(f.docente.tokens, buscables);
        if (encontrado === 'NO_REGISTRADO') {
          omitir(`El docente ${f.docente.texto} no está registrado en el sistema`);
          continue;
        }
        if (encontrado === 'AMBIGUO') {
          omitir(
            `El nombre ${f.docente.texto} coincide con más de un docente registrado`,
          );
          continue;
        }
        idDocente = encontrado.id_usuario;
      }

      // 4 y 5. Curso y carga, en una transacción por fila
      try {
        const cambios = await this.prisma.$transaction(async (tx) => {
          const existente = await tx.curso.findFirst({
            where: {
              codigo_asignatura: f.codigo,
              tipo: f.tipo,
              grupo: f.grupo,
              year,
              semestre: periodo,
            },
            include: { cargaDocentes: { select: { id_usuario: true } } },
          });
          const previos = (existente?.cargaDocentes ?? []).map((c) => c.id_usuario);
          const anteriores =
            idDocente !== null && !previos.includes(idDocente) ? previos : [];
          if (simular) {
            return {
              creado: !existente,
              carga:
                idDocente === null
                  ? null
                  : previos.includes(idDocente)
                    ? ('ACTUALIZADA' as const)
                    : ('CREADA' as const),
              anteriores,
            };
          }
          const curso = existente
            ? await tx.curso.update({
                where: { id_curso: existente.id_curso },
                data: { inscritos: f.inscritos, id_malla: malla.id_malla },
              })
            : await tx.curso.create({
                data: {
                  codigo_asignatura: f.codigo,
                  tipo: f.tipo,
                  grupo: f.grupo,
                  inscritos: f.inscritos,
                  year,
                  semestre: periodo,
                  id_malla: malla.id_malla,
                },
              });

          let carga: 'CREADA' | 'ACTUALIZADA' | null = null;
          if (idDocente !== null && f.docente) {
            const previa = await tx.cargaDocente.findFirst({
              where: { id_curso: curso.id_curso, id_usuario: idDocente },
            });
            if (previa) {
              await tx.cargaDocente.update({
                where: { id_carga: previa.id_carga },
                data: { cantidad_horas: f.docente.horas },
              });
              carga = 'ACTUALIZADA';
            } else {
              await tx.cargaDocente.create({
                data: {
                  id_curso: curso.id_curso,
                  id_usuario: idDocente,
                  cantidad_horas: f.docente.horas,
                },
              });
              carga = 'CREADA';
            }
          }
          return { creado: !existente, carga, anteriores };
        });

        if (cambios.creado) resultado.cursos_creados++;
        else resultado.cursos_actualizados++;
        if (cambios.carga === 'CREADA') resultado.cargas_creadas++;
        if (cambios.carga === 'ACTUALIZADA') resultado.cargas_actualizadas++;
        if (!f.docente) resultado.sin_docente.push({ fila: f.fila, curso: f.texto_curso });
        if (malla.semestre % 2 !== periodo % 2) resultado.fuera_de_periodo++;
        if (cambios.anteriores.length && f.docente) {
          resultado.otro_docente.push({
            fila: f.fila,
            curso: f.texto_curso,
            docente: f.docente.texto,
            anteriores: cambios.anteriores.map(
              (id) => buscables.find((p) => p.id_usuario === id)?.nombre ?? `#${id}`,
            ),
          });
        }
      } catch (e) {
        omitir(`No se pudo guardar: ${(e as Error).message}`);
      }
    }

    resultado.omitidas.sort((a, b) => a.fila - b.fila);
    return resultado;
  }

  // Primera hoja: busca la fila de encabezados y arma una fila cruda por cada fila de datos
  private async leerExcel(archivo: Buffer): Promise<FilaCruda[]> {
    const libro = new Workbook();
    try {
      await libro.xlsx.load(archivo as any); // cast mínimo por typings de exceljs
    } catch {
      throw new BadRequestException('No se pudo leer el archivo. Verifica que sea un .xlsx válido.');
    }
    const hoja = libro.worksheets[0];
    if (!hoja) throw new BadRequestException('El archivo no tiene hojas');

    // Fila de encabezados: la primera que tenga "Cursos" y "Docente"
    let filaEncabezados = 0;
    const columnas: Partial<Record<keyof typeof ENCABEZADOS, number>> = {};
    hoja.eachRow((row, n) => {
      if (filaEncabezados) return;
      const encontrados: typeof columnas = {};
      row.eachCell((cell, col) => {
        const t = normalizar(String(valorCelda(cell.value) ?? ''));
        for (const [clave, nombre] of Object.entries(ENCABEZADOS)) {
          if (t === nombre) encontrados[clave as keyof typeof ENCABEZADOS] = col;
        }
      });
      if (encontrados.curso && encontrados.docente) {
        filaEncabezados = n;
        Object.assign(columnas, encontrados);
      }
    });
    const faltan = Object.entries(ENCABEZADOS)
      .filter(([clave]) => !columnas[clave as keyof typeof ENCABEZADOS])
      .map(([, nombre]) => nombre);
    if (!filaEncabezados || faltan.length) {
      throw new BadRequestException(
        `La planilla no tiene la fila de encabezados esperada (Cursos, Docente, Carreras, Inscritos)` +
          (faltan.length ? `. Faltan: ${faltan.join(', ')}` : ''),
      );
    }

    const filas: FilaCruda[] = [];
    for (let n = filaEncabezados + 1; n <= hoja.rowCount; n++) {
      const row = hoja.getRow(n);
      const celda = (col: number) => row.getCell(col);
      const cCurso = celda(columnas.curso!);
      filas.push({
        fila: n,
        curso: texto(valorCelda(cCurso.value)),
        docente: texto(valorCelda(celda(columnas.docente!).value)),
        carrera: texto(valorCelda(celda(columnas.carrera!).value)),
        inscritos: valorCelda(celda(columnas.inscritos!).value),
        continuacion: esContinuacion(cCurso),
      });
    }
    return filas;
  }
}
