import { Controller, Get, ParseIntPipe, Query, UseGuards } from '@nestjs/common';
import { EmisionService } from './emision.service';
import { JwtCookieAuthGuard } from '../../auth/guards/jwt-cookie-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';

@Controller('horario/emision')
@UseGuards(JwtCookieAuthGuard, RolesGuard)
@Roles('jefatura', 'secretaria')
export class EmisionController {
  constructor(private readonly emisionService: EmisionService) {}

  @Get('catalogos')
  getCatalogos(
    @Query('semestre', ParseIntPipe) semestre: number,
    @Query('year', ParseIntPipe) year: number,
  ) {
    return this.emisionService.obtenerCatalogos(semestre, year);
  }

  @Get()
  getHorarioInstitucional(
    @Query('semestre', ParseIntPipe) semestre: number,
    @Query('year', ParseIntPipe) year: number,
    @Query('tipo') tipo: 'SALA' | 'PROFESOR' | 'CURSO',
    @Query('id', ParseIntPipe) id: number,
  ) {
    return this.emisionService.obtenerHorarioInstitucional(semestre, year, tipo, id);
  }
}