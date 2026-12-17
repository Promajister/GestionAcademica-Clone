import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatInputModule } from '@angular/material/input';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { HttpErrorResponse } from '@angular/common/http';
import { forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import {
  HorarioApiService,
  CarreraDTO,
  PlanDTO,
  AsignaturaDTO,
  DiaSemana,
  BloqueProtegidoDTO,
  BloqueGrillaDTO,
} from '../../services/horario-api.service';
import {
  ActividadCruceDTO,
  ActividadDTO,
  HorarioPeriodoDTO,
  PropuestaApiService,
} from '../../services/propuesta-api.service';
import {
  HorarioGrillaComponent,
  CeldaGrilla,
  MovimientoCelda,
} from './horario-grilla.component';
import {
  EmitirHorarioData,
  HorarioEmitirDialogComponent,
} from '../horario-emitir/horario-emitir-dialog.component';
import { HorarioOcupacionSemanalComponent } from '../horario-ocupacion-semanal/horario-ocupacion-semanal.component';

export function formatoAlcanceLegible(bp: BloqueProtegidoDTO): string {
  switch (bp.alcance) {
    case 'UNIVERSIDAD':
      return 'Universidad';
    case 'FACULTAD':
      return 'Facultad';
    case 'CARRERA':
      return `Carrera ${bp.codigo_carrera ?? ''}`.trim();
    case 'ESTUDIANTES':
      return `Estudiantes ${bp.codigo_carrera ?? ''} (${bp.semestre ?? ''}° sem)`.trim();
    case 'PRACTICA_PREPRACTICA':
      return `Práctica ${bp.semestre ?? ''}° semestre`.trim();
    case 'ACADEMICOS':
      return bp.contrato ? `Académicos (${bp.contrato})` : 'Académicos';
    case 'ACADEMICO_INDIVIDUAL':
      return bp.profesor?.usuario?.nombre
        ? `Docente: ${bp.profesor.usuario.nombre}`
        : 'Académico individual';
    case 'SALA':
      return 'Reserva de sala';
    default:
      return bp.alcance;
  }
}

const DIAS: DiaSemana[] = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];
const idDia = (d: DiaSemana) => DIAS.indexOf(d) + 1;

// Año del horario que se muestra: el año en curso (mismo criterio que la propuesta)
const YEAR_HORARIO = new Date().getFullYear();

// Un nivel, o todos los niveles pares o impares (un semestre del año)
type FiltroSemestre = number | 'PARES' | 'IMPARES' | 'TODOS';

// Cómo se arma una grilla: por nivel (carrera y plan), por sala o por docente
type ModoGrilla = 'nivel' | 'sala' | 'docente';

// Aviso de cruce de una celda: el texto que se ve y el detalle del tooltip
type CruceCelda = { texto: string; detalle?: string };

// CAL-F01: en cada día y bloque, qué salas están libres y cuáles ocupadas (y con qué)
interface CeldaOcupacion {
  id_dia: number;
  // Todas las salas, siempre en el mismo orden, para que cada una quede en el mismo lugar en todas las celdas
  salas: { id_sala: number; nombre: string; libre: boolean; reservada: boolean; detalle: string }[];
  libres: number;
}

// Grilla que se dibuja: una por nivel, o una sola con todas las clases de una sala o de un docente
interface GrillaVista {
  clave: string;
  titulo: string;
  subtitulo: string;
  celdas: CeldaGrilla[];
}

@Component({
  standalone: true,
  selector: 'app-horario-grilla-page',
  templateUrl: './horario-grilla-page.component.html',
  styleUrls: ['./horario-grilla-page.component.scss'],
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatSelectModule,
    MatIconModule,
    MatProgressSpinnerModule,
    MatButtonModule,
    MatTooltipModule,
    MatAutocompleteModule,
    MatInputModule,
    MatButtonToggleModule,
    MatSlideToggleModule,
    MatSnackBarModule,
    MatDialogModule,
    HorarioGrillaComponent,
    HorarioOcupacionSemanalComponent,
  ],
})
export class HorarioGrillaPageComponent implements OnInit {
  private horarioApi = inject(HorarioApiService);
  private router = inject(Router);
  private propuestaApi = inject(PropuestaApiService);
  private snack = inject(MatSnackBar);
  private dialog = inject(MatDialog);

  // GEN-F02: mientras se guarda un arrastre no se puede arrastrar otra clase
  moviendo = false;

  carreras: CarreraDTO[] = [];
  planesDisponibles: PlanDTO[] = [];

