import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsPositive,
  IsString,
} from 'class-validator';

// La planilla trae el año y la versión del plan, pero no el código de la carrera
export class ImportarMallaDto {
  @IsString()
  @IsNotEmpty({ message: 'Elige la carrera de la malla' })
  codigo_carrera!: string;

  // 'true': revisa la planilla y responde el resultado sin guardar nada
  @IsOptional()
  @IsIn(['true', 'false'])
  simular?: string;
}

export class PlantillaMallaDto {
  // Con un plan, la plantilla viene con sus asignaturas; sin él, vacía
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  id_plan?: number;
}
