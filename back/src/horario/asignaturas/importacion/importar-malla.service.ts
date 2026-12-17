import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { TipoOrigen } from '@prisma/client';
import { CellValue, Workbook } from 'exceljs';
import { PrismaService } from 'prisma/prisma.service';
import {
  CeldaCruda,
  FilaMalla,
  FilaMallaOmitida,
  SEMESTRES_MALLA,
  esPropia,
  leerMalla,
  sinTildes,
} from './malla.parser';

export interface AsignaturaImportada {
  fila: number;
  codigo: string;
  nombre: string;
  semestre: number;
  horas: string; // "4 / 2 / 0"
  propia: boolean;
}

export interface ResultadoImportacionMalla {
  // Revisión previa: nada se guardó
  simulacion: boolean;
  carrera: { codigo: string; nombre: string };
  // Carrera que indica la planilla, y si no parece ser la elegida
  carrera_planilla: string | null;
  carrera_dudosa: boolean;
  plan: { year: number; version: string; nuevo: boolean };
  // Asignaturas que no existían
  nuevas: AsignaturaImportada[];
  // Ya existían (en otro plan o semestre) y se agregan a este plan
  agregadas: AsignaturaImportada[];
  ya_registradas: number;
  // Ya registradas, pero la planilla trae otros datos. No se modifican
  diferentes: { fila: number; codigo: string; detalle: string }[];
  omitidas: FilaMallaOmitida[];
}

const valorCelda = (v: CellValue): CeldaCruda => {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number' || typeof v === 'string') return v;
  if (typeof v === 'object') {
    if ('richText' in v) return v.richText.map((r) => r.text).join('');
    if ('result' in v) return valorCelda(v.result as CellValue);
    if ('text' in v) return String(v.text);
  }
  return String(v);
};

const textoHoras = (c: number, t: number, l: number) => `${c} / ${t} / ${l}`;

// Importa las asignaturas de una malla. No crea cursos ni grupos (eso viene de la carga docente)
// y no modifica ni borra lo que ya está registrado: las diferencias solo se informan.
@Injectable()
export class ImportarMallaService {
  constructor(private readonly prisma: PrismaService) {}

  async importar(
    archivo: Buffer,
    codigo_carrera: string,
    simular: boolean,
  ): Promise<ResultadoImportacionMalla> {
    const carrera = await this.prisma.carrera.findUnique({
      where: { codigo: codigo_carrera },
    });
    if (!carrera) throw new NotFoundException('La carrera no existe');

    const malla = leerMalla(await this.leerExcel(archivo));
    if (!malla) {
      throw new BadRequestException(
        'La planilla no tiene los encabezados esperados (Código, Asignatura, HC, HT, HL). Descarga la plantilla para ver el formato.',
      );
    }
    if (malla.year === null || malla.version === null) {
      throw new BadRequestException(
        'La planilla no indica el plan. Arriba debe decir, por ejemplo: Año | 2025 versión 1',
      );
    }
    const { year, version } = malla;

    const plan = await this.prisma.plan.findFirst({
      where: { codigo_carrera, year, version },
      include: { mallas: true },
    });
    const existentes = new Map(
      (
        await this.prisma.asignatura.findMany({
          where: { codigo: { in: malla.filas.map((f) => f.codigo) } },
        })
      ).map((a) => [a.codigo, a]),
    );

    const r: ResultadoImportacionMalla = {
      simulacion: simular,
      carrera: { codigo: carrera.codigo, nombre: carrera.nombre },
      carrera_planilla: malla.carrera,
      // Basta la primera palabra (Pedagogía, Licenciatura): el nombre completo cambia entre planes
      carrera_dudosa:
        !!malla.carrera &&
        sinTildes(malla.carrera).split(' ')[0] !==
          sinTildes(carrera.nombre).split(' ')[0],
      plan: { year, version, nuevo: !plan },
      nuevas: [],
      agregadas: [],
      ya_registradas: 0,
      diferentes: [],
      omitidas: [...malla.omitidas],
    };

    const semestresEnPlan = (codigo: string) =>
      (plan?.mallas ?? [])
        .filter((m) => m.codigo_asignatura === codigo)
        .map((m) => m.semestre);
    const primera = new Map<string, FilaMalla>(); // por código
    const vistas = new Map<string, number>(); // código y semestre -> fila

    for (const f of malla.filas) {
      const item: AsignaturaImportada = {
        fila: f.fila,
        codigo: f.codigo,
        nombre: f.nombre,
        semestre: f.semestre,
        horas: textoHoras(f.catedra, f.taller, f.lab),
        propia: esPropia(f.codigo),
      };
      const clave = `${f.codigo}-${f.semestre}`;
      const repetida = vistas.get(clave);
      vistas.set(clave, repetida ?? f.fila);
      const enPlan = semestresEnPlan(f.codigo);
      const a = existentes.get(f.codigo);

      if (repetida !== undefined) {
        if (enPlan.includes(f.semestre)) r.ya_registradas++;
        else {
          r.omitidas.push({
            fila: f.fila,
            texto: `${f.codigo} ${f.nombre}`,
            motivo: `Repetida: ya está en la fila ${repetida}`,
          });
        }
        continue;
      }

      // Un mismo código no puede tener otros datos, ni en el sistema ni en la planilla
      const ref = a
        ? {
            nombre: a.nombre,
            c: a.catedraSemanal,
            t: a.tallerSemanal,
            l: a.labSemanal,
          }
        : primera.has(f.codigo)
          ? {
              nombre: primera.get(f.codigo)!.nombre,
              c: primera.get(f.codigo)!.catedra,
              t: primera.get(f.codigo)!.taller,
              l: primera.get(f.codigo)!.lab,
            }
          : null;
      const detalles: string[] = [];
      if (ref && sinTildes(ref.nombre) !== sinTildes(f.nombre)) {
        detalles.push(
          `nombre registrado "${ref.nombre}", en la planilla "${f.nombre}"`,
        );
      }
      if (
        ref &&
        (ref.c !== f.catedra || ref.t !== f.taller || ref.l !== f.lab)
      ) {
        detalles.push(
          `horas registradas ${textoHoras(ref.c, ref.t, ref.l)}, en la planilla ${item.horas}`,
        );
      }
      // Está en el plan en otro semestre que la planilla ya no tiene: cambió de semestre
      const movida = enPlan.filter(
        (s) =>
          !malla.filas.some((x) => x.codigo === f.codigo && x.semestre === s),
      );
      if (!enPlan.includes(f.semestre) && movida.length) {
        detalles.push(
          `registrada en el semestre ${movida.join(', ')}, en la planilla ${f.semestre}`,
        );
      }
      if (detalles.length) {
        r.diferentes.push({
          fila: f.fila,
          codigo: f.codigo,
          detalle: detalles.join('; '),
        });
        continue;
      }

      if (enPlan.includes(f.semestre)) r.ya_registradas++;
      else if (a || primera.has(f.codigo)) r.agregadas.push(item);
      else {
        primera.set(f.codigo, f);
        r.nuevas.push(item);
      }
    }
    r.omitidas.sort((a, b) => a.fila - b.fila);

    const porAgregar = [...r.nuevas, ...r.agregadas];
    if (simular || !porAgregar.length) return r;

    await this.prisma.$transaction(async (tx) => {
      const id_plan =
        plan?.id_plan ??
        (await tx.plan.create({ data: { codigo_carrera, year, version } }))
          .id_plan;
      await tx.asignatura.createMany({
        data: r.nuevas.map((n) => {
          const f = primera.get(n.codigo)!;
          return {
            codigo: f.codigo,
            nombre: f.nombre,
            catedraSemanal: f.catedra,
            tallerSemanal: f.taller,
            labSemanal: f.lab,
            origen: n.propia ? TipoOrigen.INTERNA : TipoOrigen.EXTERNA,
          };
        }),
      });
      await tx.malla.createMany({
        data: porAgregar.map((n) => ({
          id_plan,
          semestre: n.semestre,
          codigo_asignatura: n.codigo,
        })),
      });
    });
    return r;
  }

