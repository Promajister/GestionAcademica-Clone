import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { CargaDocenteService } from './carga-docente.service';
import { AsignarCargaDto } from './dto/create-carga.dto';
import { QueryCursosDto } from './dto/query-cursos.dto';
import { ImportarCargaDto } from './importacion/importar-carga.dto';
import { ImportarCargaService } from './importacion/importar-carga.service';
import { JwtCookieAuthGuard } from '../../auth/guards/jwt-cookie-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { CsrfGuard } from '../../auth/guards/csrf.guard';

// ADM-F03: asignación de profesores y carga a las asignaturas propias
@Controller('horario/carga-docente')
@UseGuards(JwtCookieAuthGuard, RolesGuard)
@Roles('jefatura', 'secretaria')
export class CargaDocenteController {
  constructor(
    private readonly cargaDocenteService: CargaDocenteService,
    private readonly importarCargaService: ImportarCargaService,
  ) {}

  // GET /api/horario/carga-docente/profesores
  @Get('profesores')
  getProfesores() {
    return this.cargaDocenteService.obtenerProfesoresParaAsignacion();
  }

  // GET /api/horario/carga-docente/cursos?semestre=2&year=2026
  @Get('cursos')
  getCursos(@Query() q: QueryCursosDto) {
    return this.cargaDocenteService.obtenerCursosConEstadoPendiente(
      q.semestre,
      q.year,
    );
  }

  // POST /api/horario/carga-docente/asignar
  @Post('asignar')
  @UseGuards(CsrfGuard)
  asignarCargas(@Body() dto: AsignarCargaDto) {
    return this.cargaDocenteService.asignarCarga(dto);
  }

  // POST /api/horario/carga-docente/importar   (multipart: file, year, periodo)
  // HU "Importar carga docente": registra los cursos y profesores de la planilla Excel.
  // Responde el resumen y las filas omitidas con su número y motivo.
  @Post('importar')
  @UseGuards(CsrfGuard)
  @UsePipes(new ValidationPipe({ transform: true, whitelist: true }))
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      fileFilter: (req, file, cb) => {
        const esXlsx =
          file.mimetype ===
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' ||
          file.originalname.toLowerCase().endsWith('.xlsx');
        if (!esXlsx) {
          return cb(new BadRequestException('Solo se permiten archivos .xlsx'), false);
        }
        cb(null, true);
      },
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  importarPlanilla(
    @UploadedFile() file: Express.Multer.File,
    @Body() dto: ImportarCargaDto,
  ) {
    if (!file) {
      throw new BadRequestException('Debe adjuntar la planilla .xlsx');
    }
    return this.importarCargaService.importar(
      file.buffer,
      dto.year,
      dto.periodo,
      dto.simular === 'true',
    );
  }

  // DELETE /api/horario/carga-docente/eliminar/:id_curso/:id_usuario
  @Delete('eliminar/:id_curso/:id_usuario')
  @UseGuards(CsrfGuard)
  eliminarCarga(
    @Param('id_curso', ParseIntPipe) id_curso: number,
    @Param('id_usuario', ParseIntPipe) id_usuario: number,
  ) {
    return this.cargaDocenteService.eliminarCarga(id_curso, id_usuario);
  }
}
