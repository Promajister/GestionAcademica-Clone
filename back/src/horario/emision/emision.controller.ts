import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import { EmisionService } from './emision.service';
import { EmitirHorarioDto } from './dto/emision.dto';
import { PeriodoDto } from '../propuestas/dto/clases-periodo.dto';
import { JwtCookieAuthGuard } from '../../auth/guards/jwt-cookie-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';

@Controller('horario/emision')
@UseGuards(JwtCookieAuthGuard, RolesGuard)
@Roles('jefatura', 'secretaria')
export class EmisionController {
  constructor(private readonly emisionService: EmisionService) {}

  // GET /api/horario/emision/catalogos?periodo=
  @Get('catalogos')
  getCatalogos(@Query() dto: PeriodoDto) {
    return this.emisionService.obtenerCatalogos(dto);
  }

  // GET /api/horario/emision?periodo=&tipo=CURSO|PROFESOR|SALA&id=&nivel=
  @Get()
  getHoja(@Query() dto: EmitirHorarioDto) {
    return this.emisionService.obtenerHoja(dto);
  }
}
