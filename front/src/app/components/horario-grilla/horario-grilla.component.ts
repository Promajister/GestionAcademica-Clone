import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  inject,
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import {
  HorarioApiService,
  BloqueGrillaDTO,
  DiaSemana,
} from '../../services/horario-api.service';

export type TipoCeldaGrilla =
  | 'CLASE_PROPIA'
  | 'CLASE_EXTERNA'
  | 'PROTEGIDO'
  | 'DISPONIBLE'
  | 'PROPUESTA'
  // Ocupación semanal de una sala: reserva que se repite y ocupación de una fecha
  | 'RESERVA'
  | 'PUNTUAL';

export interface CeldaGrilla {
  dia: DiaSemana;
  bloque_inicio: number;
  bloque_fin: number;
  tipo: TipoCeldaGrilla;
  etiqueta: string;
  codigo?: string;
  sala?: string;
  detalle?: string;
  bloqueado?: boolean;
  advertencia_choque?: boolean;
  bloque_protegido_nombre?: string;
  bloque_protegido_alcance?: string;
  // Arrastre (GEN-F02 y bloques protegidos): la página decide qué celdas se mueven
  arrastrable?: boolean;
  // Dato de la página para reconocer la celda al moverla o seleccionarla
  ref?: unknown;
  seleccionada?: boolean;
  // Texto de un cruce de sala o docente que la página quiere mostrar en la celda
  cruce?: string;
  // Detalle del cruce para el tooltip: cada clase con su semestre, plan y sala
  cruceDetalle?: string;
  // Aviso informativo, sin ser cruce (ej. clases que ceden la sala a una reserva de una fecha)
  nota?: string;
  notaDetalle?: string;
  // Carrera y nivel de la clase, para la vista por sala donde se mezclan niveles
  nivel?: string;
  // Propuesta de horario: docente(s) del curso o aviso de curso sin docente
  docente?: string;
  sin_docente?: boolean;
  // Clase de la propuesta guardada (aún no vigente): se marca con la etiqueta "Propuesta"
  de_propuesta?: boolean;
}

// Celda soltada en otro día y bloque: bloque_inicio es el bloque donde se soltó
export interface MovimientoCelda {
  celda: CeldaGrilla;
  dia: DiaSemana;
  bloque_inicio: number;
  // Bloque que estaba bajo el puntero al soltar (sin el desplazamiento de donde se tomó)
  bloque_soltado: number;
}

// Marca de un bloque como destino mientras se arrastra (la página decide cuáles):
// VALIDO (verde), SALA (azul: válido cambiando de sala), AVISO (ámbar: válido con advertencias)
export interface MarcaDestino {
  estado: 'VALIDO' | 'SALA' | 'AVISO';
  // Texto corto que se muestra en el bloque (ej. "Sala 6", "Cruce docente")
  texto?: string;
}

const PRIORIDAD_MARCA: Record<MarcaDestino['estado'], number> = {
  VALIDO: 0,
  SALA: 1,
  AVISO: 2,
};

interface DestinoCelda {
  dia: DiaSemana;
  bloque: number;
}

@Component({
  standalone: true,
  selector: 'app-horario-grilla',
  templateUrl: './horario-grilla.component.html',
  styleUrls: ['./horario-grilla.component.scss'],
  imports: [CommonModule, MatIconModule, MatTooltipModule, DragDropModule],
})
export class HorarioGrillaComponent implements OnInit {
  private horarioApi = inject(HorarioApiService);
  private host = inject<ElementRef<HTMLElement>>(ElementRef);

  // Bloque de la celda por donde se tomó al arrastrar (0 = su primer bloque)
  private filaTomada = 0;

  @Input() celdas: CeldaGrilla[] = [];
  @Input() titulo = '';
  @Input() subtitulo = '';
  @Input() modo: 'lectura' | 'seleccion' = 'lectura';
  // 'disponibilidad' muestra la leyenda de DIS-F02 (Disponible / Protegido)
  // 'propuesta' muestra Externa / Curso propuesto / Protegido (página de propuesta)
  // 'ocupacion' muestra Clase / Externa / Reserva / Ocupación puntual (ocupación semanal)
  @Input() leyenda: 'horario' | 'disponibilidad' | 'propuesta' | 'ocupacion' = 'horario';

