import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { firstValueFrom, forkJoin } from 'rxjs';
import {
  CatalogosEmisionDTO,
  EmisionHorarioApiService,
  TipoHoja,
} from '../../services/emision-horario-api.service';

// Lo que ya está elegido en Grilla semanal al abrir el diálogo
export interface EmitirHorarioData {
  periodo: 1 | 2;
  tipo: TipoHoja;
  id: number | null; // plan, profesor o sala
}

interface OpcionHoja {
  id: number;
  texto: string;
  clases: number;
}

// Un semestre de la malla del plan elegido: una hoja del PDF
interface SemestreHoja {
  nivel: number;
  clases: number;
  elegido: boolean;
}

// HOR-100: "Emitir horario". Por curso se elige el plan y qué semestres imprimir (uno por hoja);
// también por profesor o por sala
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
    MatCheckboxModule,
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
  id: number | null = this.data.id;

  catalogos: CatalogosEmisionDTO | null = null;
  opciones: OpcionHoja[] = [];
  semestres: SemestreHoja[] = [];
  cargando = false;
  emitiendo = false;
  error: string | null = null;

  ngOnInit(): void {
    this.cargar();
  }

  get etiqueta(): string {
    return { CURSO: 'Plan de estudios', PROFESOR: 'Profesor', SALA: 'Sala' }[this.tipo];
  }

  get elegida(): OpcionHoja | undefined {
    return this.opciones.find((o) => o.id === this.id);
  }

  get semestresElegidos(): SemestreHoja[] {
    return this.semestres.filter((s) => s.elegido);
  }

  get todos(): boolean {
    return this.semestres.every((s) => s.elegido);
  }

  // Hojas que tendrá el PDF
  get hojas(): number {
    if (!this.elegida) return 0;
    return this.tipo === 'CURSO' ? this.semestresElegidos.length : 1;
  }

  elegirTodos(elegido: boolean): void {
    this.semestres.forEach((s) => (s.elegido = elegido));
  }

  // Semestres con clases del plan elegido; parten todos marcados, como la hoja del departamento
  armarSemestres(): void {
    this.semestres =
      this.tipo === 'CURSO' && this.catalogos
        ? this.catalogos.cursos
            .filter((c) => c.id === this.id)
            .map((c) => ({ nivel: c.nivel, clases: c.clases, elegido: true }))
        : [];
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
        this.semestres = [];
        this.cargando = false;
        this.error = this.mensajeDe(e, 'No fue posible cargar los horarios del semestre.');
      },
    });
  }

  // El id de un plan no es el de una sala o un profesor: al cambiar de tipo se parte sin elección
  cambiarTipo(): void {
    this.id = null;
    this.armarOpciones();
  }

  armarOpciones(): void {
    const c = this.catalogos;
    if (!c) return;
    this.opciones =
      this.tipo === 'CURSO'
        ? this.planesDe(c)
        : this.simples(this.tipo === 'PROFESOR' ? c.profesores : c.salas);
    if (!this.elegida) this.id = this.tipo === 'CURSO' ? (this.opciones[0]?.id ?? null) : null;
    this.armarSemestres();
  }

  private simples(xs: { id: number; nombre: string; clases: number }[]): OpcionHoja[] {
    return xs.map((x) => ({ id: x.id, texto: x.nombre, clases: x.clases }));
  }

  // Los planes con clases en el semestre del año, sin repetir
  private planesDe(c: CatalogosEmisionDTO): OpcionHoja[] {
    const planes = new Map<number, OpcionHoja>();
    for (const x of c.cursos) {
      const p = planes.get(x.id);
      if (p) p.clases += x.clases;
      else planes.set(x.id, { id: x.id, texto: `${x.codigo_carrera} · ${x.plan}`, clases: x.clases });
    }
    return [...planes.values()];
  }

  async emitir(): Promise<void> {
    const o = this.elegida;
    if (!o || !this.hojas || this.emitiendo) return;
    this.emitiendo = true;
    this.error = null;
    try {
      const niveles = this.tipo === 'CURSO' ? this.semestresElegidos.map((s) => s.nivel) : [null];
      const hojas = await firstValueFrom(
        forkJoin(niveles.map((n) => this.api.hoja(this.periodo, this.tipo, o.id, n))),
      );
      // El generador del PDF y el logo se cargan solo al emitir
      const { crearHojasHorario, nombreArchivo } = await import('./hoja-horario.pdf');
      crearHojasHorario(hojas).save(nombreArchivo(hojas));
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
