import { IsEnum, IsIn, IsInt, IsOptional, IsString } from 'class-validator';
import { Type } from 'class-transformer';
import { AlcanceBloqueProtegido } from '@prisma/client';

export class QueryBloqueProtegidoDto {
  @IsOptional()
  @IsEnum(AlcanceBloqueProtegido)
  alcance?: AlcanceBloqueProtegido;

  // SEMANAL: los que se repiten cada semana. FECHA: los de una sola fecha. Sin tipo: todos
  @IsOptional()
  @IsIn(['SEMANAL', 'FECHA'], { message: 'tipo debe ser SEMANAL o FECHA' })
  tipo?: 'SEMANAL' | 'FECHA';

  @IsOptional()
  @IsString()
  dia?: string;

  @IsOptional()
  @IsString()
  codigo_carrera?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  semestre?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  id_usuario?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  id_sala?: number;
}