  // Fecha de cada día bajo su nombre, para las vistas de una semana determinada
  @Input() fechasDia: Partial<Record<DiaSemana, string>> = {};

  // Activa el arrastre de las celdas con arrastrable = true
  @Input() arrastrable = false;

  // Destinos marcados mientras se arrastra, por "DIA|bloque" (null = sin marcas).
  // Con marcas, los bloques sin marca se atenúan.
  @Input() marcasDestino: Record<string, MarcaDestino> | null = null;

  @Output() seleccionar = new EventEmitter<{ dia: DiaSemana; bloque: number }>();
  @Output() mover = new EventEmitter<MovimientoCelda>();
  @Output() celdaClick = new EventEmitter<CeldaGrilla>();
  // Empieza y termina el arrastre de una celda (para que la página marque destinos)
  @Output() arrastreInicio = new EventEmitter<CeldaGrilla>();
  @Output() arrastreFin = new EventEmitter<void>();

  grilla: BloqueGrillaDTO[] = [];
  cargandoGrilla = false;

  readonly DIAS: { dia: DiaSemana; label: string }[] = [
    { dia: 'LUNES', label: 'Lunes' },
    { dia: 'MARTES', label: 'Martes' },
    { dia: 'MIERCOLES', label: 'Miércoles' },
    { dia: 'JUEVES', label: 'Jueves' },
    { dia: 'VIERNES', label: 'Viernes' },
  ];

  ngOnInit(): void {
    this.cargandoGrilla = true;
    this.horarioApi.getGrilla().subscribe({
      next: (bloques) => {
        this.grilla = bloques;
        this.cargandoGrilla = false;
      },
      error: () => {
        // Fallback estándar en caso de desconexión
        this.grilla = this.fallbackGrilla();
        this.cargandoGrilla = false;
      },
    });
  }

  get bloquesManana(): BloqueGrillaDTO[] {
    return this.grilla.filter((b) => b.numero <= 6);
  }

  get bloquesTarde(): BloqueGrillaDTO[] {
    return this.grilla.filter((b) => b.numero >= 7);
  }

  // Encuentra la celda que INICIA en este día y bloque
  celdaQueInicia(dia: DiaSemana, bloqueNum: number): CeldaGrilla | undefined {
    return this.celdas.find(
      (c) => c.dia === dia && c.bloque_inicio === bloqueNum,
    );
  }

  // Indica si este día y bloque está cubierto por un bloque que inició antes (para no pintar <td>)
  estaCubierto(dia: DiaSemana, bloqueNum: number): boolean {
    return this.celdas.some(
      (c) =>
        c.dia === dia && bloqueNum > c.bloque_inicio && bloqueNum <= c.bloque_fin,
    );
  }

  calcularRowspan(c: CeldaGrilla): number {
    return Math.max(1, c.bloque_fin - c.bloque_inicio + 1);
  }

  onCeldaClick(dia: DiaSemana, bloqueNum: number, celda?: CeldaGrilla): void {
    if (this.modo === 'seleccion') {
      this.seleccionar.emit({ dia, bloque: bloqueNum });
    }
    if (celda) this.celdaClick.emit(celda);
  }

  get hayCruces(): boolean {
    return this.celdas.some((c) => !!c.cruce);
  }

  tooltipDe(c: CeldaGrilla): string {
    if (c.tipo === 'PROTEGIDO') {
      return 'Bloque protegido: ' + c.etiqueta + (c.detalle ? ' (' + c.detalle + ')' : '');
    }
    const nota = c.nota ? (c.notaDetalle ?? c.nota) : '';
    if (c.cruce) return [c.cruceDetalle ?? c.cruce, nota].filter(Boolean).join('\n\n');
    if (nota) return nota;
    if (c.advertencia_choque) {
      return 'Superposición con bloque protegido: ' + c.bloque_protegido_nombre;
    }
    return '';
  }