  // Planilla con el mismo formato: la malla de un plan, para agregarle filas, o vacía
  async plantilla(
    id_plan?: number,
  ): Promise<{ nombre: string; archivo: Buffer }> {
    const plan = id_plan
      ? await this.prisma.plan.findUnique({
          where: { id_plan },
          include: { carrera: true, mallas: { include: { asignatura: true } } },
        })
      : null;
    if (id_plan && !plan)
      throw new NotFoundException('Plan de estudios no encontrado');

    const libro = new Workbook();
    const hoja = libro.addWorksheet('Plan de Estudio');
    hoja.columns = [8, 12, 62, 8, 8, 8].map((width) => ({ width }));
    hoja.addRow([
      'Plan de Estudio',
      plan?.carrera.nombre ?? '(nombre de la carrera)',
    ]);
    hoja.addRow([]);
    hoja.addRow([
      'Año',
      plan ? `${plan.year} versión ${plan.version}` : '2026 versión 1',
    ]);
    hoja.addRow([]);
    hoja.addRow(['PM', 'Código', 'Asignatura', 'HC', 'HT', 'HL']);
    [1, 3, 5].forEach((n) => (hoja.getRow(n).font = { bold: true }));

    let pm = 1;
    SEMESTRES_MALLA.forEach((nombre, i) => {
      const fila = hoja.addRow([`${nombre} SEMESTRE`]);
      fila.font = { bold: true };
      fila.eachCell((c) => {
        c.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFDBEAFE' },
        };
      });
      (plan?.mallas ?? [])
        .filter((m) => m.semestre === i + 1)
        .sort((a, b) => a.id_malla - b.id_malla)
        .forEach(({ asignatura: a }) =>
          hoja.addRow([
            pm++,
            a.codigo,
            a.nombre,
            a.catedraSemanal,
            a.tallerSemanal,
            a.labSemanal,
          ]),
        );
      hoja.addRow([]);
    });
    return {
      nombre: plan
        ? `malla-${plan.codigo_carrera}-${plan.year}-v${plan.version}.xlsx`
        : 'plantilla-malla.xlsx',
      archivo: Buffer.from(await libro.xlsx.writeBuffer()),
    };
  }

  private async leerExcel(archivo: Buffer): Promise<CeldaCruda[][]> {
    const libro = new Workbook();
    try {
      await libro.xlsx.load(archivo as any); // cast mínimo por typings de exceljs
    } catch {
      throw new BadRequestException(
        'No se pudo leer el archivo. Verifica que sea un .xlsx válido.',
      );
    }
    const hoja = libro.worksheets[0];
    if (!hoja) throw new BadRequestException('El archivo no tiene hojas');
    const filas: CeldaCruda[][] = [];
    for (let n = 1; n <= hoja.rowCount; n++) {
      const fila: CeldaCruda[] = [];
      for (let c = 1; c <= Math.min(hoja.columnCount, 20); c++) {
        const celda = hoja.getRow(n).getCell(c);
        // En una celda combinada exceljs repite el valor: solo cuenta la primera
        fila.push(
          celda.isMerged && celda.master.address !== celda.address
            ? null
            : valorCelda(celda.value),
        );
      }
      filas.push(fila);
    }
    return filas;
  }
}