  idCarreraSeleccionada: string | number | null = null;
  idPlanSeleccionado: number | null = null;
  semestreSeleccionado: FiltroSemestre = 2; // Default a 2 para la demo
  // Con una sala elegida se ve una sola grilla con todas sus clases del semestre
  // 0: sin filtro; TODAS_LAS_SALAS: una grilla por cada sala
  salaSeleccionada = 0;
  readonly TODAS_LAS_SALAS = -1;
  // CAL-F03: con un docente elegido se ve una sola grilla con todas sus clases del semestre
  docenteSeleccionado = 0; // 0: ninguno
  textoDocente = '';
  // CAL-F01: "horario" (grillas) o "salas" (salas libres por bloque)
  // HOR-63: "semana" (ocupación de una sala en una semana), con sus propios filtros
  vista: 'horario' | 'salas' | 'semana' = 'horario';
  // En la vista de salas libres, ocultar las ocupadas
  soloLibres = false;
  // Con "Todos los semestres": semestre del año que se toma como principal, y las clases del otro
  periodoTodos: 1 | 2 = 2;
  propuestaOtra: HorarioPeriodoDTO | null = null;
  bloquesGrilla: BloqueGrillaDTO[] = [];
  // Reservas semanales de sala (bloques protegidos de alcance SALA)
  reservasSala: BloqueProtegidoDTO[] = [];

  readonly SEMESTRES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  readonly YEAR = YEAR_HORARIO;
  readonly DIAS_OPCIONES = [
    { id: 1, label: 'Lunes' },
    { id: 2, label: 'Martes' },
    { id: 3, label: 'Miércoles' },
    { id: 4, label: 'Jueves' },
    { id: 5, label: 'Viernes' },
  ];

  cargando = false;

  // Asignaturas de todo el plan; la vista toma las de los niveles elegidos
  asignaturasPlan: AsignaturaDTO[] = [];
  protegidosPorNivel: Record<number, BloqueProtegidoDTO[]> = {};
  // Clases del semestre: por plan, el horario vigente (ACTIVO) o, si no hay, la propuesta guardada
  propuesta: HorarioPeriodoDTO | null = null;
  grillas: GrillaVista[] = [];

  ngOnInit(): void {
    this.cargarCarreras();
    this.horarioApi.getGrilla().subscribe({ next: (b) => (this.bloquesGrilla = b) });
    this.cargarReservasSala();
  }

  private cargarReservasSala(): void {
    // Solo las que se repiten: las de una fecha van en la vista "Por semana"
    this.horarioApi.getBloquesProtegidos({ alcance: 'SALA', tipo: 'SEMANAL' }).subscribe({
      next: (r) => {
        this.reservasSala = r;
        this.construirGrillas();
      },
      error: () => {},
    });
  }

  // Reserva de una sala en un día y bloque, si la hay
  private reservaEn(id_sala: number, id_dia: number | undefined, bloque: number) {
    return this.reservasSala.find(
      (r) =>
        r.id_sala === id_sala &&
        r.id_dia === id_dia &&
        bloque >= r.bloque_inicio &&
        bloque <= r.bloque_fin,
    );
  }

  // 1er semestre del año: niveles impares; 2do semestre: niveles pares
  get periodo(): number {
    const s = this.semestreSeleccionado;
    if (s === 'TODOS') return this.periodoTodos;
    if (s === 'PARES') return 2;
    if (s === 'IMPARES') return 1;
    return s % 2 === 0 ? 2 : 1;
  }

  get nombrePeriodo(): string {
    return `${this.periodo === 2 ? '2do' : '1er'} semestre ${this.YEAR}`;
  }

  get etiquetaSemestre(): string {
    const s = this.semestreSeleccionado;
    if (s === 'TODOS') return 'Todos los semestres';
    if (s === 'PARES') return 'Semestres pares';
    if (s === 'IMPARES') return 'Semestres impares';
    return `Semestre ${s}`;
  }

  // Alguna clase que se ve viene de la propuesta guardada (aún no vigente)
  get mostrandoPropuesta(): boolean {
    return [this.propuesta, this.propuestaOtra].some(
      (p) => p?.mostrando === 'PROPUESTA' || p?.mostrando === 'MIXTO',
    );
  }

  get salas() {
    return this.propuesta?.salas ?? [];
  }

  get salaActual() {
    return this.salas.find((s) => s.id_sala === this.salaSeleccionada);
  }

  get todasLasSalas(): boolean {
    return this.salaSeleccionada === this.TODAS_LAS_SALAS;
  }