  destino(dia: DiaSemana, bloque: number): DestinoCelda {
    return { dia, bloque };
  }

  // Marca de un <td> que ocupa `filas` bloques desde `bloque`: la mejor de sus bloques
  marcaDe(dia: DiaSemana, bloque: number, filas = 1): MarcaDestino | null {
    if (!this.marcasDestino) return null;
    let mejor: MarcaDestino | null = null;
    for (let b = bloque; b < bloque + filas; b++) {
      const m = this.marcasDestino[`${dia}|${b}`];
      if (m && (!mejor || PRIORIDAD_MARCA[m.estado] < PRIORIDAD_MARCA[mejor.estado])) {
        mejor = m;
      }
    }
    return mejor;
  }

  // Fila (bloque) de la grilla que está a la altura del puntero
  private bloqueEn(y: number): number | null {
    const filas = this.host.nativeElement.querySelectorAll<HTMLElement>('tr[data-bloque]');
    for (const tr of Array.from(filas)) {
      const r = tr.getBoundingClientRect();
      if (y >= r.top && y < r.bottom) return Number(tr.dataset['bloque']);
    }
    return null;
  }

  // Se recuerda por qué bloque se tomó la celda, para conservar ese desplazamiento al soltar
  tomar(event: PointerEvent, celda: CeldaGrilla): void {
    const bloque = this.bloqueEn(event.clientY);
    this.filaTomada =
      bloque != null && bloque >= celda.bloque_inicio && bloque <= celda.bloque_fin
        ? bloque - celda.bloque_inicio
        : 0;
  }

  // La celda soltada empieza donde queda su bloque tomado; la página valida y guarda.
  // Una celda de varios bloques es un solo <td>: el bloque se calcula con la altura del puntero,
  // así también se puede soltar sobre la misma celda (correrla un bloque, por ejemplo)
  soltar(event: CdkDragDrop<DestinoCelda, unknown, CeldaGrilla>): void {
    const celda = event.item.data;
    const { dia, bloque } = event.container.data;
    const td = event.container.element.nativeElement as HTMLElement;
    const filas = Number(td.getAttribute('rowspan') ?? 1) || 1;
    const bajo = this.bloqueEn(event.dropPoint.y) ?? bloque;
    const destino = Math.min(Math.max(bajo, bloque), bloque + filas - 1);
    const inicio = destino - this.filaTomada;
    this.filaTomada = 0;
    if (dia === celda.dia && inicio === celda.bloque_inicio) return;
    this.mover.emit({ celda, dia, bloque_inicio: inicio, bloque_soltado: destino });
  }

  private fallbackGrilla(): BloqueGrillaDTO[] {
    return [
      { numero: 1, hora_inicio: '08:00', hora_fin: '08:45', jornada: 'MANANA' },
      { numero: 2, hora_inicio: '08:45', hora_fin: '09:30', jornada: 'MANANA' },
      { numero: 3, hora_inicio: '09:40', hora_fin: '10:25', jornada: 'MANANA' },
      { numero: 4, hora_inicio: '10:25', hora_fin: '11:10', jornada: 'MANANA' },
      { numero: 5, hora_inicio: '11:20', hora_fin: '12:05', jornada: 'MANANA' },
      { numero: 6, hora_inicio: '12:05', hora_fin: '12:50', jornada: 'MANANA' },
      { numero: 7, hora_inicio: '14:45', hora_fin: '15:30', jornada: 'TARDE' },
      { numero: 8, hora_inicio: '15:30', hora_fin: '16:15', jornada: 'TARDE' },
      { numero: 9, hora_inicio: '16:20', hora_fin: '17:05', jornada: 'TARDE' },
      { numero: 10, hora_inicio: '17:05', hora_fin: '17:50', jornada: 'TARDE' },
      { numero: 11, hora_inicio: '17:55', hora_fin: '18:40', jornada: 'TARDE' },
      { numero: 12, hora_inicio: '18:40', hora_fin: '19:25', jornada: 'TARDE' },
    ];
  }
}
