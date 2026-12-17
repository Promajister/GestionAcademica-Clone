import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatRadioModule } from '@angular/material/radio';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';
import {
  HorarioApiService,
  BloqueProtegidoDTO,
  AlcanceBloqueProtegidoUI,
  DiaSemana,
  CarreraDTO,
  ProfesorItemDTO,
  BloqueGrillaDTO,
} from '../../services/horario-api.service';
import { SalaDTO } from '../../services/salas-api.service';
import {
  HorarioGrillaComponent,
  CeldaGrilla,
  MovimientoCelda,
} from '../horario-grilla/horario-grilla.component';
import { diaDeFecha, fechaLarga, formatoAlcanceTexto } from './formato-protegido';

@Component({
  standalone: true,
  selector: 'app-horario-bloques-protegidos',
  templateUrl: './horario-bloques-protegidos.component.html',
  styleUrls: ['./horario-bloques-protegidos.component.scss'],
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatCheckboxModule,
    MatRadioModule,
    MatSnackBarModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
    HorarioGrillaComponent,
  ],
})
export class HorarioBloquesProtegidosComponent implements OnInit {
  private horarioApi = inject(HorarioApiService);
  private snack = inject(MatSnackBar);

  bloques: BloqueProtegidoDTO[] = [];
  carreras: CarreraDTO[] = [];
  profesores: ProfesorItemDTO[] = [];
  grillaHorarios: BloqueGrillaDTO[] = [];
  salas: SalaDTO[] = [];

  cargando = false;
  guardando = false;
  cargandoProfesores = false;

  // Filtros de la lista
  filtroAlcance = '';
  filtroDia = '';
  filtroTipo: '' | 'SEMANAL' | 'FECHA' = '';

  // Formulario
  mostrarFormulario = true;
  editandoId: number | null = null;
  // Largo máximo del nombre (el back valida lo mismo)
  readonly NOMBRE_MAX = 40;
  nombre = '';
  alcance: AlcanceBloqueProtegidoUI = 'UNIVERSIDAD';
  bloqueInicio = 5;
  bloqueFin = 6;

  // Se repite todas las semanas en los días marcados, o es de una sola fecha (YYYY-MM-DD)
  frecuencia: 'SEMANAL' | 'FECHA' = 'SEMANAL';
  fecha = '';
  readonly fechaLarga = fechaLarga;

  // Días
  diasCheck: Record<DiaSemana, boolean> = {
    LUNES: false,
    MARTES: true,
    MIERCOLES: false,
    JUEVES: false,
    VIERNES: false,
  };

  readonly DIAS_LISTA: { dia: DiaSemana; label: string }[] = [
    { dia: 'LUNES', label: 'Lunes' },
    { dia: 'MARTES', label: 'Martes' },
    { dia: 'MIERCOLES', label: 'Miércoles' },
    { dia: 'JUEVES', label: 'Jueves' },
    { dia: 'VIERNES', label: 'Viernes' },
  ];

  // Campos condicionales
  codigoCarrera = '';
  semestre: number | null = 1;
  contrato: string = '';
  idUsuarioProfesor: number | null = null;
  // Alcance SALA: sala que se reserva
  idSala: number | null = null;
  // HOR-21: quién pide la reserva de sala de una sola fecha
  responsable = '';

  get pideResponsable(): boolean {
    return this.alcance === 'SALA' && this.frecuencia === 'FECHA';
  }

  // Modal confirmación eliminar
  bloquePorEliminar: BloqueProtegidoDTO | null = null;

  readonly ALCANCES: { valor: AlcanceBloqueProtegidoUI; label: string }[] = [
    { valor: 'UNIVERSIDAD', label: 'Universidad (Institucional)' },
    { valor: 'FACULTAD', label: 'Facultad' },
    { valor: 'CARRERA', label: 'Carrera' },
    { valor: 'ESTUDIANTES', label: 'Grupo de estudiantes (nivel)' },
    { valor: 'PRACTICA_PREPRACTICA', label: 'Práctica / Prepráctica' },
    { valor: 'ACADEMICOS', label: 'Todos los académicos' },
    { valor: 'ACADEMICO_INDIVIDUAL', label: 'Académico individual' },
    { valor: 'SALA', label: 'Reserva de sala' },
  ];