  // Con "Todas las salas": las que tienen clases o reservas en el semestre elegido
  get salasConUso() {
    return this.salas.filter(
      (s) => this.clasesEnSala(s.id_sala).length || this.reservasSala.some((r) => r.id_sala === s.id_sala),
    );
  }

  // Clases de una sala en el semestre elegido, de cualquier carrera y plan.
  // Con un nivel elegido (ej. Semestre 4) solo las de ese nivel; con pares o impares, todas
  clasesEnSala(id_sala: number): ActividadDTO[] {
    const nivel = this.semestreSeleccionado;
    return (this.propuesta?.actividades ?? []).filter(
      (a) => a.id_sala === id_sala && (typeof nivel !== 'number' || a.nivel === nivel),
    );
  }

  // ---------- CAL-F03: horario por docente ----------

  // Docentes con clases en la propuesta del semestre, para buscarlos por nombre
  get docentes(): { id_usuario: number; nombre: string }[] {
    const vistos = new Map<number, string>();
    for (const a of this.propuesta?.actividades ?? []) {
      for (const d of a.docentes) vistos.set(d.id_usuario, d.nombre);
    }
    return [...vistos]
      .map(([id_usuario, nombre]) => ({ id_usuario, nombre }))
      .sort((x, y) => x.nombre.localeCompare(y.nombre));
  }

  get docentesFiltrados() {
    const q = this.textoDocente.trim().toLowerCase();
    return q ? this.docentes.filter((d) => d.nombre.toLowerCase().includes(q)) : this.docentes;
  }

  get docenteActual() {
    return this.docentes.find((d) => d.id_usuario === this.docenteSeleccionado);
  }

  // Clases de un docente en el semestre elegido, con el mismo criterio que la vista por sala
  clasesDeDocente(id_usuario: number): ActividadDTO[] {
    const nivel = this.semestreSeleccionado;
    return (this.propuesta?.actividades ?? []).filter(
      (a) =>
        a.docentes.some((d) => d.id_usuario === id_usuario) &&
        (typeof nivel !== 'number' || a.nivel === nivel),
    );
  }

  // Docente y sala son excluyentes: elegir uno quita el otro
  seleccionarDocente(d: { id_usuario: number; nombre: string }): void {
    this.docenteSeleccionado = d.id_usuario;
    this.textoDocente = d.nombre;
    this.salaSeleccionada = 0;
    this.vista = 'horario';
    this.construirGrillas();
  }

  alEscribirDocente(texto: string): void {
    this.textoDocente = texto;
    if (this.docenteActual && this.docenteActual.nombre !== texto) {
      this.docenteSeleccionado = 0;
      this.construirGrillas();
    }
  }

  quitarDocente(): void {
    this.docenteSeleccionado = 0;
    this.textoDocente = '';
    this.construirGrillas();
  }

  // Carrera y Plan no aplican en las vistas por sala o por docente
  // La vista por sala, por docente y de salas libres son de un solo semestre del año
  get vistasDeUnSemestreBloqueadas(): boolean {
    return this.todosLosSemestres;
  }

  get filtrosDePlanBloqueados(): boolean {
    return !!this.salaActual || this.todasLasSalas || !!this.docenteActual;
  }

  // ---------- CAL-F01: salas libres por bloque ----------

  // Para cada bloque y día: salas libres y ocupadas. Considera todas las clases del semestre
  // (todas las carreras, planes y niveles), porque una sala la puede ocupar cualquiera
  get ocupacionSalas(): { bloque: BloqueGrillaDTO; dias: CeldaOcupacion[] }[] {
    const acts = this.propuesta?.actividades ?? [];
    return this.bloquesGrilla.map((bloque) => ({
      bloque,
      dias: this.DIAS_OPCIONES.map(({ id }) => {
        const celda: CeldaOcupacion = { id_dia: id, salas: [], libres: 0 };
        for (const s of this.salas) {
          const aqui = acts.filter(
            (a) =>
              a.id_sala === s.id_sala &&
              a.id_dia === id &&
              bloque.numero >= a.bloque_inicio &&
              bloque.numero <= a.bloque_fin,
          );
          const reserva = this.reservaEn(s.id_sala, id, bloque.numero);
          const clases = aqui.map(
            (a) => `${a.codigo} ${a.nombre} (Gr. ${a.grupo} · ${a.codigo_carrera ?? ''} Sem. ${a.nivel})`,
          );
          celda.salas.push({
            id_sala: s.id_sala,
            nombre: s.nombre,
            libre: !aqui.length && !reserva,
            reservada: !!reserva,
            detalle: [...(reserva ? [`reservada: ${reserva.nombre}`] : []), ...clases].join('; '),
          });
          if (!aqui.length && !reserva) celda.libres++;
        }
        return celda;
      }),
    }));
  }

