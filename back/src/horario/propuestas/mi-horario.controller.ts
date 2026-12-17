import { Controller, Get, Query, Req, UseGuards } from '@nestjs/common';
import { JwtCookieAuthGuard } from '../../auth/guards/jwt-cookie-auth.guard';
import { JwtAccessPayload } from '../../auth/types/jwt-payload';
import { PropuestasService } from './propuestas.service';
import { PeriodoDto } from './dto/clases-periodo.dto';

// HOR-97: "Mi horario" del docente. Como en Mi disponibilidad, el id del usuario se toma
// siempre del JWT, así cada docente solo obtiene sus propias clases (CA2).
@Controller('horario/mi-horario')
@UseGuards(JwtCookieAuthGuard)
export class MiHorarioController {
  constructor(private readonly service: PropuestasService) {}

  // GET /api/horario/mi-horario?periodo=2
  @Get()
  obtener(@Req() req: { user: JwtAccessPayload }, @Query() q: PeriodoDto) {
    return this.service.miHorario(Number(req.user.sub), q);
  }
}
