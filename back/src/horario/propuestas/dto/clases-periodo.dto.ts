import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional } from 'class-validator';
import { EstadoHorario } from '@prisma/client';

// Período del año en curso (1 = primer semestre, 2 = segundo)
export class PeriodoDto {
  @Type(() => Number)
  @IsInt()
  @IsIn([1, 2], { message: 'El período debe ser 1 (primer semestre) o 2 (segundo semestre)' })
  periodo!: number;
}

// Validación de cruces de un estado del horario (por defecto, la propuesta guardada)
export class ValidacionDto extends PeriodoDto {
  @IsOptional()
  @IsEnum(EstadoHorario)
  estado?: EstadoHorario;
}