  // Salas libres solo depende del semestre del año. Si cambia, en "Horario" quedan todos los
  // niveles de ese semestre, porque el nivel que estaba elegido es del otro
  cambiarPeriodoSalas(periodo: 1 | 2): void {
    if (periodo === this.periodo) return;
    this.semestreSeleccionado = periodo === 2 ? 'PARES' : 'IMPARES';
    this.onPlanOSemestreChange();
  }

  // Abre el horario de una sala (CAL-F02) desde la vista de salas libres
  abrirSala(id_sala: number): void {
    this.vista = 'horario';
    this.verSala(id_sala);
  }

  cambiarVista(): void {
    this.construirGrillas();
  }

  // Uso de la sala en la propuesta del semestre (ej. "34 bloques" o "sin clases")
  usoSala(id_sala: number): string {
    const bloques = this.clasesEnSala(id_sala)
      .reduce((t, a) => t + a.bloque_fin - a.bloque_inicio + 1, 0);
    if (!bloques) return 'sin clases';
    return `${bloques} bloque${bloques === 1 ? '' : 's'}`;
  }

  get todosLosSemestres(): boolean {
    return this.semestreSeleccionado === 'TODOS';
  }

  // Clases del semestre del año al que pertenece un nivel (impar: 1er semestre, par: 2do)
  private horarioDe(nivel: number): HorarioPeriodoDTO | null {
    const periodo = nivel % 2 === 0 ? 2 : 1;
    if (periodo === this.periodo) return this.propuesta;
    return this.todosLosSemestres ? this.propuestaOtra : null;
  }

  // Clases de la propuesta (propias y externas) del plan elegido; con "Todos", de ambos semestres
  private get actividadesPlan(): ActividadDTO[] {
    const todas = [
      ...(this.propuesta?.actividades ?? []),
      ...(this.todosLosSemestres ? (this.propuestaOtra?.actividades ?? []) : []),
    ];
    return todas.filter((a) => a.id_plan === this.idPlanSeleccionado);
  }

  // Niveles que se muestran: el elegido, o los pares o impares que tiene el plan
  get nivelesVisibles(): number[] {
    const s = this.semestreSeleccionado;
    if (typeof s === 'number') return [s];
    const niveles = new Set<number>([
      ...this.asignaturasPlan.map((a) => a.semestre),
      ...this.actividadesPlan.map((a) => a.nivel),
    ]);
    const resto = s === 'PARES' ? 0 : 1;
    return [...niveles]
      .filter((n) => s === 'TODOS' || n % 2 === resto)
      .sort((a, b) => a - b);
  }

  get asignaturas(): AsignaturaDTO[] {
    const niveles = this.nivelesVisibles;
    return this.asignaturasPlan.filter((a) => niveles.includes(a.semestre));
  }

  get asignaturasPropias(): AsignaturaDTO[] {
    return this.asignaturas.filter(
      (a) => a.origen === 'PROPIA' || a.origen === 'INTERNA',
    );
  }

  // ---------- Carga de datos ----------

  cargarCarreras(): void {
    this.cargando = true;
    this.horarioApi.getCarreras().subscribe({
      next: (carreras) => {
        this.carreras = carreras;
        if (carreras.length > 0) {
          const pref = carreras.find((c) => c.codigo === '311') || carreras[0];
          this.idCarreraSeleccionada = pref.codigo || pref.id_carrera;
          this.onCarreraChange();
        }
        this.cargando = false;
      },
      error: () => {
        this.cargando = false;
      },
    });
  }

  onCarreraChange(): void {
    const carrera = this.carreraSeleccionada;
    this.planesDisponibles = carrera ? carrera.planes : [];

    if (this.planesDisponibles.length > 0) {
      const plan2025 =
        this.planesDisponibles.find(
          (p) =>
            p.year === 2025 || p.anio === 2025 || p.nombre.includes('2025'),
        ) || this.planesDisponibles[0];
      this.idPlanSeleccionado = plan2025.id_plan;
      this.cargarHorarioNivel();
    } else {
      this.idPlanSeleccionado = null;
      this.asignaturasPlan = [];
      this.protegidosPorNivel = {};
      this.grillas = [];
    }
  }

