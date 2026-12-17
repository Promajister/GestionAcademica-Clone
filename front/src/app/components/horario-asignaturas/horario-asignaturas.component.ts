import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import {
  FormsModule,
  ReactiveFormsModule,
  FormBuilder,
  FormGroup,
  FormArray,
  Validators,
  ValidatorFn,
} from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatRadioModule } from '@angular/material/radio';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  HorarioApiService,
  CarreraDTO,
  PlanDTO,
  AsignaturaDTO,
  OrigenAsignatura,
  DiaSemana,
  BloqueGrillaDTO,
  BloqueExternoPayload,
  CreateAsignaturaPayload,
  UpdateAsignaturaPayload,
} from '../../services/horario-api.service';
import { SalasApiService, SalaDTO } from '../../services/salas-api.service';
import { ActividadDTO, PropuestaApiService } from '../../services/propuesta-api.service';
import { forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';

interface BloqueFilaForm {
  dia: DiaSemana;
  bloque_inicio: number;
  bloque_fin: number;
  tipo_ubicacion: 'DEPTO' | 'EXTERNA';
  id_sala: number | null;
  sala_externa: string;
}

// El bloque fin de una clase no puede ser anterior a su bloque inicio
const rangoBloquesValido: ValidatorFn = (fila) => {
  const inicio = fila.get('bloque_inicio')?.value;
  const fin = fila.get('bloque_fin')?.value;
  if (inicio == null || fin == null) return null;
  return Number(fin) < Number(inicio) ? { rangoInvalido: true } : null;
};

@Component({
  standalone: true,
  selector: 'app-horario-asignaturas',
  templateUrl: './horario-asignaturas.component.html',
  styleUrls: ['./horario-asignaturas.component.scss'],
  imports: [
    CommonModule,
    RouterLink,
    FormsModule,
    ReactiveFormsModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatRadioModule,
    MatSnackBarModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
  ],
})
export class HorarioAsignaturasComponent implements OnInit {
  private horarioApi = inject(HorarioApiService);
  private salasApi = inject(SalasApiService);
  private propuestaApi = inject(PropuestaApiService);

  // Clases propias de la propuesta de horario (ambos semestres), para la columna "Horario asignado"
  clasesPropuesta: ActividadDTO[] = [];
  private fb = inject(FormBuilder);
  private snack = inject(MatSnackBar);

  carreras: CarreraDTO[] = [];
  planes: PlanDTO[] = [];
  salasActivas: SalaDTO[] = [];
  grilla: BloqueGrillaDTO[] = [];

  asignaturas: AsignaturaDTO[] = [];
  cargando = false;
  guardando = false;

  // Filtros
  filtroTexto = '';
  filtroCarrera: string | 'all' = 'all';
  filtroPlan: number | 'all' = 'all';
  filtroSemestre: number | 'all' = 2; // Semestre 2 para demo por defecto
  filtroOrigen: string | 'all' = 'all';

  // Modal Crear / Editar
  mostrarModal = false;
  asignaturaEditando: AsignaturaDTO | null = null;
  form: FormGroup;
  errorBackend: string | null = null;

  // Modal Confirmar Eliminar
  asignaturaPorEliminar: AsignaturaDTO | null = null;

  readonly DIAS: { dia: DiaSemana; label: string }[] = [
    { dia: 'LUNES', label: 'Lunes' },
    { dia: 'MARTES', label: 'Martes' },
    { dia: 'MIERCOLES', label: 'Miércoles' },
    { dia: 'JUEVES', label: 'Jueves' },
    { dia: 'VIERNES', label: 'Viernes' },
  ];

  readonly SEMESTRES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  constructor() {
    this.form = this.fb.group({
      id_carrera: [null, [Validators.required]],
      id_plan: [null, [Validators.required]],
      codigo: ['', [Validators.required, Validators.maxLength(30)]],
      nombre: ['', [Validators.required, Validators.maxLength(150)]],
      semestre: [2, [Validators.required, Validators.min(1), Validators.max(12)]],
      catedraSemanal: [4, [Validators.required, Validators.min(0), Validators.max(20)]],
      tallerSemanal: [0, [Validators.required, Validators.min(0), Validators.max(20)]],
      labSemanal: [0, [Validators.required, Validators.min(0), Validators.max(20)]],
      bloques_semanales: [{ value: 4, disabled: true }, [Validators.required, Validators.min(1), Validators.max(20)]],
      cupo: [22, [Validators.required, Validators.min(1), Validators.max(100)]],
      origen: ['INTERNA' as OrigenAsignatura, [Validators.required]],
      bloques_externos: this.fb.array([]),
      // Grupos de una asignatura propia: cada uno es un curso con su cupo y su docente
      grupos: this.fb.array([]),
    });
  }

  ngOnInit(): void {
    this.cargarDatosIniciales();
  }

  get bloquesArray(): FormArray {
    return this.form.get('bloques_externos') as FormArray;
  }

  get gruposArray(): FormArray {
    return this.form.get('grupos') as FormArray;
  }

  // con_carga: el grupo ya tiene docente; para quitarlo hay que liberar su carga primero
  agregarGrupo(init?: { grupo?: string; cupo?: number; con_carga?: boolean }): void {
    this.gruposArray.push(
      this.fb.group({
        grupo: [init?.grupo ?? this.siguienteGrupo()],
        cupo: [init?.cupo ?? 22, [Validators.required, Validators.min(1), Validators.max(100)]],
        con_carga: [!!init?.con_carga],
      }),
    );
  }

  eliminarGrupo(index: number): void {
    if (this.gruposArray.length > 1) this.gruposArray.removeAt(index);
  }

  // Letra siguiente a la última usada (A, B, C...)
  private siguienteGrupo(): string {
    const letras = (this.gruposArray.value as { grupo: string }[]).map((g) => g.grupo);
    const ultima = letras.filter((g) => /^[A-Z]$/.test(g)).sort().pop();
    return ultima ? String.fromCharCode(Math.min(ultima.charCodeAt(0) + 1, 90)) : 'A';
  }

  detalleGrupos(a: AsignaturaDTO): string {
    return (a.grupos ?? []).map((g) => `Grupo ${g.grupo}: ${g.cupo}`).join(' · ');
  }

  // Clases de la asignatura (horario vigente o propuesta guardada), en orden de día y bloque
  clasesDe(a: AsignaturaDTO): ActividadDTO[] {
    return this.clasesPropuesta
      .filter((x) => x.codigo === a.codigo && x.id_plan === a.id_plan)
      .sort((x, y) => x.id_dia - y.id_dia || x.bloque_inicio - y.bloque_inicio);
  }

  // Resumen para la tabla: "2 grupos · 55 est."
  totalGrupos(a: AsignaturaDTO): number {
    return (a.grupos ?? []).reduce((t, g) => t + g.cupo, 0);
  }

  esPropia(origen: string): boolean {
    return origen === 'PROPIA' || origen === 'INTERNA';
  }

  // Bloques semanales de la asignatura (cátedra + taller + laboratorio)
  get bloquesSemanalesForm(): number {
    const c = Number(this.form.get('catedraSemanal')?.value) || 0;
    const t = Number(this.form.get('tallerSemanal')?.value) || 0;
    const l = Number(this.form.get('labSemanal')?.value) || 0;
    return c + t + l;
  }

  // Bloques que suman las clases fijas: cada fila cuenta bloque_fin - bloque_inicio + 1
  get bloquesFijosContados(): number {
    const filas = this.bloquesArray.getRawValue() as Partial<BloqueFilaForm>[];
    return filas.reduce((total, f) => {
      const inicio = Number(f.bloque_inicio);
      const fin = Number(f.bloque_fin);
      if (!inicio || !fin || fin < inicio) return total;
      return total + (fin - inicio + 1);
    }, 0);
  }

  recalcularBloques(): void {
    const c = Number(this.form.get('catedraSemanal')?.value) || 0;
    const t = Number(this.form.get('tallerSemanal')?.value) || 0;
    const l = Number(this.form.get('labSemanal')?.value) || 0;
    this.form.patchValue({ bloques_semanales: c + t + l }, { emitEvent: false });
  }

  cargarDatosIniciales(): void {
    this.cargando = true;
    forkJoin(
      [1, 2].map((periodo) =>
        // Por plan: el horario vigente si existe; si no, la propuesta guardada
        this.propuestaApi.clases(periodo).pipe(catchError(() => of(null))),
      ),
    ).subscribe((propuestas) => {
      this.clasesPropuesta = propuestas
        .flatMap((p) => p?.actividades ?? [])
        .filter((x) => x.origen === 'INTERNA');
    });
    this.horarioApi.getCarreras().subscribe({
      next: (carreras) => {
        this.carreras = carreras;
        this.actualizarPlanesDisponibles();

        // Si existe carrera 311, seleccionarla en los filtros por defecto
        const c311 = carreras.find((c) => c.codigo === '311');
        if (c311) {
          this.filtroCarrera = c311.codigo;
          const p2025 = c311.planes.find(
            (p) => p.year === 2025 || p.anio === 2025 || p.nombre.includes('2025'),
          );
          if (p2025) {
            this.filtroPlan = p2025.id_plan;
          }
        }

        this.cargarAsignaturas();
      },
      error: () => {
        this.cargando = false;
      },
    });

    this.salasApi.listar(true).subscribe({
      next: (salas) => {
        this.salasActivas = salas;
      },
    });

    this.horarioApi.getGrilla().subscribe({
      next: (g) => {
        this.grilla = g;
      },
    });
  }

  actualizarPlanesDisponibles(): void {
    if (this.filtroCarrera === 'all') {
      this.planes = this.carreras.flatMap((c) => c.planes);
    } else {
      const c = this.carreras.find(
        (car) => car.codigo === this.filtroCarrera || String(car.id_carrera) === this.filtroCarrera,
      );
      this.planes = c ? c.planes : [];
    }
  }

  onFiltroCarreraChange(): void {
    this.actualizarPlanesDisponibles();
    this.filtroPlan = 'all';
    this.cargarAsignaturas();
  }

  onFiltroChange(): void {
    this.cargarAsignaturas();
  }

  cargarAsignaturas(): void {
    this.cargando = true;
    const params: {
      origen?: string;
      codigo_carrera?: string;
      id_carrera?: string;
      id_plan?: number;
      semestre?: number;
    } = {};

    if (this.filtroOrigen !== 'all') params.origen = this.filtroOrigen;
    if (this.filtroCarrera !== 'all') {
      params.codigo_carrera = String(this.filtroCarrera);
      params.id_carrera = String(this.filtroCarrera);
    }
    if (this.filtroPlan !== 'all') params.id_plan = Number(this.filtroPlan);
    if (this.filtroSemestre !== 'all') params.semestre = Number(this.filtroSemestre);

    this.horarioApi.getAsignaturas(params).subscribe({
      next: (data) => {
        this.asignaturas = data;
        this.cargando = false;
      },
      error: (err) => {
        this.cargando = false;
        const msg = err.error?.message || err.message;
        this.snack.open('Error al cargar asignaturas: ' + (Array.isArray(msg) ? msg.join(', ') : msg), 'Cerrar', {
          duration: 4000,
        });
      },
    });
  }

  get asignaturasFiltradas(): AsignaturaDTO[] {
    const q = this.filtroTexto.trim().toLowerCase();
    if (!q) return this.asignaturas;
    return this.asignaturas.filter(
      (a) =>
        a.nombre.toLowerCase().includes(q) ||
        a.codigo.toLowerCase().includes(q) ||
        a.plan?.nombre?.toLowerCase().includes(q),
    );
  }

  // --- FORMULARIO Y MODAL ---
  planesParaForm(): PlanDTO[] {
    const idCar = this.form.get('id_carrera')?.value;
    if (!idCar) return [];
    const c = this.carreras.find(
      (car) => car.codigo === String(idCar) || String(car.id_carrera) === String(idCar),
    );
    return c ? c.planes : [];
  }

  onCarreraFormChange(): void {
    const planes = this.planesParaForm();
    if (planes.length > 0) {
      this.form.patchValue({ id_plan: planes[0].id_plan });
    } else {
      this.form.patchValue({ id_plan: null });
    }
  }

  abrirCrear(): void {
    this.asignaturaEditando = null;
    this.errorBackend = null;
    this.bloquesArray.clear();
    this.gruposArray.clear();
    this.agregarGrupo({ grupo: 'A', cupo: 22 });

    const idCarDefecto =
      this.filtroCarrera !== 'all' ? this.filtroCarrera : this.carreras[0]?.codigo || null;
    let idPlanDefecto = this.filtroPlan !== 'all' ? this.filtroPlan : null;

    if (!idPlanDefecto && idCarDefecto) {
      const c = this.carreras.find(
        (car) => car.codigo === idCarDefecto || String(car.id_carrera) === idCarDefecto,
      );
      idPlanDefecto = c?.planes[0]?.id_plan || null;
    }

    this.form.reset({
      id_carrera: idCarDefecto,
      id_plan: idPlanDefecto,
      codigo: '',
      nombre: '',
      semestre: this.filtroSemestre !== 'all' ? this.filtroSemestre : 2,
      catedraSemanal: 4,
      tallerSemanal: 0,
      labSemanal: 0,
      bloques_semanales: 4,
      cupo: 22,
      origen: 'INTERNA',
    });
    this.sincronizarBloquesConOrigen();

    this.mostrarModal = true;
  }

  abrirEditar(a: AsignaturaDTO): void {
    this.asignaturaEditando = a;
    this.errorBackend = null;
    this.bloquesArray.clear();

    const catedra = a.catedraSemanal ?? a.bloques_semanales ?? 4;
    const taller = a.tallerSemanal ?? 0;
    const lab = a.labSemanal ?? 0;
    const idCarrera = a.plan?.codigo_carrera || a.plan?.id_carrera || null;

    this.form.patchValue({
      id_carrera: idCarrera,
      id_plan: a.id_plan,
      codigo: a.codigo,
      nombre: a.nombre,
      semestre: a.semestre,
      catedraSemanal: catedra,
      tallerSemanal: taller,
      labSemanal: lab,
      bloques_semanales: catedra + taller + lab,
      cupo: a.cupo,
      origen: this.esPropia(a.origen) ? 'INTERNA' : 'EXTERNA',
    });
    this.sincronizarBloquesConOrigen();

    this.gruposArray.clear();
    const grupos = a.grupos?.length ? a.grupos : [{ grupo: 'A', cupo: a.cupo }];
    for (const g of grupos) this.agregarGrupo(g);

    // Cargar bloques si es externa
    if (!this.esPropia(a.origen) && a.cursos && a.cursos.length > 0) {
      const bloques = a.cursos[0].bloques_horarios || [];
      this.reconstruirBloquesEnFormulario(bloques);
    }

    this.mostrarModal = true;
  }

  cerrarModal(): void {
    this.mostrarModal = false;
    this.asignaturaEditando = null;
    this.errorBackend = null;
    this.bloquesArray.clear();
    this.gruposArray.clear();
  }

  onOrigenChange(): void {
    const origen = this.form.get('origen')?.value;
    this.sincronizarBloquesConOrigen();
    if (origen === 'EXTERNA' && this.bloquesArray.length === 0) {
      this.agregarFilaBloque();
    }
  }

  // Las clases fijas solo cuentan para una externa: en una propia se deshabilitan para
  // que una clase incompleta no impida guardar
  private sincronizarBloquesConOrigen(): void {
    if (this.form.get('origen')?.value === 'EXTERNA') {
      this.bloquesArray.enable();
    } else {
      this.bloquesArray.disable();
    }
  }

  // Una clase nueva parte vacía: debe completarse (o eliminarse) antes de guardar, para
  // no registrar una clase agregada de más con valores por defecto. Al reconstruir las
  // clases guardadas se reciben sus valores en init
  agregarFilaBloque(init?: Partial<BloqueFilaForm>): void {
    const fila = this.fb.group(
      {
        dia: [init?.dia ?? null, [Validators.required]],
        bloque_inicio: [init?.bloque_inicio ?? null, [Validators.required]],
        bloque_fin: [init?.bloque_fin ?? null, [Validators.required]],
        tipo_ubicacion: [init?.tipo_ubicacion ?? 'DEPTO', [Validators.required]],
        id_sala: [init?.id_sala ?? null],
        sala_externa: [init?.sala_externa ?? ''],
      },
      { validators: rangoBloquesValido },
    );

    // La sala obligatoria depende de la ubicación: del departamento o externa
    const aplicarValidadoresSala = (tipo: string | null) => {
      const idSala = fila.controls.id_sala;
      const salaExterna = fila.controls.sala_externa;
      if (tipo === 'EXTERNA') {
        idSala.clearValidators();
        salaExterna.setValidators([Validators.required, Validators.pattern(/\S/)]);
      } else {
        idSala.setValidators([Validators.required]);
        salaExterna.clearValidators();
      }
      idSala.updateValueAndValidity({ emitEvent: false });
      salaExterna.updateValueAndValidity({ emitEvent: false });
    };
    aplicarValidadoresSala(fila.controls.tipo_ubicacion.value);
    fila.controls.tipo_ubicacion.valueChanges.subscribe(aplicarValidadoresSala);

    this.bloquesArray.push(fila);
  }

  eliminarFilaBloque(index: number): void {
    this.bloquesArray.removeAt(index);
  }

  private reconstruirBloquesEnFormulario(bloques: any[]): void {
    const ordenados = [...bloques].sort((x, y) => {
      if (x.dia !== y.dia) return x.dia.localeCompare(y.dia);
      return x.bloque_numero - y.bloque_numero;
    });

    let i = 0;
    while (i < ordenados.length) {
      const actual = ordenados[i];
      let fin = actual.bloque_numero;
      let j = i + 1;
      while (
        j < ordenados.length &&
        ordenados[j].dia === actual.dia &&
        ordenados[j].bloque_numero === fin + 1 &&
        ordenados[j].id_sala === actual.id_sala &&
        ordenados[j].sala_externa === actual.sala_externa
      ) {
        fin = ordenados[j].bloque_numero;
        j++;
      }

      const tipoUbi: 'DEPTO' | 'EXTERNA' = actual.id_sala ? 'DEPTO' : 'EXTERNA';
      this.agregarFilaBloque({
        dia: actual.dia,
        bloque_inicio: actual.bloque_numero,
        bloque_fin: fin,
        tipo_ubicacion: tipoUbi,
        id_sala: actual.id_sala || null,
        sala_externa: actual.sala_externa || '',
      });

      i = j;
    }
  }

  guardar(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const valor = this.form.getRawValue();
    const origen: string = valor.origen;

    const catedra = Number(valor.catedraSemanal) || 0;
    const taller = Number(valor.tallerSemanal) || 0;
    const lab = Number(valor.labSemanal) || 0;
    const bloquesTotales = catedra + taller + lab;

    if (bloquesTotales <= 0) {
      this.errorBackend = 'La suma de horas de cátedra, taller y laboratorio debe ser al menos 1 bloque semanal.';
      return;
    }

    let bloquesExternosPayload: BloqueExternoPayload[] | undefined = undefined;

    // Una asignatura propia envía sus grupos; el cupo informado es el del primero
    const grupos =
      origen === 'EXTERNA'
        ? undefined
        : (valor.grupos as { grupo: string; cupo: number }[]).map((g) => ({
            grupo: g.grupo,
            cupo: Number(g.cupo),
          }));
    const cupo = grupos?.length ? grupos[0].cupo : Number(valor.cupo);

    if (origen === 'EXTERNA') {
      const filas: BloqueFilaForm[] = valor.bloques_externos || [];
      if (filas.length === 0) {
        this.errorBackend = 'Las asignaturas externas deben tener al menos un bloque fijo configurado.';
        return;
      }

      const fijos = this.bloquesFijosContados;
      if (fijos !== bloquesTotales) {
        this.errorBackend = `Los bloques fijos (${fijos}) no coinciden con los bloques semanales de la asignatura (${bloquesTotales})`;
        return;
      }

      bloquesExternosPayload = filas.map((f) => {
        const item: BloqueExternoPayload = {
          dia: f.dia,
          bloque_inicio: Number(f.bloque_inicio),
          bloque_fin: Number(f.bloque_fin),
        };
        if (f.tipo_ubicacion === 'DEPTO') {
          item.id_sala = Number(f.id_sala);
        } else {
          item.sala_externa = (f.sala_externa || '').trim() || 'Sala Externa';
        }
        return item;
      });
    }

    this.guardando = true;
    this.errorBackend = null;

    if (this.asignaturaEditando) {
      const payload: UpdateAsignaturaPayload = {
        nombre: valor.nombre,
        id_plan: Number(valor.id_plan),
        semestre: Number(valor.semestre),
        catedraSemanal: catedra,
        tallerSemanal: taller,
        labSemanal: lab,
        bloques_semanales: bloquesTotales,
        cupo,
        grupos,
        origen,
      };

      if (origen === 'EXTERNA' && bloquesExternosPayload) {
        payload.bloques_externos = bloquesExternosPayload;
      }

      this.horarioApi.updateAsignatura(this.asignaturaEditando.codigo, payload).subscribe({
        next: (res) => {
          this.guardando = false;
          this.snack.open(`Asignatura "${res.nombre}" actualizada exitosamente`, 'Cerrar', {
            duration: 3500,
          });
          this.cerrarModal();
          this.cargarAsignaturas();
        },
        error: (err) => {
          this.guardando = false;
          const msg = err.error?.message || 'Error al actualizar asignatura';
          const errorMsg = Array.isArray(msg) ? msg.join(', ') : String(msg);
          this.errorBackend = errorMsg;
          this.snack.open(errorMsg, 'Cerrar', { duration: 6000 });
        },
      });
    } else {
      const payload: CreateAsignaturaPayload = {
        codigo: valor.codigo.trim().toUpperCase(),
        nombre: valor.nombre.trim(),
        id_plan: Number(valor.id_plan),
        semestre: Number(valor.semestre),
        catedraSemanal: catedra,
        tallerSemanal: taller,
        labSemanal: lab,
        bloques_semanales: bloquesTotales,
        cupo,
        grupos,
        origen,
      };

      if (origen === 'EXTERNA' && bloquesExternosPayload) {
        payload.bloques_externos = bloquesExternosPayload;
      }

      this.horarioApi.createAsignatura(payload).subscribe({
        next: (res) => {
          this.guardando = false;
          this.snack.open(`Asignatura "${res.nombre}" creada exitosamente`, 'Cerrar', {
            duration: 3500,
          });
          this.cerrarModal();
          this.cargarAsignaturas();
        },
        error: (err) => {
          this.guardando = false;
          const msg = err.error?.message || 'Error al registrar asignatura';
          const errorMsg = Array.isArray(msg) ? msg.join(', ') : String(msg);
          this.errorBackend = errorMsg;
          this.snack.open(errorMsg, 'Cerrar', { duration: 6000 });
        },
      });
    }
  }

  pedirEliminar(a: AsignaturaDTO): void {
    this.asignaturaPorEliminar = a;
  }

  cerrarConfirmarEliminar(): void {
    this.asignaturaPorEliminar = null;
  }

  confirmarEliminar(): void {
    if (!this.asignaturaPorEliminar) return;
    const a = this.asignaturaPorEliminar;
    this.guardando = true;

    this.horarioApi.deleteAsignatura(a.codigo).subscribe({
      next: () => {
        this.guardando = false;
        this.asignaturaPorEliminar = null;
        this.snack.open(`Asignatura "${a.codigo}" eliminada correctamente`, 'Cerrar', {
          duration: 3500,
        });
        this.cargarAsignaturas();
      },
      error: (err) => {
        this.guardando = false;
        this.asignaturaPorEliminar = null;
        const msg = err.error?.message || 'Error al eliminar asignatura';
        this.snack.open(Array.isArray(msg) ? msg.join(', ') : msg, 'Cerrar', {
          duration: 6000,
        });
      },
    });
  }

  getHoraBloque(num: number): string {
    const b = this.grilla.find((g) => g.numero === num);
    return b ? `${b.hora_inicio}–${b.hora_fin}` : '';
  }
}