  readonly SEMESTRES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

  ngOnInit(): void {
    this.cargarDatos();
  }

  cargarDatos(): void {
    this.cargando = true;

    this.horarioApi.getGrilla().subscribe({
      next: (g) => (this.grillaHorarios = g),
      error: () => {},
    });

    this.horarioApi.getCarreras().subscribe({
      next: (c) => {
        this.carreras = c;
        if (c.length > 0 && !this.codigoCarrera) {
          this.codigoCarrera = c[0].codigo;
        }
      },
      error: () => {},
    });

    this.horarioApi.getSalas().subscribe({
      next: (s) => (this.salas = s),
      error: () => {},
    });

    this.cargandoProfesores = true;
    this.horarioApi.getProfesoresBloquesProtegidos().subscribe({
      next: (p) => {
        this.profesores = p;
        this.cargandoProfesores = false;
      },
      error: () => {
        this.cargandoProfesores = false;
      },
    });

    this.cargarBloques();
  }

  cargarBloques(): void {
    this.cargando = true;
    this.horarioApi
      .getBloquesProtegidos({
        alcance: this.filtroAlcance || undefined,
        dia: this.filtroDia || undefined,
        tipo: this.filtroTipo || undefined,
      })
      .subscribe({
        next: (res) => {
          this.bloques = res;
          this.cargando = false;
        },
        error: (err) => {
          this.cargando = false;
          this.snack.open(
            'Error al cargar bloques protegidos: ' +
              (err.error?.message || err.message),
            'Cerrar',
            { duration: 4000 },
          );
        },
      });
  }

  onFiltrosChange(): void {
    this.cargarBloques();
  }

  // Atajos
  atajoManana(): void {
    this.bloqueInicio = 1;
    this.bloqueFin = 6;
  }

  atajoTarde(): void {
    this.bloqueInicio = 7;
    this.bloqueFin = 12;
  }

  // Grilla: bloques que se repiten cada semana (se arrastran) más la vista previa del
  // formulario. Los de una sola fecha no son parte de la semana tipo: solo van en la lista
  get previewCeldas(): CeldaGrilla[] {
    const registrados: CeldaGrilla[] = this.bloques
      .filter((b) => !b.fecha && b.id_bloque_protegido !== this.editandoId)
      .map((b) => ({
        dia: b.dia,
        bloque_inicio: b.bloque_inicio,
        bloque_fin: b.bloque_fin,
        tipo: 'PROTEGIDO',
        etiqueta: b.nombre,
        detalle: formatoAlcanceTexto(b),
        arrastrable: !this.moviendo,
        ref: b,
      }));

    // La vista previa solo aparece cuando se está escribiendo o editando un bloque
    if (!this.nombre.trim() && !this.editandoId) return registrados;
    return [...this.celdasFormulario(), ...registrados];
  }

  // ---------- Extra: mover bloques registrados arrastrándolos ----------
  moviendo = false;

  moverBloque(m: MovimientoCelda): void {
    const b = m.celda.ref as BloqueProtegidoDTO | undefined;
    if (!b || this.moviendo) return;
    const ids = b.ids?.length ? b.ids : [b.id_bloque_protegido];
    this.moviendo = true;
    this.horarioApi.moverBloqueProtegido(ids, m.dia, m.bloque_inicio).subscribe({
      next: (r) => {
        this.moviendo = false;
        this.cargarBloques();
        const ref = this.snack.open(r.mensaje, 'Deshacer', { duration: 8000 });
        ref.onAction().subscribe(() =>
          this.horarioApi
            .moverBloqueProtegido(r.ids, r.desde.dia, r.desde.bloque_inicio)
            .subscribe({
              next: () => {
                this.snack.open('Cambio deshecho', 'Cerrar', { duration: 3000 });
                this.cargarBloques();
              },
              error: (err) =>
                this.snack.open(err.error?.message || 'No se pudo deshacer', 'Cerrar', {
                  duration: 5000,
                }),
            }),
        );
      },
      error: (err) => {
        this.moviendo = false;
        this.snack.open(err.error?.message || 'No se pudo mover el bloque', 'Cerrar', {
          duration: 5000,
        });
      },
    });
  }

