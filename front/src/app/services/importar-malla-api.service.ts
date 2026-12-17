import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export interface AsignaturaImportadaDTO {
  fila: number;
  codigo: string;
  nombre: string;
  semestre: number;
  horas: string;
  propia: boolean;
}

export interface ResultadoImportacionMallaDTO {
  simulacion: boolean; // revisión previa: nada se guardó
  carrera: { codigo: string; nombre: string };
  carrera_planilla: string | null;
  carrera_dudosa: boolean;
  plan: { year: number; version: string; nuevo: boolean };
  nuevas: AsignaturaImportadaDTO[];
  agregadas: AsignaturaImportadaDTO[];
  ya_registradas: number;
  diferentes: { fila: number; codigo: string; detalle: string }[];
  omitidas: { fila: number; texto: string; motivo: string }[];
}

// Importar asignaturas desde la planilla "Plan de Estudio" (malla)
@Injectable({ providedIn: 'root' })
export class ImportarMallaApiService {
  private http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/horario/asignaturas/importar`;

  importar(archivo: File, codigo_carrera: string, simular: boolean): Observable<ResultadoImportacionMallaDTO> {
    const form = new FormData();
    form.append('file', archivo);
    form.append('codigo_carrera', codigo_carrera);
    form.append('simular', String(simular));
    return this.http.post<ResultadoImportacionMallaDTO>(this.baseUrl, form, {
      headers: new HttpHeaders({ 'X-CSRF-Token': localStorage.getItem('app.token') ?? '' }),
    });
  }

  // Con un plan, la planilla trae sus asignaturas; sin él, viene vacía
  plantilla(id_plan: number | null): Observable<Blob> {
    const params = id_plan ? new HttpParams().set('id_plan', id_plan) : undefined;
    return this.http.get(`${this.baseUrl}/plantilla`, { params, responseType: 'blob' });
  }
}
