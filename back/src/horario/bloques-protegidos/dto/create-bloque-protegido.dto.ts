import { Transform } from 'class-transformer';
import {
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  MaxLength,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { AlcanceBloqueProtegido, TipoContrato } from '@prisma/client';
import { trim } from '../../common/trim.transform';

export class CreateBloqueProtegidoDto {
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'El nombre del bloque protegido es obligatorio' })
  @MaxLength(40, {
    message: 'El nombre del bloque protegido admite hasta 40 caracteres',
  })
  nombre!: string;

  @IsEnum(AlcanceBloqueProtegido, {
    message:
      'El alcance debe ser UNIVERSIDAD, FACULTAD, CARRERA, ESTUDIANTES, PRACTICA_PREPRACTICA, ACADEMICOS, ACADEMICO_INDIVIDUAL o SALA',
  })
  alcance!: AlcanceBloqueProtegido;

  @IsOptional()
  @IsArray({ message: 'dias debe ser una lista de días' })
  @IsString({ each: true })
  dias?: string[];

  @IsOptional()
  @IsString()
  dia?: string;

  // Solo una fecha (YYYY-MM-DD, de lunes a viernes): no se indican días, se deducen de ella.
  // Sin fecha, el bloque se repite todas las semanas. Al editar, null lo vuelve semanal
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'La fecha debe tener formato YYYY-MM-DD',
  })
  fecha?: string | null;

  @IsInt({ message: 'bloque_inicio debe ser un número entero' })
  @Min(1, { message: 'El bloque de inicio debe ser entre 1 y 12' })
  @Max(12, { message: 'El bloque de inicio debe ser entre 1 y 12' })
  bloque_inicio!: number;

  @IsInt({ message: 'bloque_fin debe ser un número entero' })
  @Min(1, { message: 'El bloque de fin debe ser entre 1 y 12' })
  @Max(12, { message: 'El bloque de fin debe ser entre 1 y 12' })
  bloque_fin!: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  codigo_carrera?: string;

  @IsOptional()
  @IsInt({ message: 'semestre debe ser un número entero' })
  @Min(1)
  semestre?: number;

  @IsOptional()
  @IsEnum(TipoContrato, { message: 'El contrato debe ser PLANTA o HORAS' })
  contrato?: TipoContrato;

  @IsOptional()
  @IsInt({ message: 'id_usuario debe ser un número entero' })
  id_usuario?: number;

  // Alcance SALA: sala que se reserva
  @IsOptional()
  @IsInt({ message: 'id_sala debe ser un número entero' })
  id_sala?: number;

  // HOR-21: quién pide la reserva. Obligatorio en una reserva de sala de una sola fecha
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80, { message: 'El responsable admite hasta 80 caracteres' })
  responsable?: string;
}
