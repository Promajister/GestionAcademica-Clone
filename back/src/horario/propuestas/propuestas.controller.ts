import {
  Body,
  Controller,
  Delete,
  Get,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { PropuestasService } from './propuestas.service';
import { PlanPeriodoDto } from './dto/plan-periodo.dto';
import { PeriodoDto, ValidacionDto } from './dto/clases-periodo.dto';
import { MoverSesionDto } from './dto/mover-sesion.dto';
import { JwtCookieAuthGuard } from '../../auth/guards/jwt-cookie-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CsrfGuard } from '../../auth/guards/csrf.guard';

// HU "Generar propuesta de horario": generar (borrador), guardar (propuesta) y descartar.
// GEN-F02: editar la propuesta guardada y mover sesiones del borrador a mano.
@Controller('horario/propuestas')
@UseGuards(JwtCookieAuthGuard, RolesGuard)
@Roles('jefatura', 'secretaria')
export class PropuestasController {
  constructor(private readonly service: PropuestasService) {}

  // GET /api/horario/propuestas?id_plan=2&periodo=2
  @Get()
  obtener(@Query() q: PlanPeriodoDto) {
    return this.service.obtener(q);
  }

  // GET /api/horario/propuestas/clases?periodo=2
  // Clases del período para Grilla semanal y Asignaturas (vigente o propuesta guardada)
  @Get('clases')
  clases(@Query() q: PeriodoDto) {
    return this.service.clases(q);
  }

  // GET /api/horario/propuestas/validacion?periodo=2&estado=PROPUESTA
  // GEN-F03/F04: cruces de sala, docente y bloques protegidos
  @Get('validacion')
  validacion(@Query() q: ValidacionDto) {
    return this.service.validacion(q);
  }

  // POST /api/horario/propuestas/generar  { id_plan, periodo }
  @Post('generar')
  @UseGuards(CsrfGuard)
  generar(@Body() dto: PlanPeriodoDto) {
    return this.service.generar(dto);
  }

  // POST /api/horario/propuestas/guardar  { id_plan, periodo }
  @Post('guardar')
  @UseGuards(CsrfGuard)
  guardar(@Body() dto: PlanPeriodoDto) {
    return this.service.guardar(dto);
  }

  // POST /api/horario/propuestas/editar  { id_plan, periodo }
  // Copia la propuesta guardada a un borrador para moverla
  @Post('editar')
  @UseGuards(CsrfGuard)
  editar(@Body() dto: PlanPeriodoDto) {
    return this.service.editar(dto);
  }

  // PATCH /api/horario/propuestas/mover
  // { id_plan, periodo, id_curso, desde_dia, desde_bloque, hacia_dia, hacia_bloque, hacia_sala? }
  @Patch('mover')
  @UseGuards(CsrfGuard)
  mover(@Body() dto: MoverSesionDto) {
    return this.service.mover(dto);
  }

  // DELETE /api/horario/propuestas?id_plan=2&periodo=2
  @Delete()
  @UseGuards(CsrfGuard)
  descartar(@Query() q: PlanPeriodoDto) {
    return this.service.descartar(q);
  }
}
