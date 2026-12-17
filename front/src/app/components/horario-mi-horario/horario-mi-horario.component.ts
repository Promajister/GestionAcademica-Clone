import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import jsPDF from 'jspdf';
import autoTable, { CellInput, RowInput } from 'jspdf-autotable';
import {
  ClaseDocenteDTO,
  MiHorarioDTO,
  PropuestaApiService,
} from '../../services/propuesta-api.service';
import {
  BloqueGrillaDTO,
  DiaSemana,
  HorarioApiService,
} from '../../services/horario-api.service';
import {
  CeldaGrilla,
  HorarioGrillaComponent,
} from '../horario-grilla/horario-grilla.component';

const DIAS: { dia: DiaSemana; label: string }[] = [
  { dia: 'LUNES', label: 'Lunes' },
  { dia: 'MARTES', label: 'Martes' },
  { dia: 'MIERCOLES', label: 'Miércoles' },
  { dia: 'JUEVES', label: 'Jueves' },
  { dia: 'VIERNES', label: 'Viernes' },
];

// Bloques seguidos de un día con las mismas clases: una celda de la grilla y del PDF.
// Con más de una clase es un tope de horario del docente
interface GrupoClases {
  dia: DiaSemana;
  inicio: number;
  fin: number;
  clases: ClaseDocenteDTO[];
}

// HOR-97 · "Mi horario": el docente ve sus clases del semestre y descarga su horario en PDF.
// Solo el horario guardado (vigente o propuesta guardada), nunca el borrador (CA1),
// y solo sus clases, con sala, día y bloque (CA2).
@Component({
  standalone: true,
  selector: 'app-horario-mi-horario',
  templateUrl: './horario-mi-horario.component.html',
  styleUrls: [
    '../horario-grilla/horario-grilla-page.component.scss',
    './horario-mi-horario.component.scss',
  ],
  imports: [
    CommonModule,
    MatCardModule,
    MatIconModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    HorarioGrillaComponent,
  ],
})
export class HorarioMiHorarioComponent implements OnInit {
  private propuestaApi = inject(PropuestaApiService);
  private horarioApi = inject(HorarioApiService);

  // 1 = primer semestre, 2 = segundo semestre (del año en curso)
  periodo: 1 | 2 = new Date().getMonth() >= 6 ? 2 : 1;

  cargando = false;
  error: string | null = null;
  datos: MiHorarioDTO | null = null;
  celdas: CeldaGrilla[] = [];
  grupos: GrupoClases[] = [];
  private bloques: BloqueGrillaDTO[] = [];

  ngOnInit(): void {
    // Horas de cada bloque para el PDF; si no llegan, el PDF muestra solo el número de bloque
    this.horarioApi.getGrilla().subscribe({
      next: (b) => (this.bloques = b),
      error: () => (this.bloques = []),
    });
    this.cargar();
  }

  get clases(): ClaseDocenteDTO[] {
    return this.datos?.clases ?? [];
  }

  get totalBloques(): number {
    return this.clases.reduce(
      (t, c) => t + c.bloque_fin - c.bloque_inicio + 1,
      0,
    );
  }

  get semestreTexto(): string {
    return this.periodo === 1 ? 'Primer semestre' : 'Segundo semestre';
  }

  get origenTexto(): string {
    switch (this.datos?.mostrando) {
      case 'ACTIVO':
        return 'Horario vigente';
      case 'PROPUESTA':
        return 'Propuesta guardada';
      case 'MIXTO':
        return 'Horario vigente y propuesta guardada';
      default:
        return '';
    }
  }

  // Topes de horario (dos clases a la misma hora), p. ej. "Martes B1–B2: HG057 · Gr. A y HG419 · Gr. A"
  get topes(): string[] {
    return this.grupos
      .filter((g) => g.clases.length > 1)
      .map(
        (g) =>
          `${this.diaLabel(g.dia)} B${g.inicio}–B${g.fin}: ` +
          g.clases.map((c) => this.codigoConGrupo(c)).join(' y '),
      );
  }

  get esPropuesta(): boolean {
    return (
      this.datos?.mostrando === 'PROPUESTA' || this.datos?.mostrando === 'MIXTO'
    );
  }

  cambiarPeriodo(p: 1 | 2): void {
    if (p === this.periodo) return;
    this.periodo = p;
    this.cargar();
  }

