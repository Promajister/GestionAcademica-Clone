import { Component, DestroyRef, Input, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Subject, catchError, map, of, switchMap } from 'rxjs';
import { DiaSemana } from '../../services/horario-api.service';
import { SalaDTO, SalasApiService } from '../../services/salas-api.service';
import { formatoAlcanceTexto } from '../horario-bloques-protegidos/formato-protegido';
import {
  ActividadFechaDTO,
  OcupacionSemanalApiService,
  OcupacionSemanalDTO,
  SemanaDTO,
  UsoClaseDTO,
  UsoSalaDTO,
} from '../../services/ocupacion-semanal-api.service';
import {
  CeldaGrilla,
  HorarioGrillaComponent,
  TipoCeldaGrilla,
} from '../horario-grilla/horario-grilla.component';

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

// "2026-08-10" -> "10 ago". Se lee el texto, sin Date, para que la zona horaria no corra el día
function fechaCorta(fecha: string): string {
  const [, mes, dia] = fecha.split('-').map(Number);
  return `${dia} ${MESES[mes - 1]}`;
}

// HOR-63 · Vista "Por semana" de Grilla semanal: qué ocupa una sala en una semana determinada (clases, reservas
// semanales y ocupaciones puntuales), avanzando o retrocediendo de semana en la misma vista.
// Tiene sus propios filtros (sala, semestre y semana): los de la página no aplican aquí.
@Component({
  standalone: true,
  selector: 'app-horario-ocupacion-semanal',
  templateUrl: './horario-ocupacion-semanal.component.html',
  styleUrls: [
    '../horario-grilla/horario-grilla-page.component.scss',
    './horario-ocupacion-semanal.component.scss',
  ],
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatIconModule,
    MatButtonModule,
    MatFormFieldModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    HorarioGrillaComponent,
  ],
})
export class HorarioOcupacionSemanalComponent implements OnInit {
  private api = inject(OcupacionSemanalApiService);
  private salasApi = inject(SalasApiService);
  private destroyRef = inject(DestroyRef);

  // Lo elegido en Grilla semanal al abrir la vista; una sala 0 o negativa es "sin sala elegida"
  @Input() salaInicial = 0;
  @Input() periodoInicial = 2;

  salas: SalaDTO[] = [];
  idSala: number | null = null;
  // 1 = primer semestre, 2 = segundo semestre (del año en curso)
  periodo: 1 | 2 = 2;
  // Lunes de la semana elegida; null: la actual o la más cercana del semestre
  lunes: string | null = null;

  cargando = false;
  error: string | null = null;
  datos: OcupacionSemanalDTO | null = null;
  celdas: CeldaGrilla[] = [];
  fechasDia: Partial<Record<DiaSemana, string>> = {};

  // switchMap: al cambiar rápido de semana solo cuenta la última consulta
  private consulta = new Subject<void>();

  ngOnInit(): void {
    this.periodo = this.periodoInicial === 1 ? 1 : 2;
    this.consulta
      .pipe(
        switchMap(() =>
          this.api.consultar(this.idSala!, this.periodo, this.lunes).pipe(
            map((datos) => ({ datos, error: null })),
            catchError((e: HttpErrorResponse) =>
              of({ datos: null, error: this.mensajeDe(e, 'No fue posible consultar la ocupación de la sala.') }),
            ),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ datos, error }) => {
        this.cargando = false;
        this.error = error;
        this.datos = datos;
        this.celdas = datos ? this.construirCeldas(datos.usos) : [];
        this.fechasDia = {};
        if (datos) {
          this.lunes = datos.semana.lunes;
          for (const d of datos.dias) this.fechasDia[d.dia] = fechaCorta(d.fecha);
        }
      });

    this.cargando = true;
    this.salasApi.listar(true).subscribe({
      next: (salas) => {
        this.salas = salas;
        const elegida = salas.find((s) => s.id_sala === this.salaInicial) ?? salas[0];
        this.idSala = elegida?.id_sala ?? null;
        this.cargar();
      },
      error: (e: HttpErrorResponse) => {
        this.cargando = false;
        this.error = this.mensajeDe(e, 'No fue posible cargar las salas.');
      },
    });
  }

  cargar(): void {
    this.cargando = this.idSala != null;
    this.error = null;
    if (this.idSala != null) this.consulta.next();
  }

  cambiarPeriodo(p: 1 | 2): void {
    if (p === this.periodo) return;
    this.periodo = p;
    this.lunes = null;
    this.cargar();
  }

  // HOR-108: semana anterior o siguiente, sin salir de la vista
  irA(lunes: string | null): void {
    if (!lunes) return;
    this.lunes = lunes;
    this.cargar();
  }

  etiquetaSemana(s: SemanaDTO): string {
    return `Semana ${s.numero} · ${fechaCorta(s.lunes)} al ${fechaCorta(s.viernes)}`;
  }

  get hayPropuesta(): boolean {
    return !!this.datos?.usos.some((u) => u.tipo === 'CLASE' && u.estado === 'PROPUESTA');
  }

  // Días de la primera o última semana que caen fuera del semestre: no tienen clases
  get diasSinClases(): string {
    return (this.datos?.dias ?? [])
      .filter((d) => !d.en_semestre)
      .map((d) => fechaCorta(d.fecha))
      .join(', ');
  }

  get finDeSemana(): string {
    return (this.datos?.fin_de_semana ?? [])
      .map(
        (o) =>
          `${o.dia === 'SABADO' ? 'sábado' : 'domingo'} ${fechaCorta(o.fecha)}, ${o.hora_inicio} a ${o.hora_fin}`,
      )
      .join('; ');
  }

