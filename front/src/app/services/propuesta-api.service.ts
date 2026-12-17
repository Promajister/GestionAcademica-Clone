import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

// Lectura de las clases del período para Grilla semanal (vistas por nivel, sala, docente y
// salas libres) y la columna "Horario asignado" de Asignaturas, más la validación de cruces
// (GEN-F03/F04). La generación de la propuesta está en HorarioApiService (página Propuesta).

export type OrigenActividad = 'INTERNA' | 'EXTERNA';

// De qué horario viene una clase propia: el vigente o la propuesta guardada
export type EstadoActividad = 'ACTIVO' | 'PROPUESTA' | 'BORRADOR';

export interface ActividadDTO {
  id: string;
  origen: OrigenActividad;
  id_curso: number;
  codigo: string;
  nombre: string;
  grupo: string;
  nivel: number;
  id_plan: number | null;
  codigo_carrera: string | null;
  id_dia: number;
  dia: string;
  bloque_inicio: number;
  bloque_fin: number;
  id_sala: number | null;
  sala: string | null;
  sala_externa: string | null;
  docentes: { id_usuario: number; nombre: string }[];
  // Clases propias: ACTIVO (vigente) o PROPUESTA (guardada, aún no vigente). Externas: null
  estado: EstadoActividad | null;
}

export interface SalaPropuestaDTO {
  id_sala: number;
  nombre: string;
  tipo: 'CLASES' | 'REUNIONES';
  capacidad: number;
}

export interface ActividadCruceDTO {
  id: string;
  codigo: string;
  grupo: string;
  nombre: string;
  origen: OrigenActividad;
  sala: string | null;
}

export interface CruceSalaDTO {
  id_sala: number;
  sala: string;
  id_dia: number;
  dia: string;
  bloque_inicio: number;
  bloque_fin: number;
  actividades: ActividadCruceDTO[];
  mensaje: string;
}

export interface CruceDocenteDTO {
  id_usuario: number;
  docente: string;
  id_dia: number;
  dia: string;
  bloque_inicio: number;
  bloque_fin: number;
  actividades: ActividadCruceDTO[];
  mensaje: string;
}

// Clase que quedó dentro de un bloque protegido que alcanza a sus estudiantes o docentes
export interface CruceProtegidoDTO {
  protegido: string;
  id_dia: number;
  dia: string;
  bloque_inicio: number;
  bloque_fin: number;
  actividades: ActividadCruceDTO[];
  mensaje: string;
}

export interface ValidacionDTO {
  cruces_sala: CruceSalaDTO[];
  cruces_docente: CruceDocenteDTO[];
  cruces_protegido: CruceProtegidoDTO[];
  sin_cruces: boolean;
}

// Clases del período: por plan, el horario vigente si existe; si no, la propuesta guardada
export interface HorarioPeriodoDTO {
  year: number;
  periodo: number;
  // ACTIVO, PROPUESTA, MIXTO (unos planes vigentes y otros en propuesta) o null si no hay clases propias
  mostrando: 'ACTIVO' | 'PROPUESTA' | 'MIXTO' | null;
  salas: SalaPropuestaDTO[];
  actividades: ActividadDTO[];
  validacion: ValidacionDTO;
}

// HOR-97: una clase del horario del docente que inició sesión
export interface ClaseDocenteDTO {
  id_curso: number;
  codigo: string;
  nombre: string;
  grupo: string;
  nivel: number;
  codigo_carrera: string | null;
  id_dia: number;
  dia: string;
  bloque_inicio: number;
  bloque_fin: number;
  hora_inicio: string;
  hora_fin: string;
  sala: string | null;
  estado: EstadoActividad | null;
}

// HOR-97: "Mi horario". Solo el horario guardado (vigente o propuesta guardada), nunca el borrador
export interface MiHorarioDTO {
  year: number;
  periodo: number;
  docente: { id_usuario: number; nombre: string };
  mostrando: 'ACTIVO' | 'PROPUESTA' | 'MIXTO' | null;
  // Hay horario guardado en el período, aunque el docente no tenga clases en él
  horario_guardado: boolean;
  clases: ClaseDocenteDTO[];
}

@Injectable({ providedIn: 'root' })
export class PropuestaApiService {
  private http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/horario/propuestas`;

  // Período: 1 = primer semestre (niveles impares), 2 = segundo (niveles pares). Año en curso.
  clases(periodo: number): Observable<HorarioPeriodoDTO> {
    return this.http.get<HorarioPeriodoDTO>(`${this.baseUrl}/clases`, {
      params: new HttpParams().set('periodo', String(periodo)),
    });
  }

  // HOR-97: horario del docente que inició sesión en el período (año en curso)
  miHorario(periodo: number): Observable<MiHorarioDTO> {
    return this.http.get<MiHorarioDTO>(`${environment.apiUrl}/horario/mi-horario`, {
      params: new HttpParams().set('periodo', String(periodo)),
    });
  }

  // GEN-F03/F04: cruces de un estado del horario (por defecto la propuesta guardada)
  validacion(
    periodo: number,
    estado?: EstadoActividad,
  ): Observable<ValidacionDTO & { year: number; periodo: number; estado: EstadoActividad }> {
    let params = new HttpParams().set('periodo', String(periodo));
    if (estado) params = params.set('estado', estado);
    return this.http.get<ValidacionDTO & { year: number; periodo: number; estado: EstadoActividad }>(
      `${this.baseUrl}/validacion`,
      { params },
    );
  }
}
