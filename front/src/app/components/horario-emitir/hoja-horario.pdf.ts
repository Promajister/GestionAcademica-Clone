import jsPDF from 'jspdf';
import { LOGO_UTA_BASE64 } from '../carta/logos.base64';
import { ClaseHojaDTO, HojaHorarioDTO, ProtegidoHojaDTO } from '../../services/emision-horario-api.service';

// HOR-98: hoja de horario en tamaño carta horizontal, con el formato de la hoja Word que usa el
// departamento: "HORAS CLAVES" por pares de bloques, asignatura en negrita, sala subrayada,
// externas en azul, horario protegido en celeste y la franja de colación.

type Color = [number, number, number];
interface Linea {
  texto: string;
  negrita?: boolean;
  subrayada?: boolean;
  color?: Color;
}
interface Celda {
  lineas: Linea[];
  fondo?: Color;
  centrada?: boolean; // centrada también en vertical
}

const NEGRO: Color = [0, 0, 0];
const AZUL: Color = [0, 112, 192];
const CELESTE: Color = [222, 234, 246];
const COLACION: Color = [251, 228, 213];
const GRIS: Color = [90, 90, 90];

const DIAS = [
  { dia: 'LUNES', label: 'LUNES' },
  { dia: 'MARTES', label: 'MARTES' },
  { dia: 'MIERCOLES', label: 'MIÉRCOLES' },
  { dia: 'JUEVES', label: 'JUEVES' },
  { dia: 'VIERNES', label: 'VIERNES' },
];

const ANCHO = 792;
const ALTO = 612;
const MARGEN = 40;
const ANCHO_HORAS = 72;
const ANCHO_DIA = (ANCHO - 2 * MARGEN - ANCHO_HORAS) / DIAS.length;
const INICIO_TABLA = 88;
const FIN_TABLA = ALTO - 58; // debajo van la nota y el pie
const ALTO_COLACION = 12;
const RELLENO = 3;
const INTERLINEA = 1.16;

// Un solo PDF, con una página por hoja (ej. todos los semestres pares de un plan)
export function crearHojasHorario(hojas: HojaHorarioDTO[]): jsPDF {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'letter' });
  hojas.forEach((h, i) => {
    if (i) doc.addPage();
    dibujarHoja(doc, h);
  });
  return doc;
}

function dibujarHoja(doc: jsPDF, h: HojaHorarioDTO): void {
  encabezado(doc, h);

  const filas = h.filas.map((f) => ({
    tarde: f.jornada === 'TARDE',
    celdas: [
      {
        lineas: [
          { texto: f.hora_inicio },
          { texto: f.hora_fin },
          { texto: `(${f.bloque_inicio}-${f.bloque_fin})` },
        ],
      },
      ...DIAS.map((d) => celdaDe(h, d.dia, f.bloque_inicio, f.bloque_fin)),
    ] as Celda[],
  }));
  const titulos: Celda[] = ['HORAS\nCLAVES', ...DIAS.map((d) => d.label)].map((t) => ({
    lineas: t.split('\n').map((texto) => ({ texto, negrita: true })),
  }));

  // La letra más grande con la que toda la tabla cabe en una hoja
  const disponible = FIN_TABLA - INICIO_TABLA - ALTO_COLACION;
  let cuerpo = 9.5;
  let altos: number[] = [];
  let altoTitulos = 0;
  for (; ; cuerpo -= 0.5) {
    altoTitulos = altoFila(doc, titulos, cuerpo);
    altos = filas.map((f) => Math.max(altoFila(doc, f.celdas, cuerpo), 44));
    if (altoTitulos + altos.reduce((a, b) => a + b, 0) <= disponible || cuerpo <= 5.5) break;
  }

  let y = INICIO_TABLA;
  dibujarFila(doc, titulos, y, altoTitulos, cuerpo);
  y += altoTitulos;
  filas.forEach((f, i) => {
    if (f.tarde && !filas[i - 1]?.tarde) {
      doc.setFillColor(...COLACION);
      doc.setDrawColor(...NEGRO);
      doc.rect(MARGEN, y, ANCHO - 2 * MARGEN, ALTO_COLACION, 'FD');
      y += ALTO_COLACION;
    }
    // Solo si ni con la letra mínima cabe (muchísimas clases a la misma hora)
    if (y + altos[i] > ALTO - 30) {
      doc.addPage();
      y = MARGEN;
      dibujarFila(doc, titulos, y, altoTitulos, cuerpo);
      y += altoTitulos;
    }
    dibujarFila(doc, f.celdas, y, altos[i], cuerpo);
    y += altos[i];
  });

  pie(doc, h, y);
}