  // Día de la semana que se deduce de la fecha; null si falta o es fin de semana
  get diaDeLaFecha(): DiaSemana | null {
    return this.fecha ? diaDeFecha(this.fecha) : null;
  }

  // Días del formulario: los marcados o, con una sola fecha, el de esa fecha
  private get diasElegidos(): DiaSemana[] {
    if (this.frecuencia === 'FECHA') return this.diaDeLaFecha ? [this.diaDeLaFecha] : [];
    return (Object.keys(this.diasCheck) as DiaSemana[]).filter((d) => this.diasCheck[d]);
  }

  // Vista previa del bloque que se está creando o editando
  private celdasFormulario(): CeldaGrilla[] {
    const celdas: CeldaGrilla[] = [];
    const diasSeleccionados = this.diasElegidos;

    const etiqueta = this.nombre.trim() || 'Bloque Protegido';
    const detalle = formatoAlcanceTexto({
      alcance: this.alcance,
      codigo_carrera: this.codigoCarrera,
      semestre: this.semestre,
      contrato: this.contrato,
      profesor: this.profesores.find((p) => p.id_usuario === this.idUsuarioProfesor),
      sala: this.salas.find((s) => s.id_sala === this.idSala),
    });

    for (const dia of diasSeleccionados) {
      celdas.push({
        dia,
        bloque_inicio: this.bloqueInicio,
        bloque_fin: this.bloqueFin,
        tipo: 'PROTEGIDO',
        etiqueta: `Vista previa: ${etiqueta}`,
        detalle: this.frecuencia === 'FECHA' ? `${detalle} · solo ${fechaLarga(this.fecha)}` : detalle,
        seleccionada: true,
      });
    }

    return celdas;
  }

