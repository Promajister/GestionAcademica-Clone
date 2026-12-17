import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { DiaSemana } from './horario-api.service';

// HOR-63: ocupación de una sala en una semana. Todas las fechas son texto YYYY-MM-DD

interface UsoBaseDTO {
  dia: DiaSemana;
  fecha: string;
  bloque_inicio: number;
  bloque_fin: number;
  hora_inicio: string;
  hora_fin: string;
}

export interface UsoClaseDTO extends UsoBaseDTO {
  tipo: 'CLASE';
  origen: 'INTERNA' | 'EXTERNA';
  id_curso: number;
  codigo: string;
  nombre: string;
  grupo: string;
  nivel: number;
  codigo_carrera: string | null;
  docentes: string[];
  // Clases propias: vigente o propuesta guardada. Externas: null
  estado: 'ACTIVO' | 'PROPUESTA' | 'BORRADOR' | null;
}

// Reserva de la sala (bloque protegido), de todas las semanas o de una sola fecha
export interface UsoReservaDTO extends UsoBaseDTO {
  tipo: 'RESERVA';
  nombre: string;
  semanal: boolean;
  // HOR-21: quién pidió la reserva de una sola fecha; null en las semanales
  responsable: string | null;
}

// Bloque protegido de una sola fecha que no es de sala: no la ocupa, solo se informa
export interface ActividadFechaDTO extends UsoBaseDTO {
  nombre: string;
  alcance: string;
  codigo_carrera: string | null;
  semestre: number | null;
  contrato: string | null;
  docente: string | null;
}

// Ocupación de una fecha. HOR-102 agregará aquí el motivo y el responsable
export interface UsoPuntualDTO extends UsoBaseDTO {
  tipo: 'PUNTUAL';
}

export type UsoSalaDTO = UsoClaseDTO | UsoReservaDTO | UsoPuntualDTO;

export interface SemanaDTO {
  numero: number;
  lunes: string;
  viernes: string;
}

export interface OcupacionSemanalDTO {
  year: number;
  periodo: 1 | 2;
  semestre: { inicio: string; fin: string };
  sala: { id_sala: number; nombre: string; tipo: 'CLASES' | 'REUNIONES'; capacidad: number };
  semanas: SemanaDTO[];
  // anterior y siguiente: lunes de la semana vecina, o null en los límites del semestre
  semana: SemanaDTO & { anterior: string | null; siguiente: string | null };
  dias: { dia: DiaSemana; fecha: string; en_semestre: boolean }[];
  usos: UsoSalaDTO[];
  // Actividades de una sola fecha de esa semana (universidad, carrera, docentes...)
  actividades: ActividadFechaDTO[];
  // Ocupaciones del sábado o domingo, que no caben en la grilla
  fin_de_semana: (Omit<UsoPuntualDTO, 'dia'> & { dia: 'SABADO' | 'DOMINGO' })[];
}

@Injectable({ providedIn: 'root' })
export class OcupacionSemanalApiService {
  private http = inject(HttpClient);

  // fecha: cualquier día de la semana. Sin fecha: la semana actual o la más cercana del semestre
  consultar(idSala: number, periodo: 1 | 2, fecha?: string | null): Observable<OcupacionSemanalDTO> {
    let params = new HttpParams().set('id_sala', idSala).set('periodo', periodo);
    if (fecha) params = params.set('fecha', fecha);
    return this.http.get<OcupacionSemanalDTO>(`${environment.apiUrl}/horario/ocupaciones/semana`, {
      params,
    });
  }
}
