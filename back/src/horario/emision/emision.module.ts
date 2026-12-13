import { Module } from '@nestjs/common';
import { EmisionController } from './emision.controller';
import { EmisionService } from './emision.service';
import { PrismaModule } from '../../../prisma/prisma.module';
import { AuthModule } from '../../auth/auth.module';

@Module({
  imports: [PrismaModule, AuthModule],
  controllers: [EmisionController],
  providers: [EmisionService],
  exports: [EmisionService], // Útil para que Jeremy reutilice la emisión por profesor en OCU-F04
})
export class EmisionModule {}