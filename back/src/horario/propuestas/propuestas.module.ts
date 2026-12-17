import { Module } from '@nestjs/common';
import { PropuestasController } from './propuestas.controller';
import { MiHorarioController } from './mi-horario.controller';
import { PropuestasService } from './propuestas.service';

@Module({
  controllers: [PropuestasController, MiHorarioController],
  providers: [PropuestasService],
})
export class PropuestasModule {}
