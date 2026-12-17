import { Module } from '@nestjs/common';
import { OcupacionesService } from './ocupaciones.service';
import { OcupacionesController } from './ocupaciones.controller';
import { OcupacionSemanalController } from './ocupacion-semanal.controller';
import { OcupacionSemanalService } from './ocupacion-semanal.service';
import { PropuestasModule } from '../propuestas/propuestas.module';
import { PrismaModule } from 'prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';

@Module({
  imports: [PrismaModule, AuthModule, PropuestasModule],
  controllers: [OcupacionesController, OcupacionSemanalController],
  providers: [OcupacionesService, OcupacionSemanalService],
})
export class OcupacionesModule {}
