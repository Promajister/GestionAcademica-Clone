import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { forkJoin, of, Observable } from 'rxjs';
import { catchError } from 'rxjs/operators';
import {
  HorarioApiService,
  AsignaturaDTO,
  BloqueProtegidoDTO,
  CarreraDTO,
  CursoPropuestaDTO,
  DiaSemana,
  MoverSesionPayload,
  PlanDTO,
  PropuestaHorarioDTO,
  SesionPropuestaDTO,
  DestinoSesionDTO,
  TIPO_CURSO_LABEL,
  MOTIVO_NO_ASIGNADO_LABEL,
  ADVERTENCIA_LABEL,
} from '../../services/horario-api.service';
import { SalaDTO } from '../../services/salas-api.service';
import {
  HorarioGrillaComponent,
  CeldaGrilla,
  MarcaDestino,
  MovimientoCelda,
} from '../horario-grilla/horario-grilla.component';
import { formatoAlcanceLegible } from '../horario-grilla/horario-grilla-page.component';
import {
  ConfirmDialogComponent,
  ConfirmDialogData,
} from '../gestion/confirm-dialog.component';

const DIAS: DiaSemana[] = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES'];

const DIA_CORTO: Record<DiaSemana, string> = {
  LUNES: 'Lun',
  MARTES: 'Mar',
  MIERCOLES: 'Mié',
  JUEVES: 'Jue',
  VIERNES: 'Vie',
};

interface GrupoAsignatura {
  codigo: string;
  nombre: string;
  nivel: number;
  cursos: CursoPropuestaDTO[];
}

// GEN-F02: identifica una sesión del borrador (curso + día + primer bloque + sala)
interface RefSesion {
  id_curso: number;
  dia: DiaSemana;
  bloque_inicio: number;
  id_sala: number;
}

interface Posicion {
  dia: DiaSemana;
  bloque: number;
  id_sala: number;
}

// Un movimiento hecho en la página; deshacerlo es moverlo de vuelta
interface Movimiento {
  id_curso: number;
  desde: Posicion;
  hacia: Posicion;
}

// Cruce de sala o docente de un curso, para marcar sus celdas
interface CruceCurso {
  id_curso: number;
  dia: DiaSemana;
  desde: number;
  hasta: number;
  texto: string;
  detalle: string;
}

// Slot de un bloque individual antes de fusionar consecutivos
type Slot = Omit<CeldaGrilla, 'bloque_inicio' | 'bloque_fin'> & {
  bloque: number;
  grupoKey: string;
};

