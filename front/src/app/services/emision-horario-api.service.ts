import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

// OCU-F01 (HOR-20): hoja de horario institucional por curso, profesor o sala.
// CURSO es un semestre de un plan, como en la hoja del departamento (ej. Pedagogía, 2° semestre)
export type TipoHoja = 'CURSO' | 'PROFESOR' | 'SALA';

export interface CatalogosEmisionDTO {
  year: number;
  periodo: number;
  cursos: {
    id: number; // id_plan
    nivel: number;
    codigo_carrera: string;
    carrera: string;
    plan: string;
    clases: number;
  }[];
  profesores: { id: number; nombre: string; clases: number }[];
  salas: { id: number; nombre: string; clases: number }[];
}

export interface ClaseHojaDTO {
  dia: string;
  bloque_inicio: number;
  bloque_fin: number;
  codigo: string;
  nombre: string;
  grupo: string;
  nivel: number;
  codigo_carrera: string | null;
  sala: string | null;
  docentes: string[];
  externa: boolean;
}

export interface ProtegidoHojaDTO {
  nombre: string;
  dia: string;
  bloque_inicio: number;
  bloque_fin: number;
  practica: boolean;
}

export interface HojaHorarioDTO {
  year: number;
  periodo: number;
  tipo: TipoHoja;
  titulo: string;
  plan: string | null;
  nivel: number | null;
  // Horario vigente, propuesta guardada, o ambos; null si no hay clases propias
  estado: 'ACTIVO' | 'PROPUESTA' | 'MIXTO' | null;
  filas: {
    bloque_inicio: number;
    bloque_fin: number;
    hora_inicio: string;
    hora_fin: string;
    jornada: 'MANANA' | 'TARDE';
  }[];
  clases: ClaseHojaDTO[];
  protegidos: ProtegidoHojaDTO[];
}

@Injectable({ providedIn: 'root' })
export class EmisionHorarioApiService {
  private http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/horario/emision`;

  catalogos(periodo: number): Observable<CatalogosEmisionDTO> {
    return this.http.get<CatalogosEmisionDTO>(`${this.baseUrl}/catalogos`, {
      params: new HttpParams().set('periodo', periodo),
    });
  }

  hoja(periodo: number, tipo: TipoHoja, id: number, nivel: number | null): Observable<HojaHorarioDTO> {
    let params = new HttpParams().set('periodo', periodo).set('tipo', tipo).set('id', id);
    if (nivel != null) params = params.set('nivel', nivel);
    return this.http.get<HojaHorarioDTO>(this.baseUrl, { params });
  }
}
