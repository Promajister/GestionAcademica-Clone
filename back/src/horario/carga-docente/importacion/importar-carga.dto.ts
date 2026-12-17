import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';

// Año y período de la planilla (la planilla no los trae). Llegan como texto en el
// formulario multipart, por eso el @Type.
export class ImportarCargaDto {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
  year!: number;

  // 1 = primer semestre, 2 = segundo semestre
  @Type(() => Number)
  @IsIn([1, 2])
  periodo!: number;

  // 'true': revisa la planilla y responde el resultado sin guardar nada
  @IsOptional()
  @IsIn(['true', 'false'])
  simular?: string;
}
