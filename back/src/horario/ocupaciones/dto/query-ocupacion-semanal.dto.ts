import {
  IsInt,
  IsISO8601,
  IsOptional,
  IsPositive,
  Matches,
} from 'class-validator';
import { PeriodoDto } from '../../propuestas/dto/clases-periodo.dto';

// HOR-106: sala, semestre (periodo 1 o 2 del año en curso) y semana que se consulta
export class QueryOcupacionSemanalDto extends PeriodoDto {
  @IsInt({ message: 'id_sala debe ser el identificador de una sala' })
  @IsPositive({ message: 'id_sala debe ser el identificador de una sala' })
  id_sala!: number;

  // Cualquier fecha de la semana. Si se omite: la semana de hoy o, fuera del semestre, la más cercana
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: 'fecha debe tener formato YYYY-MM-DD',
  })
  @IsISO8601({ strict: true }, { message: 'fecha no es una fecha válida' })
  fecha?: string;
}