  // "Lunes 14 dic, 08:00 a 09:30 (B1–B2)"
  cuandoEs(a: ActividadFechaDTO): string {
    const dia = {
      LUNES: 'Lunes',
      MARTES: 'Martes',
      MIERCOLES: 'Miércoles',
      JUEVES: 'Jueves',
      VIERNES: 'Viernes',
    }[a.dia];
    const bloques =
      a.bloque_inicio === a.bloque_fin ? `B${a.bloque_inicio}` : `B${a.bloque_inicio}–B${a.bloque_fin}`;
    return `${dia} ${fechaCorta(a.fecha)}, ${a.hora_inicio} a ${a.hora_fin} (${bloques})`;
  }

  alcanceDe(a: ActividadFechaDTO): string {
    return formatoAlcanceTexto({
      ...a,
      profesor: a.docente ? { usuario: { nombre: a.docente } } : null,
    });
  }

  private mensajeDe(e: HttpErrorResponse, porDefecto: string): string {
    const m = e.error?.message;
    return Array.isArray(m) ? m.join('. ') : m || porDefecto;
  }

  // Los bloques seguidos de un día con los mismos usos forman una celda (sin cruzar la
  // colación). Si dos usos coinciden, la celda muestra ambos
  private construirCeldas(usos: UsoSalaDTO[]): CeldaGrilla[] {
    const celdas: CeldaGrilla[] = [];
    for (const dia of ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'] as DiaSemana[]) {
      let actual: CeldaGrilla | null = null;
      let firmaActual = '';
      for (let b = 1; b <= 12; b++) {
        const delBloque = usos.filter(
          (u) => u.dia === dia && u.bloque_inicio <= b && b <= u.bloque_fin,
        );
        const firma = delBloque.map((u) => usos.indexOf(u)).join(',');
        if (actual && firma === firmaActual && b !== 7) {
          actual.bloque_fin = b;
          continue;
        }
        firmaActual = firma;
        actual = delBloque.length ? this.celdaDe(dia, b, delBloque) : null;
        if (actual) celdas.push(actual);
      }
    }
    return celdas;
  }

  private celdaDe(dia: DiaSemana, bloque: number, usos: UsoSalaDTO[]): CeldaGrilla {
    // HOR-21: la reserva de una sola fecha es un bloqueo con prioridad: ocupa la celda y las
    // clases de ese bloque ceden la sala ese día (no son un cruce)
    const prioridad = usos.find((u) => u.tipo === 'RESERVA' && !u.semanal);
    const [principal, ...resto] = prioridad ? [prioridad, ...usos.filter((u) => u !== prioridad)] : usos;
    const cedidas = prioridad ? resto.filter((u): u is UsoClaseDTO => u.tipo === 'CLASE') : [];
    const otros = resto.filter((u) => !cedidas.includes(u as UsoClaseDTO));
    const celda: CeldaGrilla = {
      dia,
      bloque_inicio: bloque,
      bloque_fin: bloque,
      tipo: this.tipoDe(principal),
      etiqueta: this.nombreDe(principal),
    };
    if (principal.tipo === 'CLASE') {
      celda.codigo = this.codigoDe(principal);
      celda.nivel = `${principal.codigo_carrera ?? ''} · Sem. ${principal.nivel}`;
      celda.docente = principal.docentes.join(', ') || undefined;
      celda.de_propuesta = principal.estado === 'PROPUESTA';
    }
    // HOR-21: la reserva de una sola fecha muestra quién la pidió
    if (principal.tipo === 'RESERVA' && principal.responsable) {
      celda.docente = `Resp.: ${principal.responsable}`;
    }
    if (otros.length) {
      celda.cruce = 'También: ' + otros.map((u) => this.resumenDe(u)).join(' / ');
      celda.cruceDetalle =
        'La sala tiene más de un uso a esta hora:\n' +
        [principal, ...otros]
          .map((u) => `• ${this.resumenDe(u)} (${u.hora_inicio} a ${u.hora_fin})`)
          .join('\n');
    }
    if (cedidas.length) {
      celda.nota = 'Sin clase ese día: ' + cedidas.map((u) => this.codigoDe(u)).join(', ');
      celda.notaDetalle =
        'La reserva tiene prioridad: ese día no se hace\n' +
        cedidas
          .map((u) => `• ${this.resumenDe(u)} (${u.hora_inicio} a ${u.hora_fin})`)
          .join('\n');
    }
    return celda;
  }

  private tipoDe(u: UsoSalaDTO): TipoCeldaGrilla {
    if (u.tipo === 'CLASE') return u.origen === 'EXTERNA' ? 'CLASE_EXTERNA' : 'CLASE_PROPIA';
    // Una reserva de una sola fecha se ve como las demás ocupaciones de ese día
    return u.tipo === 'RESERVA' && !u.semanal ? 'PUNTUAL' : u.tipo;
  }

  private codigoDe(u: UsoClaseDTO): string {
    return `${u.codigo} · Gr. ${u.grupo}`;
  }

  private nombreDe(u: UsoSalaDTO): string {
    // HOR-102: cuando la ocupación traiga motivo y responsable, mostrarlos aquí
    return u.tipo === 'PUNTUAL' ? 'Ocupación puntual' : u.nombre;
  }

  private resumenDe(u: UsoSalaDTO): string {
    if (u.tipo === 'CLASE') return `${this.codigoDe(u)} ${u.nombre}`;
    if (u.tipo === 'PUNTUAL') return this.nombreDe(u);
    const resp = u.responsable ? ` (responsable: ${u.responsable})` : '';
    return `${u.semanal ? 'Reserva semanal' : 'Reserva de ese día'}: ${u.nombre}${resp}`;
  }
}