  guardar(): void {
    if (!this.nombre.trim()) {
      this.snack.open('El nombre del bloque protegido es obligatorio', 'Cerrar', {
        duration: 3500,
      });
      return;
    }

    const dias = this.diasElegidos;
    if (dias.length === 0) {
      const aviso =
        this.frecuencia === 'SEMANAL'
          ? 'Selecciona al menos un día de la semana'
          : this.fecha
            ? 'La fecha debe ser de lunes a viernes'
            : 'Selecciona la fecha';
      this.snack.open(aviso, 'Cerrar', { duration: 3500 });
      return;
    }
    // Con una sola fecha no se envían días: el servidor los deduce
    const cuando = this.frecuencia === 'FECHA' ? { fecha: this.fecha } : { fecha: null, dias };

    if (this.bloqueFin < this.bloqueInicio) {
      this.snack.open(
        'El bloque de fin no puede ser menor al bloque de inicio',
        'Cerrar',
        { duration: 3500 },
      );
      return;
    }

    // Colación: no cruzar bloques 6 y 7
    if (this.bloqueInicio <= 6 && this.bloqueFin >= 7) {
      this.snack.open(
        'Un rango no puede cruzar la colación entre los bloques 6 y 7',
        'Cerrar',
        { duration: 4000 },
      );
      return;
    }

    // Validar destinatarios según alcance
    if (
      (this.alcance === 'CARRERA' ||
        this.alcance === 'ESTUDIANTES' ||
        this.alcance === 'PRACTICA_PREPRACTICA') &&
      !this.codigoCarrera
    ) {
      this.snack.open('Debes seleccionar una carrera', 'Cerrar', {
        duration: 3500,
      });
      return;
    }

    if (
      (this.alcance === 'ESTUDIANTES' ||
        this.alcance === 'PRACTICA_PREPRACTICA') &&
      !this.semestre
    ) {
      this.snack.open('Debes ingresar un semestre válido', 'Cerrar', {
        duration: 3500,
      });
      return;
    }

    if (this.alcance === 'ACADEMICO_INDIVIDUAL' && !this.idUsuarioProfesor) {
      this.snack.open('Debes seleccionar un académico', 'Cerrar', {
        duration: 3500,
      });
      return;
    }

    if (this.alcance === 'SALA' && !this.idSala) {
      this.snack.open('Debes seleccionar la sala que se reserva', 'Cerrar', {
        duration: 3500,
      });
      return;
    }

    if (this.pideResponsable && !this.responsable.trim()) {
      this.snack.open('Indica el responsable de la reserva', 'Cerrar', {
        duration: 3500,
      });
      return;
    }

    this.guardando = true;

    if (this.editandoId) {
      this.horarioApi
        .updateBloqueProtegido(this.editandoId, {
          nombre: this.nombre.trim(),
          alcance: this.alcance,
          ...cuando,
          bloque_inicio: this.bloqueInicio,
          bloque_fin: this.bloqueFin,
          codigo_carrera:
            this.alcance === 'CARRERA' ||
            this.alcance === 'ESTUDIANTES' ||
            this.alcance === 'PRACTICA_PREPRACTICA'
              ? this.codigoCarrera
              : undefined,
          semestre:
            this.alcance === 'ESTUDIANTES' ||
            this.alcance === 'PRACTICA_PREPRACTICA'
              ? Number(this.semestre)
              : undefined,
          contrato:
            this.alcance === 'ACADEMICOS' && this.contrato
              ? this.contrato
              : undefined,
          id_usuario:
            this.alcance === 'ACADEMICO_INDIVIDUAL' && this.idUsuarioProfesor
              ? this.idUsuarioProfesor
              : undefined,
          id_sala:
            this.alcance === 'SALA' && this.idSala ? this.idSala : undefined,
          responsable: this.pideResponsable ? this.responsable.trim() : undefined,
        })
        .subscribe({
          next: (r) => {
            this.guardando = false;
            this.avisarGuardado('Bloque protegido actualizado correctamente', r.advertencias);
            this.limpiarFormulario();
            this.cargarBloques();
          },
          error: (err) => {
            this.guardando = false;
            const msg =
              err.error?.message || 'Error al actualizar el bloque protegido';
            this.snack.open(msg, 'Cerrar', { duration: 5000 });
          },
        });
    } else {
      this.horarioApi
        .createBloqueProtegido({
          nombre: this.nombre.trim(),
          alcance: this.alcance,
          ...cuando,
          bloque_inicio: this.bloqueInicio,
          bloque_fin: this.bloqueFin,
          codigo_carrera:
            this.alcance === 'CARRERA' ||
            this.alcance === 'ESTUDIANTES' ||
            this.alcance === 'PRACTICA_PREPRACTICA'
              ? this.codigoCarrera
              : undefined,
          semestre:
            this.alcance === 'ESTUDIANTES' ||
            this.alcance === 'PRACTICA_PREPRACTICA'
              ? Number(this.semestre)
              : undefined,
          contrato:
            this.alcance === 'ACADEMICOS' && this.contrato
              ? this.contrato
              : undefined,
          id_usuario:
            this.alcance === 'ACADEMICO_INDIVIDUAL' && this.idUsuarioProfesor
              ? this.idUsuarioProfesor
              : undefined,
          id_sala:
            this.alcance === 'SALA' && this.idSala ? this.idSala : undefined,
          responsable: this.pideResponsable ? this.responsable.trim() : undefined,
        })
        .subscribe({
          next: (r) => {
            this.guardando = false;
            this.avisarGuardado('Bloque protegido creado exitosamente', r.advertencias);
            this.limpiarFormulario();
            this.cargarBloques();
          },
          error: (err) => {
            this.guardando = false;
            const msg =
              err.error?.message || 'Error al guardar el bloque protegido';
            this.snack.open(msg, 'Cerrar', { duration: 5000 });
          },
        });
    }
  }

  // Al reservar una sala, se avisa si ya hay clases en esos bloques
  private avisarGuardado(mensaje: string, avisos: string[] = []): void {
    this.snack.open(
      avisos.length ? `Reserva guardada. Ojo: ${avisos.join('; ')}` : mensaje,
      'Cerrar',
      { duration: avisos.length ? 12000 : 3000 },
    );
  }

