
import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import {
  FormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';

import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatTooltipModule } from '@angular/material/tooltip';

import {
  ProfesoresApiService,
  ProfesorDTO,
  TipoContrato,
  UsuarioDisponibleDTO,
} from '../../services/profesores-api.service';

@Component({
  selector: 'app-horario-profesores',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
    MatProgressSpinnerModule,
    MatTooltipModule,
  ],
  templateUrl: './horario-profesores.component.html',
  // Mismo diseño que los demás mantenedores de Horario
  styleUrls: [
    '../horario-salas/horario-salas.component.scss',
    './horario-profesores.component.scss',
  ],
})
export class HorarioProfesoresComponent implements OnInit {
  private api = inject(ProfesoresApiService);
  private fb = inject(FormBuilder);
  private snack = inject(MatSnackBar);

  profesores: ProfesorDTO[] = [];
  usuariosDisponibles: UsuarioDisponibleDTO[] = [];

  cargando = false;
  guardando = false;
  filtro = '';
  filtroContrato: TipoContrato | 'TODOS' = 'TODOS';
  mostrarFormulario = false;
  errorFormulario: string | null = null;
  profesorEditando: ProfesorDTO | null = null;
  profesorPorEliminar: ProfesorDTO | null = null;

  form = this.fb.group({
    id_usuario: [null as number | null, [
      Validators.required,
      Validators.min(1),
    ]],
    contrato: ['HORAS' as TipoContrato, Validators.required],
  });

  ngOnInit(): void {
    this.cargarProfesores();
    this.cargarUsuariosDisponibles();
  }

  cargarProfesores(): void {
    this.cargando = true;

    this.api.listar().subscribe({
      next: (data) => {
        this.profesores = data;
        this.cargando = false;
      },
      error: (error) => {
        this.cargando = false;
        this.mostrarError(error, 'No se pudieron cargar los docentes');
      },
    });
  }

  cargarUsuariosDisponibles(): void {
    this.api.listarUsuariosDisponibles().subscribe({
      next: (usuarios) => {
        this.usuariosDisponibles = usuarios;
      },
      error: (error) => {
        this.mostrarError(
          error,
          'No se pudieron cargar los usuarios disponibles'
        );
      },
    });
  }

  get profesoresFiltrados(): ProfesorDTO[] {
    const texto = this.filtro.toLowerCase().trim();

    return this.profesores.filter((profesor) => {
      return (
        (this.filtroContrato === 'TODOS' ||
          profesor.contrato === this.filtroContrato) &&
        (profesor.usuario.nombre.toLowerCase().includes(texto) ||
          profesor.usuario.email.toLowerCase().includes(texto))
      );
    });
  }

  totalDe(contrato: TipoContrato): number {
    return this.profesores.filter((p) => p.contrato === contrato).length;
  }

  cursosDe(profesor: ProfesorDTO): number {
    return profesor._count?.cargaDocentes ?? 0;
  }

  buscar(event: Event): void {
    this.filtro = (event.target as HTMLInputElement).value;
  }

  abrirCrear(): void {
    this.profesorEditando = null;
    this.errorFormulario = null;
    this.form.controls.id_usuario.enable();

    this.form.reset({
      id_usuario: null,
      contrato: 'HORAS',
    });

    this.mostrarFormulario = true;
  }

  abrirEditar(profesor: ProfesorDTO): void {
    this.profesorEditando = profesor;
    this.errorFormulario = null;
    this.form.controls.id_usuario.disable();

    this.form.patchValue({
      id_usuario: profesor.id_usuario,
      contrato: profesor.contrato,
    });

    this.mostrarFormulario = true;
  }

  cerrarFormulario(): void {
    if (this.guardando) return;
    this.mostrarFormulario = false;
    this.profesorEditando = null;
  }

  guardar(): void {
    if (this.form.invalid || this.guardando) {
      this.form.markAllAsTouched();
      return;
    }

    const valor = this.form.getRawValue();
    const contrato = valor.contrato as TipoContrato;

    this.guardando = true;
    this.errorFormulario = null;

    if (this.profesorEditando) {
      this.api.actualizar(
        this.profesorEditando.id_usuario,
        { contrato }
      ).subscribe({
        next: () => {
          this.guardando = false;
          this.snack.open('Docente actualizado', 'Cerrar', {
            duration: 3000,
          });
          this.cerrarFormulario();
          this.cargarProfesores();
          this.cargarUsuariosDisponibles();
        },
        error: (error) => {
          this.guardando = false;
          this.errorFormulario = this.textoError(error, 'No se pudo actualizar');
        },
      });

      return;
    }

    this.api.crear({
      id_usuario: Number(valor.id_usuario),
      contrato,
    }).subscribe({
      next: () => {
        this.guardando = false;
        this.snack.open('Docente registrado', 'Cerrar', {
          duration: 3000,
        });
        this.cerrarFormulario();
        this.cargarProfesores();
        this.cargarUsuariosDisponibles();
      },
      error: (error) => {
        this.guardando = false;
        this.errorFormulario = this.textoError(error, 'No se pudo registrar');
      },
    });
  }

  confirmarEliminar(): void {
    const profesor = this.profesorPorEliminar;
    if (!profesor || this.guardando) return;

    this.guardando = true;
    this.api.eliminar(profesor.id_usuario).subscribe({
      next: () => {
        this.guardando = false;
        this.profesorPorEliminar = null;
        this.snack.open('Docente eliminado', 'Cerrar', {
          duration: 3000,
        });
        this.cargarProfesores();
        this.cargarUsuariosDisponibles();
      },
      error: (error) => {
        this.guardando = false;
        this.profesorPorEliminar = null;
        this.mostrarError(error, 'No se pudo eliminar');
      },
    });
  }

  puedeEliminar(profesor: ProfesorDTO): boolean {
    return this.cursosDe(profesor) === 0;
  }

  puedeDeclararDisponibilidad(profesor: ProfesorDTO): boolean {
    return profesor.contrato === 'HORAS' && profesor.usuario.activo;
  }

  private textoError(error: any, mensaje: string): string {
    const detalle = error.error?.message;
    return Array.isArray(detalle) ? detalle.join(', ') : detalle || mensaje;
  }

  private mostrarError(error: any, mensaje: string): void {
    this.snack.open(this.textoError(error, mensaje), 'Cerrar', {
      duration: 5000,
    });
  }
}