  onPlanOSemestreChange(): void {
    // Con "Todos los semestres" no aplican la vista por sala, por docente ni la de salas libres
    if (this.todosLosSemestres) {
      this.salaSeleccionada = 0;
      this.docenteSeleccionado = 0;
      this.textoDocente = '';
      this.vista = 'horario';
    }
    this.cargarHorarioNivel();
  }

  // La sala no cambia el semestre: solo se vuelven a armar las grillas. Elegir sala quita el docente
  onSalaChange(): void {
    if (this.salaSeleccionada) {
      this.docenteSeleccionado = 0;
      this.textoDocente = '';
    }
    this.construirGrillas();
  }

  // Abre la página de propuesta con la misma carrera y plan. Con un nivel elegido se abre en ese
  // nivel; con pares, impares o todos, en el semestre del año correspondiente
  irAPropuesta(): void {
    const s = this.semestreSeleccionado;
    this.router.navigate(['/horario/propuesta'], {
      queryParams: {
        carrera: this.carreraSeleccionada?.codigo ?? this.idCarreraSeleccionada,
        plan: this.idPlanSeleccionado,
        ...(typeof s === 'number' ? { semestre: s } : { periodo: this.periodo }),
      },
    });
  }

  // OCU-F01: abre "Emitir horario" con lo que se está mirando (sala, docente o plan y semestre)
  emitirHorario(): void {
    const nivel = typeof this.semestreSeleccionado === 'number' ? this.semestreSeleccionado : null;
    const base = { periodo: this.periodo === 1 ? (1 as const) : (2 as const), nivel: null };
    const data: EmitirHorarioData = this.docenteActual
      ? { ...base, tipo: 'PROFESOR', id: this.docenteActual.id_usuario }
      : this.salaActual
        ? { ...base, tipo: 'SALA', id: this.salaActual.id_sala }
        : { ...base, tipo: 'CURSO', id: nivel ? this.idPlanSeleccionado : null, nivel };
    this.dialog.open(HorarioEmitirDialogComponent, { data, width: '600px', maxWidth: '95vw' });
  }

  cargarHorarioNivel(): void {
    if (!this.idPlanSeleccionado) return;

    this.cargando = true;
    const codCarrera = this.carreraSeleccionada?.codigo;

    forkJoin({
      asignaturas: this.horarioApi.getAsignaturas({ id_plan: this.idPlanSeleccionado }),
      propuesta: this.propuestaApi
        .clases(this.periodo)
        .pipe(catchError(() => of(null))),
      // Con "Todos los semestres" también se cargan las clases del otro semestre del año
      otra: this.todosLosSemestres
        ? this.propuestaApi.clases(3 - this.periodo).pipe(catchError(() => of(null)))
        : of(null),
    })
      .pipe(
        switchMap(({ asignaturas, propuesta, otra }) => {
          this.asignaturasPlan = asignaturas;
          this.propuesta = propuesta;
          this.propuestaOtra = otra;
          if (
            this.salaSeleccionada > 0 &&
            !this.salas.some((s) => s.id_sala === this.salaSeleccionada)
          ) {
            this.salaSeleccionada = 0;
          }
          if (this.docenteSeleccionado && !this.docenteActual) {
            this.docenteSeleccionado = 0;
            this.textoDocente = '';
          }
          // Bloques protegidos que aplican a cada nivel visible
          const niveles = this.nivelesVisibles;
          if (!niveles.length) return of([] as [number, BloqueProtegidoDTO[]][]);
          return forkJoin(
            niveles.map((n) =>
              this.horarioApi
                .getBloquesProtegidosAplicables({ codigo_carrera: codCarrera, semestre: n })
                .pipe(
                  catchError(() => of([] as BloqueProtegidoDTO[])),
                  map((bp) => [n, bp] as [number, BloqueProtegidoDTO[]]),
                ),
            ),
          );
        }),
      )
      .subscribe({
        next: (porNivel) => {
          this.protegidosPorNivel = Object.fromEntries(porNivel);
          this.construirGrillas();
          this.cargando = false;
        },
        error: () => {
          this.cargando = false;
        },
      });
  }

  get carreraSeleccionada(): CarreraDTO | undefined {
    return this.carreras.find(
      (c) =>
        c.codigo === this.idCarreraSeleccionada ||
        String(c.id_carrera) === String(this.idCarreraSeleccionada),
    );
  }

  get planSeleccionado(): PlanDTO | undefined {
    return this.planesDisponibles.find(
      (p) => p.id_plan === this.idPlanSeleccionado,
    );
  }