export function nombreArchivo(hojas: HojaHorarioDTO[]): string {
  const h = hojas[0];
  const niveles = hojas.map((x) => x.nivel).filter((n) => n != null);
  const partes = [
    h.titulo,
    h.plan,
    niveles.length ? `semestre${niveles.length > 1 ? 's' : ''} ${niveles.join(' ')}` : null,
    `${h.year}-${h.periodo}`,
  ];
  const slug = partes
    .filter(Boolean)
    .join(' ')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return `horario-${slug}.pdf`;
}

function encabezado(doc: jsPDF, h: HojaHorarioDTO): void {
  const logo = doc.getImageProperties(LOGO_UTA_BASE64);
  const altoLogo = 50;
  doc.addImage(LOGO_UTA_BASE64, 'PNG', MARGEN, 24, (logo.width / logo.height) * altoLogo, altoLogo);

  const titulo = h.titulo.toUpperCase();
  const subtitulo =
    h.tipo === 'CURSO'
      ? `${h.nivel}° SEMESTRE ${h.year} · ${h.plan?.toUpperCase()}`
      : `${h.periodo === 1 ? 'PRIMER' : 'SEGUNDO'} SEMESTRE ${h.year}`;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...NEGRO);
  // Centrado en la hoja, sin tocar el logo
  let cuerpo = 16;
  doc.setFontSize(cuerpo);
  while (doc.getTextWidth(titulo) > ANCHO - 2 * (MARGEN + 90) && cuerpo > 9) doc.setFontSize((cuerpo -= 0.5));
  doc.text(titulo, ANCHO / 2, 46, { align: 'center' });
  doc.setFontSize(Math.min(cuerpo, 14));
  doc.text(subtitulo, ANCHO / 2, 66, { align: 'center' });
}

function pie(doc: jsPDF, h: HojaHorarioDTO, finTabla: number): void {
  if (h.tipo === 'CURSO' && h.clases.some((c) => c.externa)) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(...NEGRO);
    doc.text(
      'Las asignaturas dictadas por otros departamentos (en azul) deben revisar la asignación de salas en la intranet.',
      ANCHO / 2,
      Math.min(finTabla + 18, ALTO - 36),
      { align: 'center' },
    );
  }
  const estado = {
    ACTIVO: 'Horario vigente',
    PROPUESTA: 'Propuesta guardada: aún no es el horario vigente',
    MIXTO: 'Incluye clases de la propuesta guardada, que aún no son parte del horario vigente',
  };
  const hoy = new Date().toLocaleDateString('es-CL');
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...GRIS);
  if (h.estado) doc.text(estado[h.estado], MARGEN, ALTO - 20);
  doc.text(`Emitido el ${hoy}`, ANCHO - MARGEN, ALTO - 20, { align: 'right' });
}

// ---------- Contenido de una celda: un día y un par de bloques ----------

function celdaDe(h: HojaHorarioDTO, dia: string, inicio: number, fin: number): Celda {
  const aqui = <T extends { dia: string; bloque_inicio: number; bloque_fin: number }>(xs: T[]) =>
    xs.filter((x) => x.dia === dia && x.bloque_inicio <= fin && x.bloque_fin >= inicio);
  // Si no ocupa el par completo, se indica qué bloque
  const parcial = (x: { bloque_inicio: number; bloque_fin: number }): Linea[] =>
    x.bloque_inicio > inicio || x.bloque_fin < fin
      ? [{ texto: `(solo bloque ${Math.max(x.bloque_inicio, inicio)})` }]
      : [];

  const clases = aqui(h.clases);
  const protegidos = aqui(h.protegidos);
  const grupos: Linea[][] = [
    ...clases.map((c) => [...lineasDeClase(h, c), ...parcial(c).map((l) => ({ ...l, color: colorDe(c) }))]),
    ...protegidos.map((p) => [...lineasDeProtegido(p), ...parcial(p)]),
  ];
  return {
    lineas: grupos.flatMap((g, i) => (i ? [{ texto: '' }, ...g] : g)),
    fondo: protegidos.some((p) => !p.practica) ? CELESTE : undefined,
    centrada: !clases.length && protegidos.some((p) => !p.practica),
  };
}

