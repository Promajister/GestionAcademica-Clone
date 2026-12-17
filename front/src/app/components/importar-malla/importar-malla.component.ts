import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { CarreraDTO, HorarioApiService } from '../../services/horario-api.service';
import {
  ImportarMallaApiService,
  ResultadoImportacionMallaDTO,
} from '../../services/importar-malla-api.service';

// Importar asignaturas desde la planilla "Plan de Estudio": se revisa sin guardar y se confirma
@Component({
  standalone: true,
  selector: 'app-importar-malla',
  templateUrl: './importar-malla.component.html',
  // Mismo aspecto que "Importar planilla de carga docente"
  styleUrls: ['../importar-carga-docente/importar-carga-docente.component.scss'],
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatCardModule,
    MatIconModule,
    MatButtonModule,
    MatProgressBarModule,
    MatFormFieldModule,
    MatSelectModule,
  ],
})
export class ImportarMallaComponent implements OnInit {
  private api = inject(ImportarMallaApiService);
  private horarioApi = inject(HorarioApiService);

  carreras: CarreraDTO[] = [];
  carrera: string | null = null;
  planPlantilla: number | null = null;
  archivo: File | null = null;

  importando = false;
  descargando = false;
  error: string | null = null;
  resultado: ResultadoImportacionMallaDTO | null = null;

  ngOnInit(): void {
    this.horarioApi.getCarreras().subscribe({
      next: (c) => {
        this.carreras = c;
        this.carrera = c[0]?.codigo ?? null;
        this.alCambiarCarrera();
      },
      error: () => (this.error = 'No fue posible cargar las carreras. Recarga la página.'),
    });
  }

  get planes() {
    return this.carreras.find((c) => c.codigo === this.carrera)?.planes ?? [];
  }

  get porAgregar(): number {
    return (this.resultado?.nuevas.length ?? 0) + (this.resultado?.agregadas.length ?? 0);
  }

  // Nuevas y agregadas en una sola tabla, en el orden de la planilla
  get filasAgregadas() {
    const r = this.resultado;
    if (!r) return [];
    return [
      ...r.nuevas.map((a) => ({ ...a, nueva: true })),
      ...r.agregadas.map((a) => ({ ...a, nueva: false })),
    ].sort((a, b) => a.fila - b.fila);
  }

  alCambiarCarrera(): void {
    this.resultado = null;
    this.planPlantilla = this.planes[this.planes.length - 1]?.id_plan ?? null;
  }

  onArchivo(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.archivo = input.files[0];
      this.error = null;
      this.resultado = null;
    }
    input.value = ''; // permite volver a elegir el mismo archivo
  }

  quitarArchivo(): void {
    this.archivo = null;
    this.resultado = null;
    this.error = null;
  }

  enviar(simular: boolean): void {
    if (!this.archivo || !this.carrera || this.importando) return;
    this.importando = true;
    this.error = null;
    if (simular) this.resultado = null;
    this.api.importar(this.archivo, this.carrera, simular).subscribe({
      next: (r) => {
        this.resultado = r;
        this.importando = false;
      },
      error: (e: HttpErrorResponse) => {
        const m = e.error?.message;
        this.error = (Array.isArray(m) ? m.join('. ') : m) || 'No se pudo leer la planilla.';
        this.importando = false;
      },
    });
  }

  descargarPlantilla(): void {
    this.descargando = true;
    const plan = this.planes.find((p) => p.id_plan === this.planPlantilla);
    this.api.plantilla(plan?.id_plan ?? null).subscribe({
      next: (blob) => {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = plan
          ? `malla-${this.carrera}-${plan.nombre.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.xlsx`
          : 'plantilla-malla.xlsx';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        this.descargando = false;
      },
      error: () => {
        this.error = 'No se pudo descargar la plantilla.';
        this.descargando = false;
      },
    });
  }
}