  // Asignatura propia que ya tiene horario en la propuesta
  tieneHorario(a: AsignaturaDTO): boolean {
    return this.actividadesPlan.some(
      (x) => x.origen === 'INTERNA' && x.codigo === a.codigo && x.nivel === a.semestre,
    );
  }

  // ---------- Grillas ----------

  private construirGrillas(): void {
    const sala = this.salaActual;
    const docente = this.docenteActual;
    if (docente) {
      this.grillas = [
        {
          clave: `docente-${docente.id_usuario}`,
          titulo: `${docente.nombre} · ${this.etiquetaSemestre} · ${this.nombrePeriodo}`,
          subtitulo: 'Todas sus clases, con sala y bloque, de todas las carreras y planes',
          celdas: this.celdasDe(this.clasesDeDocente(docente.id_usuario), [], 'docente'),
        },
      ];
    } else if (sala || this.todasLasSalas) {
      // Una sala elegida, o todas: cada sala en su grilla, con todas sus clases del semestre
      this.grillas = (sala ? [sala] : this.salasConUso).map((s) => ({
        clave: `sala-${s.id_sala}`,
        titulo: `${s.nombre} · ${this.etiquetaSemestre} · ${this.nombrePeriodo}`,
        subtitulo: 'Todas las clases de la sala, de todas las carreras y planes',
        celdas: this.celdasDe(
          this.clasesEnSala(s.id_sala),
          this.reservasSala.filter((r) => r.id_sala === s.id_sala),
          'sala',
        ),
      }));
    } else {
      const carrera = this.carreraSeleccionada?.nombre ?? '';
      const plan = this.planSeleccionado?.nombre ?? '';
      this.grillas = this.nivelesVisibles.map((n) => ({
        clave: `nivel-${n}`,
        titulo: `${carrera} · Semestre ${n}`,
        subtitulo: plan,
        celdas: this.celdasDe(
          this.actividadesPlan.filter((a) => a.nivel === n),
          this.protegidosPorNivel[n] ?? [],
          'nivel',
        ),
      }));
    }
  }

  // Cruces de sala o docente en los que participa una actividad, en un bloque. El detalle (tooltip)
  // dice de qué semestre, plan y sala es cada clase, y cuáles no aparecen en la grilla que se mira
  private cruceDe(a: ActividadDTO, bloque: number, visibles: Set<string>): CruceCelda | null {
    const v = this.horarioDe(a.nivel)?.validacion ?? this.propuesta?.validacion;
    if (!v) return null;
    const toca = (c: { id_dia: number; bloque_inicio: number; bloque_fin: number; actividades: { id: string }[] }) =>
      c.id_dia === a.id_dia &&
      bloque >= c.bloque_inicio &&
      bloque <= c.bloque_fin &&
      c.actividades.some((x) => x.id === a.id);
    const sala = v.cruces_sala.find(toca);
    if (sala) {
      return { texto: `Cruce de sala: ${sala.mensaje}`, detalle: this.detalleCruce('Cruce de sala', sala, visibles) };
    }
    const docente = v.cruces_docente.find(toca);
    if (docente) {
      return {
        texto: `Cruce de docente: ${docente.mensaje}`,
        detalle: this.detalleCruce('Cruce de docente', docente, visibles),
      };
    }
    const protegido = (v.cruces_protegido ?? []).find(toca);
    if (protegido) return { texto: `En bloque protegido: «${protegido.protegido}»` };
    return null;
  }

  private detalleCruce(
    titulo: string,
    c: { mensaje: string; actividades: ActividadCruceDTO[] },
    visibles: Set<string>,
  ): string {
    // El mensaje es "<docente o sala>, <día> bloques X-Y: <clases>"; el encabezado es lo anterior a ":"
    const encabezado = `${titulo}: ${c.mensaje.split(':')[0]}`;
    const lineas = c.actividades.map((x) => {
      const a = this.actividadPorId(x.id);
      const plan = a?.id_plan != null ? this.nombrePlan(a.id_plan) : '';
      const donde = a
        ? `${a.codigo_carrera ?? ''} · Sem. ${a.nivel}`.trim() + (plan ? ` (${plan})` : '')
        : '';
      const sala = x.sala ?? a?.sala_externa ?? 'sin sala';
      const oculta = visibles.has(x.id) ? '' : ' — no aparece en esta grilla';
      return `• ${x.codigo} · Gr. ${x.grupo} ${x.nombre}\n   ${[donde, sala].filter(Boolean).join(', ')}${oculta}`;
    });
    return [encabezado, ...lineas].join('\n');
  }