const colorDe = (c: ClaseHojaDTO): Color => (c.externa ? AZUL : NEGRO);

const lineasDeProtegido = (p: ProtegidoHojaDTO): Linea[] => [
  { texto: p.nombre.toUpperCase(), negrita: true },
];

function lineasDeClase(h: HojaHorarioDTO, c: ClaseHojaDTO): Linea[] {
  const color = colorDe(c);
  const docentes = c.docentes.map((d) => ({ texto: `Prof. ${d}`, color }));
  const codigo = { texto: `${c.codigo} · Gr. ${c.grupo}`, color };
  const curso = { texto: `${c.codigo_carrera ?? ''} · Sem. ${c.nivel}`.trim(), color };
  const sala = { texto: c.sala ?? 'Sin sala', negrita: true, subrayada: true, color };
  const nombre = { texto: c.nombre, negrita: true, color };
  if (h.tipo === 'SALA') return [nombre, ...docentes, codigo, curso];
  if (h.tipo === 'PROFESOR') return [nombre, codigo, curso, sala];
  return [nombre, ...docentes, codigo, sala];
}

// ---------- Dibujo ----------

const anchoColumna = (i: number) => (i === 0 ? ANCHO_HORAS : ANCHO_DIA);

function partir(doc: jsPDF, lineas: Linea[], ancho: number, cuerpo: number): Linea[] {
  doc.setFontSize(cuerpo);
  return lineas.flatMap((l) => {
    doc.setFont('helvetica', l.negrita ? 'bold' : 'normal');
    return (doc.splitTextToSize(l.texto, ancho - 2 * RELLENO) as string[]).map((texto) => ({ ...l, texto }));
  });
}

const altoFila = (doc: jsPDF, celdas: Celda[], cuerpo: number): number =>
  Math.max(
    ...celdas.map((c, i) => partir(doc, c.lineas, anchoColumna(i), cuerpo).length * cuerpo * INTERLINEA),
  ) +
  2 * RELLENO;

function dibujarFila(doc: jsPDF, celdas: Celda[], y: number, alto: number, cuerpo: number): void {
  let x = MARGEN;
  celdas.forEach((c, i) => {
    const ancho = anchoColumna(i);
    doc.setDrawColor(...NEGRO);
    doc.setLineWidth(0.6);
    if (c.fondo) {
      doc.setFillColor(...c.fondo);
      doc.rect(x, y, ancho, alto, 'FD');
    } else {
      doc.rect(x, y, ancho, alto, 'S');
    }
    const lineas = partir(doc, c.lineas, ancho, cuerpo);
    const altoTexto = lineas.length * cuerpo * INTERLINEA;
    let base = y + (c.centrada ? (alto - altoTexto) / 2 : RELLENO) + cuerpo * 0.9;
    for (const l of lineas) {
      const color = l.color ?? NEGRO;
      doc.setFont('helvetica', l.negrita ? 'bold' : 'normal');
      doc.setFontSize(cuerpo);
      doc.setTextColor(...color);
      doc.text(l.texto, x + ancho / 2, base, { align: 'center' });
      if (l.subrayada) {
        const w = doc.getTextWidth(l.texto);
        doc.setDrawColor(...color);
        doc.setLineWidth(0.7);
        doc.line(x + (ancho - w) / 2, base + 1.3, x + (ancho + w) / 2, base + 1.3);
      }
      base += cuerpo * INTERLINEA;
    }
    x += ancho;
  });
}
