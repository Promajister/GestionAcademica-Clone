import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { PlanPeriodoDto } from './plan-periodo.dto';
import { DIAS_GENERACION } from '../generador';
import type { DiaGeneracion } from '../generador';

// GEN-F02: mover una sesión del borrador (los bloques seguidos de un curso en un día)
// a otro día y bloque, o cambiarle la sala
export class MoverSesionDto extends PlanPeriodoDto {
  @Type(() => Number)
  @IsInt()
  id_curso!: number;

  // Dónde está hoy la sesión: día y su primer bloque
  @IsIn(DIAS_GENERACION as readonly string[])
  desde_dia!: DiaGeneracion;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  desde_bloque!: number;

  // A dónde va: día y primer bloque
  @IsIn(DIAS_GENERACION as readonly string[])
  hacia_dia!: DiaGeneracion;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
  hacia_bloque!: number;

  // Si se omite, la sesión se queda en su sala
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  hacia_sala?: number;

  // Qué horario se mueve: el borrador (por defecto, pantalla Propuesta) o la propuesta
  // guardada (arrastre desde Grilla semanal, sin pasar por "Editar")
  @IsOptional()
  @IsIn(['BORRADOR', 'PROPUESTA'])
  estado?: 'BORRADOR' | 'PROPUESTA';
}