  private actividadPorId(id: string): ActividadDTO | undefined {
    return [...(this.propuesta?.actividades ?? []), ...(this.propuestaOtra?.actividades ?? [])].find(
      (a) => a.id === id,
    );
  }

  private nombrePlan(id_plan: number): string {
    return this.carreras.flatMap((c) => c.planes ?? []).find((p) => p.id_plan === id_plan)?.nombre ?? '';
  }

  // Código con su grupo (ej. 123H · Gr. A): así se distinguen las clases de cada grupo
  codigoConGrupo(a: ActividadDTO): string {
    return `${a.codigo} · Gr. ${a.grupo}`;
  }

  // Grupos distintos de una misma asignatura son estudiantes distintos: no chocan entre sí
  private chocanEnNivel(acts: ActividadDTO[]): boolean {
    if (acts.length < 2) return false;
    const mismaAsignatura = acts.every((a) => a.codigo === acts[0].codigo);
    const gruposDistintos = new Set(acts.map((a) => a.grupo)).size === acts.length;
    return !(mismaAsignatura && gruposDistintos);
  }

  private celdasDe(
    actividades: ActividadDTO[],
    protegidos: BloqueProtegidoDTO[],
    modo: ModoGrilla,
  ): CeldaGrilla[] {
    // Bloques protegidos desglosados bloque a bloque
    type SlotProtegido = { dia: DiaSemana; bloque: number; nombre: string; detalle: string };
    const protegidosSlots: SlotProtegido[] = [];
    for (const bp of protegidos) {
      const bloquesList =
        bp.bloques && bp.bloques.length > 0
          ? bp.bloques
          : Array.from(
              { length: bp.bloque_fin - bp.bloque_inicio + 1 },
              (_, idx) => bp.bloque_inicio + idx,
            );
      for (const bNum of bloquesList) {
        protegidosSlots.push({
          dia: bp.dia,
          bloque: bNum,
          nombre: bp.nombre,
          detalle: formatoAlcanceLegible(bp),
        });
      }
    }

    type Slot = {
      bloque: number;
      acts: ActividadDTO[];
      protegido?: SlotProtegido;
      cruce: CruceCelda | null;
      firma: string;
    };

    const visibles = new Set(actividades.map((a) => a.id));
    const celdas: CeldaGrilla[] = [];
    for (const dia of DIAS) {
      const slots: Slot[] = [];
      for (let b = 1; b <= 12; b++) {
        const acts = actividades.filter(
          (a) => a.id_dia === idDia(dia) && b >= a.bloque_inicio && b <= a.bloque_fin,
        );
        const protegido = protegidosSlots.find((p) => p.dia === dia && p.bloque === b);
        if (!acts.length && !protegido) continue;
        // Dos clases a la vez: en la vista por sala es un cruce de sala; por docente, un cruce
        // de docente; por nivel, un cruce para los estudiantes
        const cruce: CruceCelda | null =
          acts.length > 1 && (modo !== 'nivel' || this.chocanEnNivel(acts))
            ? {
                texto:
                  modo === 'sala'
                    ? `Cruce de sala: ${acts.map((a) => `${this.codigoConGrupo(a)} (sem. ${a.nivel})`).join(' y ')} en la misma sala`
                    : modo === 'docente'
                      ? `Cruce de docente: ${acts.map((a) => this.codigoConGrupo(a)).join(' y ')} a la misma hora`
                      : `Cruce de nivel: ${acts.map((a) => this.codigoConGrupo(a)).join(' y ')} a la misma hora`,
              }
            : acts
                .map((a) => this.cruceDe(a, b, visibles))
                // Si la celda ya muestra el bloque protegido, no se repite el aviso
                .find((x) => !!x && !(protegido && x.texto.startsWith('En bloque protegido'))) ?? null;
        slots.push({
          bloque: b,
          acts,
          protegido,
          cruce,
          firma: [acts.map((a) => a.id).join(','), protegido?.nombre ?? '', cruce?.texto ?? ''].join('|'),
        });
      }

      // Bloques seguidos con el mismo contenido forman una celda (sin cruzar la colación)
      let i = 0;
      while (i < slots.length) {
        const s = slots[i];
        let fin = s.bloque;
        let j = i + 1;
        while (
          j < slots.length &&
          slots[j].bloque === fin + 1 &&
          (s.bloque <= 6) === (slots[j].bloque <= 6) &&
          slots[j].firma === s.firma
        ) {
          fin = slots[j].bloque;
          j++;
        }
        celdas.push(this.celdaDe(dia, s.bloque, fin, s.acts, s.protegido, s.cruce, modo));
        i = j;
      }
    }
    return celdas;
  }

