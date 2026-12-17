import { Component, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { MatInputModule } from '@angular/material/input';
import {
  CargaDocenteService,
  ResultadoImportacionCarga,
} from '../../services/carga-docente.service';

// HU "Importar carga docente" (HOR-112): sube la planilla Excel de carga docente
// y muestra qué se importó y qué filas se omitieron, con su número y motivo.
@Component({
  selector: 'app-importar-carga-docente',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterModule,
    MatCardModule,
    MatIconModule,
    MatButtonModule,
    MatProgressBarModule,
    MatFormFieldModule,
    MatSelectModule,
    MatInputModule,
  ],
  templateUrl: './importar-carga-docente.component.html',
  styleUrls: ['./importar-carga-docente.component.scss'],
})
export class ImportarCargaDocenteComponent {
  private service = inject(CargaDocenteService);

  archivo: File | null = null;
  year = new Date().getFullYear();
  periodo: 1 | 2 = new Date().getMonth() >= 6 ? 2 : 1;

  importando = false;
  error: string | null = null;
  resultado: ResultadoImportacionCarga | null = null;

  onArchivo(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.archivo = input.files[0];
      this.error = null;
      this.resultado = null;
    }
    // Permite volver a elegir el mismo archivo
    input.value = '';
  }

  quitarArchivo(): void {
    this.archivo = null;
    this.resultado = null;
  }

  get yearValido(): boolean {
    return Number.isInteger(this.year) && this.year >= 2000 && this.year <= 2100;
  }

  // Al cambiar el año o el período, lo revisado ya no corresponde
  limpiarResultado(): void {
    this.resultado = null;
  }

  get cursosListos(): number {
    return (this.resultado?.cursos_creados ?? 0) + (this.resultado?.cursos_actualizados ?? 0);
  }

  get periodoDudoso(): boolean {
    return !!this.resultado && this.resultado.fuera_de_periodo > this.cursosListos / 2;
  }

  // Primero se revisa (no guarda nada) y, con el resultado a la vista, se confirma
  revisar(): void {
    this.enviar(true);
  }

  importar(): void {
    this.enviar(false);
  }

  private enviar(simular: boolean): void {
    if (!this.archivo) {
      this.error = 'Selecciona la planilla .xlsx para continuar';
      return;
    }
    if (!this.yearValido) {
      this.error = 'Ingresa un año válido';
      return;
    }
    this.importando = true;
    this.error = null;
    if (simular) this.resultado = null;

    this.service.importarPlanilla(this.archivo, this.year, this.periodo, simular).subscribe({
      next: (r) => {
        this.resultado = r;
        this.importando = false;
      },
      error: (err) => {
        const msg = err?.error?.message;
        this.error =
          (Array.isArray(msg) ? msg.join('. ') : msg) ||
          'No se pudo importar la planilla. Verifica que sea .xlsx y tenga la fila de encabezados.';
        this.importando = false;
      },
    });
  }
}
