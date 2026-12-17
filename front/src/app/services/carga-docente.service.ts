import { Injectable } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

// Interfaces basadas en lo que devuelve el backend
export interface ProfesorAsignable {
  id_usuario: number;
  nombre: string;
  contrato: string;
  total_horas_asignadas: number;
}

export interface AsignarCargaPayload {
  id_curso: number;
  profesores: { id_usuario: number; cantidad_horas: number }[];
}

// HU "Importar carga docente": resultado de importar la planilla Excel
export interface ResultadoImportacionCarga {
  year: number;
  periodo: number;
  filas_leidas: number;
  cursos_creados: number;
  cursos_actualizados: number;
  cargas_creadas: number;
  cargas_actualizadas: number;
  // Revisión previa: nada se guardó
  simulacion: boolean;
  // Cursos de semestres que no se dictan en el período elegido
  fuera_de_periodo: number;
  // Cursos que ya tenían otro docente, que se mantiene
  otro_docente: { fila: number; curso: string; docente: string; anteriores: string[] }[];
  asignaturas_faltantes: { codigo: string; nombre: string }[];
  sin_docente: { fila: number; curso: string }[];
  // Filas que no se importaron: número de fila en Excel y motivo
  omitidas: { fila: number; curso: string | null; motivo: string }[];
}

@Injectable({
  providedIn: 'root'
})
export class CargaDocenteService {
  private apiUrl = `${environment.apiUrl}/horario/carga-docente`;

  constructor(private http: HttpClient) {}

  // POST y DELETE exigen CsrfGuard: mismo token que guarda AuthService al iniciar sesión
  private csrfHeaders(): HttpHeaders {
    return new HttpHeaders({
      'X-CSRF-Token': localStorage.getItem('app.token') ?? '',
    });
  }

  obtenerProfesores(): Observable<ProfesorAsignable[]> {
    return this.http.get<ProfesorAsignable[]>(`${this.apiUrl}/profesores`);
  }

  // Sin semestre devuelve los cursos de todos los niveles (cada uno con su malla y plan)
  obtenerCursos(semestre: number | null, year: number): Observable<any[]> {
    const nivel = semestre != null ? `semestre=${semestre}&` : '';
    return this.http.get<any[]>(`${this.apiUrl}/cursos?${nivel}year=${year}`);
  }

  asignarCarga(payload: AsignarCargaPayload): Observable<any> {
    return this.http.post(`${this.apiUrl}/asignar`, payload, {
      headers: this.csrfHeaders(),
    });
  }

  // Sube la planilla .xlsx con el año y el período (la planilla no los trae)
  importarPlanilla(
    archivo: File,
    year: number,
    periodo: number,
    simular = false,
  ): Observable<ResultadoImportacionCarga> {
    const form = new FormData();
    form.append('file', archivo);
    form.append('year', String(year));
    form.append('periodo', String(periodo));
    form.append('simular', String(simular));
    return this.http.post<ResultadoImportacionCarga>(`${this.apiUrl}/importar`, form, {
      headers: this.csrfHeaders(),
    });
  }

  eliminarCarga(id_curso: number, id_usuario: number): Observable<any> {
    return this.http.delete(`${this.apiUrl}/eliminar/${id_curso}/${id_usuario}`, {
      headers: this.csrfHeaders(),
    });
  }
}