  cargar(): void {
    this.cargando = true;
    this.error = null;
    this.propuestaApi.miHorario(this.periodo).subscribe({
      next: (d) => {
        this.datos = d;
        this.grupos = this.agrupar(d.clases);
        this.celdas = this.grupos.map((g) => this.celdaDe(g));
        this.cargando = false;
      },
      error: (e: HttpErrorResponse) => {
        this.datos = null;
        this.grupos = [];
        this.celdas = [];
        this.error = e.error?.message ?? 'No fue posible cargar tu horario.';
        this.cargando = false;
      },
    });
  }

  // Como en Grilla semanal: los bloques seguidos de un día con las mismas clases forman una
  // celda (sin cruzar la colación). Si dos clases coinciden, van juntas en la misma celda
  // para que ninguna quede oculta
  private agrupar(clases: ClaseDocenteDTO[]): GrupoClases[] {
    const grupos: GrupoClases[] = [];
    for (const { dia } of DIAS) {
      let actual: GrupoClases | null = null;
      let firmaActual = '';
      for (let b = 1; b <= 12; b++) {
        const delBloque = clases.filter(
          (c) => c.dia === dia && c.bloque_inicio <= b && b <= c.bloque_fin,
        );
        const firma = delBloque.map((c) => clases.indexOf(c)).join(',');
        const sigue =
          actual &&
          firma === firmaActual &&
          actual.fin === b - 1 &&
          actual.inicio <= 6 === b <= 6;
        if (actual && sigue) {
          actual.fin = b;
          continue;
        }
        actual = delBloque.length
          ? { dia, inicio: b, fin: b, clases: delBloque }
          : null;
        firmaActual = firma;
        if (actual) grupos.push(actual);
      }
    }
    return grupos;
  }

  private celdaDe(g: GrupoClases): CeldaGrilla {
    const unir = (f: (c: ClaseDocenteDTO) => string) =>
      g.clases.map(f).join(' / ');
    return {
      dia: g.dia,
      bloque_inicio: g.inicio,
      bloque_fin: g.fin,
      tipo: 'CLASE_PROPIA',
      etiqueta: unir((c) => c.nombre),
      codigo: unir((c) => this.codigoConGrupo(c)),
      sala: unir((c) => c.sala ?? 'Sin sala'),
      nivel: unir((c) => `${c.codigo_carrera ?? ''} · Sem. ${c.nivel}`.trim()),
      de_propuesta: g.clases.some((c) => c.estado === 'PROPUESTA'),
      cruce:
        g.clases.length > 1
          ? `Tope de horario: ${g.clases.map((c) => this.codigoConGrupo(c)).join(' y ')} a la misma hora`
          : undefined,
    };
  }

  private codigoConGrupo(c: ClaseDocenteDTO): string {
    return `${c.codigo} · Gr. ${c.grupo}`;
  }

  // ---------- CA1 y CA2: descarga del horario en PDF ----------

