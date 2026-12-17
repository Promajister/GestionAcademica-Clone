import { Module } from '@nestjs/common';
import { EmisionController } from './emision.controller';
import { EmisionService } from './emision.service';
import { BloquesProtegidosModule } from '../bloques-protegidos/bloques-protegidos.module';
import { PropuestasModule } from '../propuestas/propuestas.module';

@Module({
  imports: [PropuestasModule, BloquesProtegidosModule],
  controllers: [EmisionController],
  providers: [EmisionService],
})
export class EmisionModule {}
