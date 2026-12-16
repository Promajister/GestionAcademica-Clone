import { Module } from '@nestjs/common';
import { CargaDocenteController } from './carga-docente.controller';
import { CargaDocenteService } from './carga-docente.service';
import { ImportarCargaService } from './importacion/importar-carga.service';

@Module({
  controllers: [CargaDocenteController],
  providers: [CargaDocenteService, ImportarCargaService],
})
export class CargaDocenteModule {}