@Component({
  standalone: true,
  selector: 'app-horario-propuesta',
  templateUrl: './horario-propuesta.component.html',
  styleUrls: [
    '../horario-grilla/horario-grilla-page.component.scss',
    './horario-propuesta.component.scss',
  ],
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatFormFieldModule,
    MatSelectModule,
    MatIconModule,
    MatButtonModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    MatSnackBarModule,
    MatDialogModule,
    HorarioGrillaComponent,
  ],
})
export class HorarioPropuestaComponent implements OnInit {
  private horarioApi = inject(HorarioApiService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private snack = inject(MatSnackBar);
  private dialog = inject(MatDialog);

  readonly PERIODOS = [
    { valor: 1, nombre: 'Primer semestre' },
    { valor: 2, nombre: 'Segundo semestre' },
  ];
  readonly TIPO_CURSO_LABEL = TIPO_CURSO_LABEL;
  readonly MOTIVO_LABEL = MOTIVO_NO_ASIGNADO_LABEL;
  readonly ADVERTENCIA_LABEL = ADVERTENCIA_LABEL;

  // ---------- selección ----------
  carreras: CarreraDTO[] = [];
  planesDisponibles: PlanDTO[] = [];
  idCarreraSeleccionada: string | null = null;
  idPlanSeleccionado: number | null = null;
  periodoSeleccionado: 1 | 2 = 1;

  // Nivel que se ve en la grilla (pestaña) y filtro de las listas
  nivelSeleccionado: number | null = null;
  filtroNivelListas: number | 'TODOS' = 'TODOS';

  // ---------- estado de carga ----------
  cargandoPropuesta = false;
  cargandoNivel = false;
  procesando: 'generar' | 'guardar' | 'descartar' | 'editar' | 'mover' | null = null;

  // ---------- datos ----------
  propuesta: PropuestaHorarioDTO | null = null;
  // Contexto fijo del nivel seleccionado (no lo modifica la generación)
  asignaturasNivel: AsignaturaDTO[] = [];
  protegidosNivel: BloqueProtegidoDTO[] = [];
  celdas: CeldaGrilla[] = [];
  verAsignaturasSinCursos = false;

  // ---------- GEN-F02: edición manual del borrador ----------
  // Pila para deshacer: vive en la página (se pierde al recargar o cambiar de plan)
  historial: Movimiento[] = [];
  // Destinos marcados en la grilla mientras se arrastra una sesión (null = sin arrastre)
  marcasDestino: Record<string, MarcaDestino> | null = null;
  salas: SalaDTO[] = [];
  // Sesión elegida con un clic, para cambiarle la sala
  seleccion: { ref: RefSesion; curso: CursoPropuestaDTO; sesion: SesionPropuestaDTO } | null =
    null;
  salaElegida: number | null = null;

  ngOnInit(): void {
    // Desde la Grilla Semanal llegan carrera, plan y semestre (nivel)
    const qp = this.route.snapshot.queryParamMap;
    const carrera = qp.get('carrera');
    const plan = Number(qp.get('plan'));
    const nivel = Number(qp.get('semestre'));
    const periodo = Number(qp.get('periodo'));
    if (nivel > 0) {
      this.periodoSeleccionado = nivel % 2 === 1 ? 1 : 2;
      this.nivelSeleccionado = nivel;
    } else if (periodo === 1 || periodo === 2) {
      // Desde la grilla con pares, impares o todos los semestres
      this.periodoSeleccionado = periodo;
    }

    // Salas para cambiar la sala de una sesión (solo salas de clases)
    this.horarioApi.getSalas().subscribe({
      next: (salas) =>
        (this.salas = salas
          .filter((s) => s.tipo === 'CLASES')
          .sort((a, b) => a.nombre.localeCompare(b.nombre))),
      error: () => (this.salas = []),
    });

    this.horarioApi.getCarreras().subscribe({
      next: (carreras) => {
        this.carreras = carreras;
        const pref =
          carreras.find((c) => c.codigo === carrera) ??
          carreras.find((c) => c.codigo === '311') ??
          carreras[0];
        if (!pref) return;
        this.idCarreraSeleccionada = pref.codigo;
        this.planesDisponibles = pref.planes ?? [];
        this.idPlanSeleccionado =
          this.planesDisponibles.find((p) => p.id_plan === plan)?.id_plan ??
          this.planesDisponibles[0]?.id_plan ??
          null;
        this.cargarPropuesta();
      },
      error: () =>
        this.snack.open('No se pudieron cargar las carreras', 'Cerrar', { duration: 4000 }),
    });
  }

  // ---------- getters ----------
  get carreraSeleccionada(): CarreraDTO | undefined {
    return this.carreras.find((c) => c.codigo === this.idCarreraSeleccionada);
  }

  get planSeleccionado(): PlanDTO | undefined {
    return this.planesDisponibles.find((p) => p.id_plan === this.idPlanSeleccionado);
  }

  get nombrePeriodo(): string {
    return this.PERIODOS.find((p) => p.valor === this.periodoSeleccionado)?.nombre ?? '';
  }

  get ocupado(): boolean {
    return this.cargandoPropuesta || this.procesando !== null;
  }

  get puedeOperar(): boolean {
    return !!this.idPlanSeleccionado && !this.ocupado;
  }

  get esBorrador(): boolean {
    return this.propuesta?.estado === 'BORRADOR';
  }

  get esPropuestaGuardada(): boolean {
    return this.propuesta?.estado === 'PROPUESTA';
  }

  // Cruces de sala o docente: impiden guardar
  get crucesBloqueantes(): number {
    const v = this.propuesta?.validacion;
    return v ? v.cruces_sala.length + v.cruces_docente.length : 0;
  }

  get crucesProtegido(): number {
    return this.propuesta?.validacion?.cruces_protegido.length ?? 0;
  }

  get mensajesCruces(): { tipo: 'sala' | 'docente' | 'protegido'; mensaje: string }[] {
    const v = this.propuesta?.validacion;
    if (!v) return [];
    return [
      ...v.cruces_sala.map((c) => ({ tipo: 'sala' as const, mensaje: c.mensaje })),
      ...v.cruces_docente.map((c) => ({ tipo: 'docente' as const, mensaje: c.mensaje })),
      ...v.cruces_protegido.map((c) => ({ tipo: 'protegido' as const, mensaje: c.mensaje })),
    ];
  }

  // Salas con su capacidad para la sesión elegida
  get salasParaSeleccion(): SalaDTO[] {
    return this.salas.filter((s) => s.activo || s.id_sala === this.seleccion?.ref.id_sala);
  }

  get niveles(): number[] {
    return this.propuesta?.niveles ?? [];
  }

  private get payload() {
    return { id_plan: this.idPlanSeleccionado as number, periodo: this.periodoSeleccionado };
  }

  // Cursos de las listas, según el filtro de nivel
  get cursosFiltrados(): CursoPropuestaDTO[] {
    const cursos = this.propuesta?.cursos ?? [];
    return this.filtroNivelListas === 'TODOS'
      ? cursos
      : cursos.filter((c) => c.nivel === this.filtroNivelListas);
  }

  get cursosPendientes(): CursoPropuestaDTO[] {
    return this.cursosFiltrados.filter((c) => c.estado !== 'ASIGNADO');
  }

  get gruposAsignados(): GrupoAsignatura[] {
    const grupos = new Map<string, GrupoAsignatura>();
    for (const c of this.cursosFiltrados.filter((x) => x.sesiones.length > 0)) {
      const k = `${c.nivel}-${c.codigo_asignatura}`;
      if (!grupos.has(k)) {
        grupos.set(k, {
          codigo: c.codigo_asignatura,
          nombre: c.nombre_asignatura,
          nivel: c.nivel,
          cursos: [],
        });
      }
      grupos.get(k)!.cursos.push(c);
    }
    return [...grupos.values()];
  }

  cursosDelNivel(nivel: number): number {
    return (this.propuesta?.cursos ?? []).filter((c) => c.nivel === nivel).length;
  }

  // ---------- cambios de selección ----------
  onCarreraChange(): void {
    this.planesDisponibles = this.carreraSeleccionada?.planes ?? [];
    this.idPlanSeleccionado = this.planesDisponibles[0]?.id_plan ?? null;
    this.nivelSeleccionado = null;
    this.cargarPropuesta();
  }

  onPlanOPeriodoChange(): void {
    this.nivelSeleccionado = null;
    this.cargarPropuesta();
  }

  seleccionarNivel(nivel: number): void {
    if (this.nivelSeleccionado === nivel) return;
    this.nivelSeleccionado = nivel;
    this.cargarNivel();
  }

  // ---------- carga ----------
  // Trae el borrador (o la propuesta guardada) del plan y período
  cargarPropuesta(): void {
    if (!this.idPlanSeleccionado) {
      this.aplicarPropuesta(null);
      return;
    }
    this.cargandoPropuesta = true;
    this.historial = [];
    this.horarioApi.getPropuesta(this.payload).subscribe({
      next: (p) => {
        this.cargandoPropuesta = false;
        this.aplicarPropuesta(p);
      },
      error: (err) => {
        this.cargandoPropuesta = false;
        this.aplicarPropuesta(null);
        this.mostrarError(err, 'No se pudo cargar la propuesta');
      },
    });
  }

  // Externas y bloques protegidos del nivel que se ve en la grilla
  private cargarNivel(): void {
    const nivel = this.nivelSeleccionado;
    if (!this.idPlanSeleccionado || !nivel) {
      this.asignaturasNivel = [];
      this.protegidosNivel = [];
      this.construirCeldas();
      return;
    }
    this.cargandoNivel = true;
    forkJoin({
      asignaturas: this.horarioApi
        .getAsignaturas({ id_plan: this.idPlanSeleccionado, semestre: nivel })
        .pipe(catchError(() => of([] as AsignaturaDTO[]))),
      protegidos: this.horarioApi
        .getBloquesProtegidosAplicables({
          codigo_carrera: this.idCarreraSeleccionada ?? undefined,
          semestre: nivel,
        })
        .pipe(catchError(() => of([] as BloqueProtegidoDTO[]))),
    }).subscribe(({ asignaturas, protegidos }) => {
      // Puede haber cambiado de nivel mientras cargaba
      if (nivel !== this.nivelSeleccionado) return;
      this.cargandoNivel = false;
      this.asignaturasNivel = asignaturas;
      this.protegidosNivel = protegidos;
      this.construirCeldas();
    });
  }

  // Tras mover solo se redibuja la grilla (el contexto del nivel no cambia)
  private aplicarPropuesta(p: PropuestaHorarioDTO | null, recargarNivel = true): void {
    this.propuesta = p;
    this.actualizarSeleccion();
    if (!recargarNivel) {
      this.construirCeldas();
      return;
    }
    this.verAsignaturasSinCursos = false;
    const niveles = p?.niveles ?? [];
    if (!this.nivelSeleccionado || !niveles.includes(this.nivelSeleccionado)) {
      this.nivelSeleccionado = niveles[0] ?? null;
    }
    if (this.filtroNivelListas !== 'TODOS' && !niveles.includes(this.filtroNivelListas)) {
      this.filtroNivelListas = 'TODOS';
    }
    this.cargarNivel();
  }

  // ---------- acciones ----------
  confirmarGenerar(): void {
    if (!this.propuesta?.estado) {
      this.generar();
      return;
    }
    this.confirmar(
      {
        title: this.esBorrador ? 'Regenerar propuesta' : 'Generar nueva propuesta',
        message: `Se generará una nueva propuesta para el ${this.nombrePeriodo.toLowerCase()}.`,
        detail: this.esBorrador
          ? 'El borrador actual (sin guardar) se reemplaza. La propuesta guardada no cambia hasta que guardes.'
          : 'Quedará como borrador; la propuesta guardada no cambia hasta que guardes.',
        confirmText: 'Generar',
        cancelText: 'Cancelar',
        tone: 'primary',
      },
      () => this.generar(),
    );
  }

  private generar(): void {
    this.ejecutar('generar', this.horarioApi.generarPropuesta(this.payload), (p) => {
      const r = p.resumen;
      this.snack.open(
        `Propuesta generada: ${r.asignados} de ${r.total_cursos} cursos asignados`,
        'Cerrar',
        { duration: 4000 },
      );
    });
  }

  confirmarGuardar(): void {
    const r = this.propuesta?.resumen;
    if (!r) return;
    const avisos: string[] = [];
    if (r.no_asignados + r.parciales > 0)
      avisos.push(`${r.no_asignados + r.parciales} curso(s) quedan sin horario completo.`);
    if (r.sin_docente > 0) avisos.push(`${r.sin_docente} curso(s) no tienen docente asignado.`);
    this.confirmar(
      {
        title: 'Guardar propuesta',
        message: `Se guardará la propuesta del ${this.nombrePeriodo.toLowerCase()} (${r.asignados + r.parciales} de ${r.total_cursos} cursos con horario).`,
        detail: [...avisos, 'Reemplaza la propuesta guardada anteriormente para este plan y período.'].join(' '),
        confirmText: 'Guardar',
        cancelText: 'Cancelar',
        tone: 'primary',
      },
      () =>
        this.ejecutar('guardar', this.horarioApi.guardarPropuesta(this.payload), () =>
          this.snack.open('Propuesta guardada', 'Cerrar', { duration: 3000 }),
        ),
    );
  }

  confirmarDescartar(): void {
    this.confirmar(
      {
        title: 'Descartar borrador',
        message: '¿Descartar el borrador generado?',
        detail: 'La propuesta guardada, si existe, no se elimina.',
        confirmText: 'Descartar',
        cancelText: 'Cancelar',
        tone: 'danger',
      },
      () =>
        this.ejecutar('descartar', this.horarioApi.descartarBorrador(this.payload), () =>
          this.snack.open('Borrador descartado', 'Cerrar', { duration: 3000 }),
        ),
    );
  }

  // ---------- GEN-F02: editar, mover, cambiar sala y deshacer ----------
  editar(): void {
    this.ejecutar('editar', this.horarioApi.editarPropuesta(this.payload), () =>
      this.snack.open(
        'Editando una copia de la propuesta: arrastra las clases y guarda al terminar',
        'Cerrar',
        { duration: 4000 },
      ),
    );
  }

  // Una celda soltada en otro lugar. Si la sesión quedó partida en la grilla (por un
  // bloque protegido), se conserva el desplazamiento respecto de su primer bloque
  onMover(m: MovimientoCelda): void {
    this.marcasDestino = null;
    const ref = m.celda.ref as RefSesion | undefined;
    if (!ref || !this.esBorrador) return;
    const desde = { dia: ref.dia, bloque: ref.bloque_inicio, id_sala: ref.id_sala };

    // Soltada sobre un destino marcado: la sesión cae en ese par (aunque se haya tomado
    // por su segundo bloque) y, si el destino es azul, en la sala que propone
    const largo = this.largoSesion(ref);
    const marcado = this.destinosDe(ref).find(
      (d) =>
        d.dia === m.dia &&
        m.bloque_soltado >= d.bloque_inicio &&
        m.bloque_soltado <= d.bloque_inicio + largo - 1,
    );
    if (marcado) {
      this.enviarMovimiento({
        id_curso: ref.id_curso,
        desde,
        hacia: { dia: marcado.dia, bloque: marcado.bloque_inicio, id_sala: marcado.id_sala },
      });
      return;
    }

    // Fuera de las marcas: se intenta igual y el backend explica por qué no se puede
    const bloque = m.bloque_inicio - (m.celda.bloque_inicio - ref.bloque_inicio);
    this.enviarMovimiento({
      id_curso: ref.id_curso,
      desde,
      hacia: { dia: m.dia, bloque, id_sala: ref.id_sala },
    });
  }

  // Al tomar una sesión del borrador se marcan sus destinos: verde (válido), azul
  // (válido cambiando de sala) y ámbar (válido con avisos)
  onArrastreInicio(c: CeldaGrilla): void {
    const ref = c.ref as RefSesion | undefined;
    if (!ref || !this.esBorrador) return;
    const largo = this.largoSesion(ref);
    const marcas: Record<string, MarcaDestino> = {};
    for (const d of this.destinosDe(ref)) {
      const marca: MarcaDestino =
        d.avisos.length > 0
          ? { estado: 'AVISO', texto: d.cruce_docente ? 'Cruce docente' : 'Con aviso' }
          : d.estado === 'CAMBIA_SALA'
            ? { estado: 'SALA', texto: d.sala }
            : { estado: 'VALIDO' };
      if (d.estado === 'CAMBIA_SALA' && d.avisos.length > 0) {
        marca.texto = `${d.sala} · ${marca.texto}`;
      }
      for (let b = d.bloque_inicio; b < d.bloque_inicio + largo; b++) {
        marcas[`${d.dia}|${b}`] = marca;
      }
    }
    this.marcasDestino = marcas;
  }

  onArrastreFin(): void {
    // Si se soltó en un destino, onMover ya las quitó; si se canceló, se quitan aquí
    setTimeout(() => (this.marcasDestino = null));
  }

  private destinosDe(ref: RefSesion): DestinoSesionDTO[] {
    return this.propuesta?.destinos?.[`${ref.id_curso}|${ref.dia}|${ref.bloque_inicio}`] ?? [];
  }

  private largoSesion(ref: RefSesion): number {
    const s = this.propuesta?.cursos
      .find((c) => c.id_curso === ref.id_curso)
      ?.sesiones.find((x) => x.dia === ref.dia && x.bloque_inicio === ref.bloque_inicio);
    return s ? s.bloque_fin - s.bloque_inicio + 1 : 2;
  }

  onCeldaClick(c: CeldaGrilla): void {
    const ref = c.ref as RefSesion | undefined;
    if (!ref || !this.esBorrador) return;
    const mismo = this.seleccion && this.mismaSesion(this.seleccion.ref, ref);
    if (mismo) {
      this.cerrarSeleccion();
      return;
    }
    const curso = this.propuesta?.cursos.find((x) => x.id_curso === ref.id_curso);
    const sesion = curso?.sesiones.find(
      (s) => s.dia === ref.dia && s.bloque_inicio === ref.bloque_inicio,
    );
    if (!curso || !sesion) return;
    this.seleccion = { ref, curso, sesion };
    this.salaElegida = ref.id_sala;
    this.construirCeldas();
  }

  cerrarSeleccion(): void {
    this.seleccion = null;
    this.salaElegida = null;
    this.construirCeldas();
  }

  cambiarSala(): void {
    const sel = this.seleccion;
    if (!sel || this.salaElegida == null || this.salaElegida === sel.ref.id_sala) return;
    const desde = { dia: sel.ref.dia, bloque: sel.ref.bloque_inicio, id_sala: sel.ref.id_sala };
    this.enviarMovimiento({
      id_curso: sel.ref.id_curso,
      desde,
      hacia: { ...desde, id_sala: this.salaElegida },
    });
  }

  deshacer(): void {
    const ultimo = this.historial.pop();
    if (!ultimo) return;
    this.enviarMovimiento(
      { id_curso: ultimo.id_curso, desde: ultimo.hacia, hacia: ultimo.desde },
      ultimo,
    );
  }

  // Envía un movimiento. Si `deshaciendo` viene, es el inverso de ese movimiento:
  // no se apila, y si falla vuelve a la pila
  private enviarMovimiento(mov: Movimiento, deshaciendo?: Movimiento): void {
    if (!this.puedeOperar) {
      if (deshaciendo) this.historial.push(deshaciendo);
      return;
    }
    const payload: MoverSesionPayload = {
      ...this.payload,
      id_curso: mov.id_curso,
      desde_dia: mov.desde.dia,
      desde_bloque: mov.desde.bloque,
      hacia_dia: mov.hacia.dia,
      hacia_bloque: mov.hacia.bloque,
      hacia_sala: mov.hacia.id_sala,
    };
    this.procesando = 'mover';
    this.horarioApi.moverSesion(payload).subscribe({
      next: (p) => {
        this.procesando = null;
        if (!deshaciendo) this.historial.push(mov);
        // La sesión elegida sigue elegida en su nuevo lugar
        if (this.seleccion && this.seleccion.ref.id_curso === mov.id_curso) {
          this.seleccion = {
            ...this.seleccion,
            ref: {
              id_curso: mov.id_curso,
              dia: mov.hacia.dia,
              bloque_inicio: mov.hacia.bloque,
              id_sala: mov.hacia.id_sala,
            },
          };
        }
        this.aplicarPropuesta(p, false);
        const avisos = p.avisos ?? [];
        this.snack.open(
          [deshaciendo ? 'Cambio deshecho' : 'Clase movida', ...avisos].join('. '),
          'Cerrar',
          { duration: avisos.length ? 6000 : 2500 },
        );
      },
      error: (err) => {
        this.procesando = null;
        if (deshaciendo) this.historial.push(deshaciendo);
        this.mostrarError(err, 'No se pudo mover la clase');
      },
    });
  }

  private mismaSesion(a: RefSesion, b: RefSesion): boolean {
    return a.id_curso === b.id_curso && a.dia === b.dia && a.bloque_inicio === b.bloque_inicio;
  }

  // Tras recargar la propuesta, la sesión elegida se busca de nuevo (puede haber desaparecido)
  private actualizarSeleccion(): void {
    const sel = this.seleccion;
    if (!sel) return;
    const curso = this.propuesta?.cursos.find((c) => c.id_curso === sel.ref.id_curso);
    const sesion = curso?.sesiones.find(
      (s) => s.dia === sel.ref.dia && s.bloque_inicio === sel.ref.bloque_inicio,
    );
    if (!this.esBorrador || !curso || !sesion) {
      this.seleccion = null;
      this.salaElegida = null;
      return;
    }
    this.seleccion = { ref: { ...sel.ref, id_sala: sesion.id_sala }, curso, sesion };
    this.salaElegida = sesion.id_sala;
  }

  // Cruces de sala y docente de cada curso del plan (el id de la actividad es
  // "INTERNA-<id_curso>-...") para marcarlos en la grilla
  private crucesPorCurso(): CruceCurso[] {
    const v = this.propuesta?.validacion;
    if (!v) return [];
    const resultado: CruceCurso[] = [];
    const agregar = (
      c: { id_dia: number; bloque_inicio: number; bloque_fin: number; mensaje: string; actividades: { id: string; origen: string }[] },
      texto: string,
    ) => {
      const dia = DIAS[c.id_dia - 1];
      if (!dia) return;
      for (const a of c.actividades) {
        if (a.origen !== 'INTERNA') continue;
        resultado.push({
          id_curso: Number(a.id.split('-')[1]),
          dia,
          desde: c.bloque_inicio,
          hasta: c.bloque_fin,
          texto,
          detalle: c.mensaje,
        });
      }
    };
    v.cruces_sala.forEach((c) => agregar(c, 'Cruce de sala'));
    v.cruces_docente.forEach((c) => agregar(c, 'Cruce de docente'));
    return resultado;
  }

  volverAGrilla(): void {
    this.router.navigate(['/horario/grilla']);
  }

  private confirmar(data: ConfirmDialogData, accion: () => void): void {
    this.dialog
      .open(ConfirmDialogComponent, { data, width: '460px' })
      .afterClosed()
      .subscribe((ok) => {
        if (ok) accion();
      });
  }

  // Todas las acciones devuelven la propuesta actualizada
  private ejecutar(
    accion: 'generar' | 'guardar' | 'descartar' | 'editar',
    peticion$: Observable<PropuestaHorarioDTO>,
    alTerminar: (p: PropuestaHorarioDTO) => void,
  ): void {
    if (!this.puedeOperar) return;
    this.procesando = accion;
    peticion$.subscribe({
      next: (p) => {
        this.procesando = null;
        // Un borrador nuevo, guardado o descartado: ya no hay movimientos que deshacer
        this.historial = [];
        this.seleccion = null;
        this.aplicarPropuesta(p);
        alTerminar(p);
      },
      error: (err) => {
        this.procesando = null;
        this.mostrarError(err, 'No se pudo completar la acción');
      },
    });
  }

  private mostrarError(err: any, porDefecto: string): void {
    const msg = err?.error?.message;
    this.snack.open(Array.isArray(msg) ? msg.join('. ') : msg || porDefecto, 'Cerrar', {
      duration: 5000,
    });
  }

  // ---------- presentación ----------
  bloquesAsignados(c: CursoPropuestaDTO): number {
    return c.sesiones.reduce((acc, s) => acc + (s.bloque_fin - s.bloque_inicio + 1), 0);
  }

  formatoSesion(s: SesionPropuestaDTO): string {
    const bloques =
      s.bloque_inicio === s.bloque_fin
        ? `B${s.bloque_inicio}`
        : `B${s.bloque_inicio}–B${s.bloque_fin}`;
    return `${DIA_CORTO[s.dia]} ${bloques}`;
  }

  nombresDocentes(c: CursoPropuestaDTO): string {
    return c.docentes.map((d) => d.nombre).join(', ');
  }

  tooltipAdvertencia(a: string): string {
    return a === 'SIN_DOCENTE'
      ? 'Se programó como si el docente estuviera siempre disponible'
      : 'No se validó la capacidad de la sala';
  }

  // Grilla del nivel seleccionado: protegidos + externas (fijas) + cursos propuestos
  private construirCeldas(): void {
    const slots = new Map<string, Slot>();
    const key = (dia: DiaSemana, b: number) => `${dia}-${b}`;

    // 1. Bloques protegidos
    for (const bp of this.protegidosNivel) {
      const bloques =
        bp.bloques && bp.bloques.length > 0
          ? bp.bloques
          : Array.from(
              { length: bp.bloque_fin - bp.bloque_inicio + 1 },
              (_, i) => bp.bloque_inicio + i,
            );
      for (const b of bloques) {
        slots.set(key(bp.dia, b), {
          dia: bp.dia,
          bloque: b,
          tipo: 'PROTEGIDO',
          etiqueta: bp.nombre,
          detalle: formatoAlcanceLegible(bp),
          grupoKey: `PR-${bp.nombre}-${bp.alcance}`,
        });
      }
    }

    // Una clase sobre un protegido conserva el aviso de choque
    const ponerClase = (slot: Slot) => {
      const k = key(slot.dia, slot.bloque);
      const previo = slots.get(k);
      if (previo?.tipo === 'PROTEGIDO') {
        slot.advertencia_choque = true;
        slot.bloque_protegido_nombre = previo.etiqueta;
      }
      slots.set(k, slot);
    };

    // 2. Asignaturas externas: se muestran tal cual, nunca se modifican
    for (const a of this.asignaturasNivel.filter((x) => x.origen === 'EXTERNA')) {
      for (const c of a.cursos ?? []) {
        for (const bh of c.bloques_horarios ?? []) {
          const sala = bh.sala?.nombre || bh.sala_externa || 'Sin sala';
          ponerClase({
            dia: bh.dia,
            bloque: bh.bloque_numero,
            tipo: 'CLASE_EXTERNA',
            etiqueta: a.nombre,
            codigo: a.codigo,
            sala,
            bloqueado: bh.bloqueado,
            grupoKey: `EX-${a.codigo}-${c.id_curso}-${sala}`,
          });
        }
      }
    }

    // 3. Cursos propuestos del nivel (en un borrador se pueden arrastrar)
    const cruces = this.crucesPorCurso();
    (this.propuesta?.cursos ?? [])
      .filter((c) => c.nivel === this.nivelSeleccionado)
      .forEach((c) => {
        c.sesiones.forEach((s, si) => {
          const ref: RefSesion = {
            id_curso: c.id_curso,
            dia: s.dia,
            bloque_inicio: s.bloque_inicio,
            id_sala: s.id_sala,
          };
          const elegida = !!this.seleccion && this.mismaSesion(this.seleccion.ref, ref);
          for (let b = s.bloque_inicio; b <= s.bloque_fin; b++) {
            const cruce = cruces.find(
              (x) => x.id_curso === c.id_curso && x.dia === s.dia && b >= x.desde && b <= x.hasta,
            );
            ponerClase({
              dia: s.dia,
              bloque: b,
              tipo: 'PROPUESTA',
              etiqueta: `${TIPO_CURSO_LABEL[c.tipo]} · ${c.nombre_asignatura}`,
              codigo: c.grupo ? `${c.codigo_asignatura}-${c.grupo}` : c.codigo_asignatura,
              sala: s.sala_nombre,
              docente: c.docentes.length ? this.nombresDocentes(c) : undefined,
              sin_docente: c.advertencias.includes('SIN_DOCENTE'),
              arrastrable: this.esBorrador,
              ref,
              seleccionada: elegida,
              cruce: cruce?.texto,
              cruceDetalle: cruce?.detalle,
              grupoKey: `PP-${c.id_curso}-${si}`,
            });
          }
        });
      });

    // 4. Fusionar bloques consecutivos del mismo elemento (sin cruzar la colación)
    const mismaJornada = (b1: number, b2: number) => (b1 <= 6) === (b2 <= 6);
    const resultado: CeldaGrilla[] = [];

    for (const dia of DIAS) {
      const delDia = [...slots.values()]
        .filter((s) => s.dia === dia)
        .sort((a, b) => a.bloque - b.bloque);

      let i = 0;
      while (i < delDia.length) {
        const actual = delDia[i];
        let fin = actual.bloque;
        let j = i + 1;
        while (
          j < delDia.length &&
          delDia[j].bloque === fin + 1 &&
          mismaJornada(actual.bloque, delDia[j].bloque) &&
          delDia[j].grupoKey === actual.grupoKey &&
          !!delDia[j].advertencia_choque === !!actual.advertencia_choque &&
          delDia[j].cruce === actual.cruce
        ) {
          fin = delDia[j].bloque;
          j++;
        }
        const { bloque, grupoKey, ...resto } = actual;
        resultado.push({ ...resto, bloque_inicio: bloque, bloque_fin: fin });
        i = j;
      }
    }

    this.celdas = resultado;
  }
}
