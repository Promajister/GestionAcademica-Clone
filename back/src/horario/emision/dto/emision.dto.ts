import { Type } from 'class-transformer';
import { IsIn, IsInt, IsPositive, Max, Min, ValidateIf } from 'class-validator';
import { PeriodoDto } from '../../propuestas/dto/clases-periodo.dto';

export const TIPOS_HOJA = ['CURSO', 'PROFESOR', 'SALA'] as const;
export type TipoHoja = (typeof TIPOS_HOJA)[number];

// Hoja a emitir. CURSO es un semestre de un plan (ej. Pedagogía, Plan 2025, 2° semestre), como
// en la hoja del departamento: `id` es el plan y `nivel` el semestre de la malla.
export class EmitirHorarioDto extends PeriodoDto {
  @IsIn(TIPOS_HOJA, { message: 'El tipo debe ser CURSO, PROFESOR o SALA' })
  tipo!: TipoHoja;

  // id_plan, id_usuario o id_sala, según el tipo
  @Type(() => Number)
  @IsInt()
  @IsPositive()
  id!: number;

  @ValidateIf((o: EmitirHorarioDto) => o.tipo === 'CURSO')
  @Type(() => Number)
  @IsInt({ message: 'Para emitir por curso se indica el semestre de la malla' })
  @Min(1)
  @Max(12)
  nivel?: number;
}