  descargarPdf(): void {
    const d = this.datos;
    if (!d || !d.clases.length) return;

    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'pt',
      format: 'letter',
    });
    const ancho = doc.internal.pageSize.getWidth();
    const alto = doc.internal.pageSize.getHeight();
    const margen = 36;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(16);
    doc.text('Mi horario', margen, 44);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(71, 85, 105);
    doc.text(d.docente.nombre, margen, 62);
    doc.text(
      `${this.semestreTexto} ${d.year} · ${this.origenTexto}`,
      margen,
      76,
    );
    let y = 90;
    doc.setFontSize(8.5);
    if (this.esPropuesta) {
      doc.text(
        'Incluye clases de la propuesta guardada: pueden cambiar hasta que el horario quede vigente.',
        margen,
        y,
      );
      y += 12;
    }
    if (this.topes.length) {
      doc.setTextColor(185, 28, 28);
      const aviso = doc.splitTextToSize(
        `Tope de horario (${this.topes.join('; ')}). Consulta con la secretaría del departamento.`,
        ancho - 2 * margen,
      );
      doc.text(aviso, margen, y);
      y += 12 * aviso.length;
    }
    doc.setTextColor(0, 0, 0);

    // Los cinco días con el mismo ancho, aunque alguno no tenga clases
    const anchoBloque = 64;
    const anchoDia = (ancho - 2 * margen - anchoBloque) / DIAS.length;
    const columnasDias = Object.fromEntries(
      DIAS.map((_, i) => [i + 1, { cellWidth: anchoDia }]),
    );

    autoTable(doc, {
      startY: Math.max(102, y),
      margin: { left: margen, right: margen },
      head: [['Bloque', ...DIAS.map((x) => x.label)]],
      body: this.filasGrilla(),
      theme: 'grid',
      styles: {
        fontSize: 7.5,
        cellPadding: 3,
        valign: 'middle',
        overflow: 'linebreak',
      },
      headStyles: { fillColor: [30, 41, 59], textColor: 255, halign: 'center' },
      columnStyles: {
        0: {
          cellWidth: anchoBloque,
          halign: 'center',
          textColor: [71, 85, 105],
        },
        ...columnasDias,
      },
    });

    const finGrilla = (doc as unknown as { lastAutoTable: { finalY: number } })
      .lastAutoTable.finalY;
    autoTable(doc, {
      startY: finGrilla + 18,
      margin: { left: margen, right: margen },
      head: [['Día', 'Bloques', 'Horario', 'Asignatura', 'Grupo', 'Sala']],
      body: d.clases.map((c) => [
        this.diaLabel(c.dia),
        `B${c.bloque_inicio}–B${c.bloque_fin}`,
        `${c.hora_inicio} – ${c.hora_fin}`,
        `${c.codigo} ${c.nombre}`,
        c.grupo,
        c.sala ?? 'Sin sala',
      ]),
      theme: 'striped',
      styles: { fontSize: 8.5, cellPadding: 4 },
      headStyles: { fillColor: [2, 132, 199], textColor: 255 },
    });

    const paginas = doc.getNumberOfPages();
    const generado = new Date().toLocaleString('es-CL');
    for (let i = 1; i <= paginas; i++) {
      doc.setPage(i);
      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(`Generado el ${generado}`, margen, alto - 18);
      doc.text(`Página ${i} de ${paginas}`, ancho - margen, alto - 18, {
        align: 'right',
      });
    }

    doc.save(`mi-horario-${d.year}-${d.periodo}.pdf`);
  }

  // Grilla semanal: una fila por bloque, colación entre el bloque 6 y el 7.
  // Cada grupo de clases ocupa sus bloques seguidos con rowSpan (nunca cruza la colación);
  // un tope de horario lista ambas clases en rojo
  private filasGrilla(): RowInput[] {
    const bloques = this.bloques.length
      ? this.bloques
      : Array.from(
          { length: 12 },
          (_, i) => ({ numero: i + 1 }) as BloqueGrillaDTO,
        );

    const filas: RowInput[] = [];
    for (const b of bloques) {
      if (b.numero === 7) {
        filas.push([
          {
            content: 'Colación',
            colSpan: DIAS.length + 1,
            styles: {
              halign: 'center',
              fontStyle: 'italic',
              textColor: [100, 116, 139],
              fillColor: [241, 245, 249],
            },
          },
        ]);
      }
      const horas = b.hora_inicio ? `\n${b.hora_inicio}–${b.hora_fin}` : '';
      const fila: CellInput[] = [`B${b.numero}${horas}`];
      for (const { dia } of DIAS) {
        const grupo = this.grupos.find(
          (g) => g.dia === dia && g.inicio <= b.numero && b.numero <= g.fin,
        );
        if (grupo && grupo.inicio !== b.numero) continue; // lo cubre el rowSpan
        if (!grupo) {
          fila.push('');
          continue;
        }
        const tope = grupo.clases.length > 1;
        fila.push({
          content:
            (tope ? 'TOPE DE HORARIO\n' : '') +
            grupo.clases.map((c) => this.textoCelda(c)).join('\n\n'),
          rowSpan: grupo.fin - grupo.inicio + 1,
          styles: tope
            ? { fillColor: [254, 226, 226], textColor: [127, 29, 29] }
            : { fillColor: [224, 242, 254] },
        });
      }
      filas.push(fila);
    }
    return filas;
  }

  private textoCelda(c: ClaseDocenteDTO): string {
    return `${c.codigo} ${c.nombre}\nGr. ${c.grupo} · ${c.sala ?? 'Sin sala'}`;
  }

  diaLabel(dia: string): string {
    return DIAS.find((x) => x.dia === dia)?.label ?? dia;
  }
}