  editar(b: BloqueProtegidoDTO): void {
    this.editandoId = b.id_bloque_protegido;
    this.nombre = b.nombre;
    this.alcance = b.alcance;
    this.bloqueInicio = b.bloque_inicio;
    this.bloqueFin = b.bloque_fin;

    this.frecuencia = b.fecha ? 'FECHA' : 'SEMANAL';
    this.fecha = b.fecha ?? '';

    // Resetear días
    (Object.keys(this.diasCheck) as DiaSemana[]).forEach((d) => {
      this.diasCheck[d] = d === b.dia;
    });

    this.codigoCarrera = b.codigo_carrera ?? '';
    this.semestre = b.semestre ?? 1;
    this.contrato = b.contrato ?? '';
    this.idUsuarioProfesor = b.id_usuario ?? null;
    this.idSala = b.id_sala ?? null;
    this.responsable = b.responsable ?? '';

    // Hacer scroll al formulario (queda bajo la lista de bloques registrados)
    document
      .querySelector('.bp-form-card')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  cancelarEdicion(): void {
    this.limpiarFormulario();
  }

  limpiarFormulario(): void {
    this.editandoId = null;
    this.nombre = '';
    this.alcance = 'UNIVERSIDAD';
    this.bloqueInicio = 5;
    this.bloqueFin = 6;
    this.frecuencia = 'SEMANAL';
    this.fecha = '';
    this.diasCheck = {
      LUNES: false,
      MARTES: true,
      MIERCOLES: false,
      JUEVES: false,
      VIERNES: false,
    };
    this.codigoCarrera = this.carreras[0]?.codigo ?? '';
    this.semestre = 1;
    this.contrato = '';
    this.idUsuarioProfesor = null;
    this.idSala = null;
    this.responsable = '';
  }

  // Eliminar
  confirmarEliminar(b: BloqueProtegidoDTO): void {
    this.bloquePorEliminar = b;
  }

  cancelarEliminar(): void {
    this.bloquePorEliminar = null;
  }

  ejecutarEliminar(): void {
    if (!this.bloquePorEliminar) return;

    const id = this.bloquePorEliminar.id_bloque_protegido;
    this.horarioApi.deleteBloqueProtegido(id, true).subscribe({
      next: () => {
        this.snack.open('Bloque protegido eliminado correctamente', 'Cerrar', {
          duration: 3000,
        });
        this.bloquePorEliminar = null;
        this.cargarBloques();
      },
      error: (err) => {
        this.snack.open(
          'Error al eliminar: ' + (err.error?.message || err.message),
          'Cerrar',
          { duration: 4000 },
        );
      },
    });
  }

  formatoAlcance(b: BloqueProtegidoDTO): string {
    return formatoAlcanceTexto(b);
  }

  formatoDestinatario(b: BloqueProtegidoDTO): string {
    switch (b.alcance) {
      case 'UNIVERSIDAD':
      case 'FACULTAD':
        return 'Toda la institución';
      case 'CARRERA':
        return b.carrera?.nombre || `Carrera ${b.codigo_carrera}`;
      case 'ESTUDIANTES':
        return `${b.carrera?.nombre || b.codigo_carrera} · ${b.semestre}° semestre`;
      case 'PRACTICA_PREPRACTICA':
        return `Práctica nivel ${b.semestre}° sem (${b.codigo_carrera})`;
      case 'ACADEMICOS':
        return b.contrato ? `Académicos contrato ${b.contrato}` : 'Todos los académicos';
      case 'ACADEMICO_INDIVIDUAL':
        return b.profesor?.usuario?.nombre || `Docente #${b.id_usuario}`;
      case 'SALA':
        return b.fecha
          ? `${b.sala?.nombre || `Sala #${b.id_sala}`}: reservada ese día${b.responsable ? ` · Responsable: ${b.responsable}` : ''}`
          : `${b.sala?.nombre || `Sala #${b.id_sala}`}: sin clases en ese horario`;
      default:
        return '—';
    }
  }
}
