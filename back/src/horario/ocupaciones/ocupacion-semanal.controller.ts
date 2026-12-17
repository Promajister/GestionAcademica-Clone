import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { JwtCookieAuthGuard } from '../../auth/guards/jwt-cookie-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { OcupacionSemanalService } from './ocupacion-semanal.service';
import { QueryOcupacionSemanalDto } from './dto/query-ocupacion-semanal.dto';

// HOR-63 (OCU-F03): consulta de la ocupación de una sala en una semana
@Controller('horario/ocupaciones/semana')
@UseGuards(JwtCookieAuthGuard, RolesGuard)
@Roles('jefatura', 'secretaria')
export class OcupacionSemanalController {
  constructor(private readonly service: OcupacionSemanalService) {}

  // GET /api/horario/ocupaciones/semana?id_sala=1&periodo=2&fecha=2026-10-14
  @Get()
  consultar(@Query() q: QueryOcupacionSemanalDto) {
    return this.service.consultar(q);
  }
}
