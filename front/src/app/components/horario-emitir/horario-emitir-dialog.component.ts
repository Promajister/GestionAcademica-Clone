import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom } from 'rxjs';
import {
  CatalogosEmisionDTO,
  EmisionHorarioApiService,
  TipoHoja,
} from '../../services/emision-horario-api.service';

// Lo que ya está elegido en Grilla semanal al abrir el diálogo
export interface EmitirHorarioData {
  periodo: 1 | 2;
  tipo: TipoHoja;
  id: number | null;
  nivel: number | null;
}

interface OpcionHoja {
  clave: string;
  id: number;
  nivel: number | null;
  texto: string;
  clases: number;
}

const claveDe = (id: number, nivel: number | null) => `${id}|${nivel ?? ''}`;

// HOR-100: "Emitir horario". Se elige curso, profesor o sala y se descarga la hoja en PDF
@Component({
  standalone: true,
  selector: 'app-horario-emitir-dialog',
  templateUrl: './horario-emitir-dialog.component.html',
  styleUrl: './horario-emitir-dialog.component.scss',
  imports: [
    FormsModule,
    MatDialogModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
})
export class HorarioEmitirDialogComponent implements OnInit {
  private api = inject(EmisionHorarioApiService);
  private ref = inject(MatDialogRef<HorarioEmitirDialogComponent>);
  private data = inject<EmitirHorarioData>(MAT_DIALOG_DATA);

  periodo: 1 | 2 = this.data.periodo;
  tipo: TipoHoja = this.data.tipo;
  clave: string | null = this.data.id != null ? claveDe(this.data.id, this.data.nivel) : null;

  catalogos: CatalogosEmisionDTO | null = null;
  opciones: OpcionHoja[] = [];
  cargando = false;
  emitiendo = false;
  error: string | null = null;

  ngOnInit(): void {
    this.cargar();
  }

  get etiqueta(): string {
    return { CURSO: 'Curso', PROFESOR: 'Profesor', SALA: 'Sala' }[this.tipo];
  }

  get elegida(): OpcionHoja | undefined {
    return this.opciones.find((o) => o.clave === this.clave);
  }

  cargar(): void {
    const periodo = this.periodo;
    this.cargando = true;
    this.error = null;
    this.api.catalogos(periodo).subscribe({
      next: (c) => {
        if (periodo !== this.periodo) return; // se cambió de semestre mientras cargaba
        this.catalogos = c;
        this.cargando = false;
        this.armarOpciones();
      },
      error: (e: HttpErrorResponse) => {
        if (periodo !== this.periodo) return;
        this.catalogos = null;
        this.opciones = [];
        this.cargando = false;
        this.error = this.mensajeDe(e, 'No fue posible cargar los horarios del semestre.');
      },
    });
  }

  armarOpciones(): void {
    const c = this.catalogos;
    if (!c) return;
    this.opciones =
      this.tipo === 'CURSO'
        ? c.cursos.map((x) => ({
            clave: claveDe(x.id, x.nivel),
            id: x.id,
            nivel: x.nivel,
            texto: `${x.codigo_carrera} · ${x.plan} · Semestre ${x.nivel}`,
            clases: x.clases,
          }))
        : (this.tipo === 'PROFESOR' ? c.profesores : c.salas).map((x) => ({
            clave: claveDe(x.id, null),
            id: x.id,
            nivel: null,
            texto: x.nombre,
            clases: x.clases,
          }));
    if (!this.elegida) this.clave = null;
  }

  async emitir(): Promise<void> {
    const o = this.elegida;
    if (!o || this.emitiendo) return;
    this.emitiendo = true;
    this.error = null;
    try {
      const hoja = await firstValueFrom(this.api.hoja(this.periodo, this.tipo, o.id, o.nivel));
      // El generador del PDF y el logo se cargan solo al emitir
      const { crearHojaHorario, nombreArchivo } = await import('./hoja-horario.pdf');
      crearHojaHorario(hoja).save(nombreArchivo(hoja));
      this.ref.close();
    } catch (e) {
      this.error = this.mensajeDe(e, 'No fue posible emitir el horario.');
    } finally {
      this.emitiendo = false;
    }
  }

  private mensajeDe(e: unknown, porDefecto: string): string {
    const m = e instanceof HttpErrorResponse ? e.error?.message : null;
    return Array.isArray(m) ? m.join('. ') : m || porDefecto;
  }
}