  private celdaDe(
    dia: DiaSemana,
    inicio: number,
    fin: number,
    acts: ActividadDTO[],
    protegido: { nombre: string; detalle: string } | undefined,
    cruce: CruceCelda | null,
    modo: ModoGrilla,
  ): CeldaGrilla {
    const base = { dia, bloque_inicio: inicio, bloque_fin: fin, ref: acts };
    if (!acts.length && protegido) {
      return { ...base, tipo: 'PROTEGIDO', etiqueta: protegido.nombre, detalle: protegido.detalle };
    }
    const externa = acts.every((x) => x.origen === 'EXTERNA');
    return {
      ...base,
      tipo: externa ? 'CLASE_EXTERNA' : 'CLASE_PROPIA',
      etiqueta: acts.map((x) => x.nombre).join(' / '),
      codigo: acts.map((x) => this.codigoConGrupo(x)).join(' / '),
      // En la vista por sala la sala es la misma; por sala y por docente se indica carrera y nivel
      sala:
        modo === 'sala'
          ? undefined
          : acts.map((x) => x.sala ?? x.sala_externa ?? 'Sin sala').join(' / '),
      nivel:
        modo !== 'nivel'
          ? acts.map((x) => `${x.codigo_carrera ?? ''} · Sem. ${x.nivel}`.trim()).join(' / ')
          : undefined,
      bloqueado: externa,
      advertencia_choque: !!protegido,
      bloque_protegido_nombre: protegido?.nombre,
      bloque_protegido_alcance: protegido?.detalle,
      // Clase de la propuesta guardada (aún no vigente): la celda lo indica
      de_propuesta: acts.some((x) => x.estado === 'PROPUESTA'),
      // GEN-F02: se arrastran las clases propias de la propuesta guardada (no las vigentes ni
      // las externas), de a una sesión: el servidor mueve pares de bloques
      arrastrable: acts.length === 1 && this.esSesionMovible(acts[0]),
      cruce: cruce?.texto,
      cruceDetalle: cruce?.detalle,
    };
  }

  // ---------- GEN-F02: arrastrar clases de la propuesta guardada ----------

  private esSesionMovible(a: ActividadDTO): boolean {
    return (
      a.origen === 'INTERNA' &&
      a.estado === 'PROPUESTA' &&
      a.id_plan != null &&
      Math.ceil(a.bloque_inicio / 2) === Math.ceil(a.bloque_fin / 2)
    );
  }

  // Una clase soltada en otro día o bloque: se mueve en la propuesta guardada de su plan.
  // Si la celda muestra solo parte de la clase, se conserva el desplazamiento desde su inicio
  onMover(m: MovimientoCelda): void {
    const a = ((m.celda.ref as ActividadDTO[]) ?? [])[0];
    if (!a || !this.esSesionMovible(a) || this.moviendo) return;
    const bloque = m.bloque_inicio - (m.celda.bloque_inicio - a.bloque_inicio);
    if (m.dia === DIAS[a.id_dia - 1] && bloque === a.bloque_inicio) return;

    this.moviendo = true;
    this.horarioApi
      .moverSesion({
        id_plan: a.id_plan!,
        periodo: a.nivel % 2 === 0 ? 2 : 1,
        id_curso: a.id_curso,
        desde_dia: DIAS[a.id_dia - 1],
        desde_bloque: a.bloque_inicio,
        hacia_dia: m.dia,
        hacia_bloque: bloque,
        estado: 'PROPUESTA',
      })
      .subscribe({
        next: (r) => {
          this.moviendo = false;
          const avisos = r.avisos ?? [];
          this.snack.open([`${a.codigo} movida`, ...avisos].join('. '), 'Cerrar', {
            duration: avisos.length ? 6000 : 2500,
          });
          this.cargarHorarioNivel();
        },
        error: (err: HttpErrorResponse) => {
          this.moviendo = false;
          const msg = err.error?.message;
          this.snack.open(
            Array.isArray(msg) ? msg.join('. ') : msg || 'No se pudo mover la clase',
            'Cerrar',
            { duration: 6000 },
          );
        },
      });
  }

  // Lleva la grilla a una sala (desde la vista de salas libres)
  private verSala(id_sala: number): void {
    this.salaSeleccionada = id_sala;
    this.docenteSeleccionado = 0;
    this.textoDocente = '';
    this.construirGrillas();
    setTimeout(() =>
      document.querySelector('.grilla-main-card')?.scrollIntoView({ behavior: 'smooth' }),
    );
  }
}
