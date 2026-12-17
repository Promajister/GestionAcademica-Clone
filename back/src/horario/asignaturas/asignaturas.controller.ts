import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import type { Response } from 'express';
import { CsrfGuard } from '../../auth/guards/csrf.guard';
import { ImportarMallaDto, PlantillaMallaDto } from './importacion/importar-malla.dto';
import { ImportarMallaService } from './importacion/importar-malla.service';
import { AsignaturasService } from './asignaturas.service';
import { CreateAsignaturaDto } from './dto/create-asignatura.dto';
import { UpdateAsignaturaDto } from './dto/update-asignatura.dto';
import { QueryAsignaturaDto } from './dto/query-asignatura.dto';
import { JwtCookieAuthGuard } from '../../auth/guards/jwt-cookie-auth.guard';
import { RolesGuard } from '../../auth/guards/roles.guard';
import { Roles } from '../../auth/decorators/roles.decorator';
import { BloquesService } from '../bloques/bloques.service';
import { CreateBloquesExternosDto } from '../bloques/dto/bloque-externo.dto';

// Sin @Roles por ahora: los perfiles del módulo Horario se definen en ADM-F04
@Controller('horario/asignaturas')
@UseGuards(JwtCookieAuthGuard, RolesGuard)
@Roles('jefatura', 'secretaria')
export class AsignaturasController {
  constructor(
    private readonly service: AsignaturasService,
    private readonly bloques: BloquesService,
    private readonly importarMalla: ImportarMallaService,
  ) {}

  // ---------- Importar asignaturas desde la planilla "Plan de Estudio" ----------
  // POST /api/horario/asignaturas/importar   (multipart: file, codigo_carrera, simular)
  @Post('importar')
  @UseGuards(CsrfGuard)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      fileFilter: (req, file, cb) =>
        file.originalname.toLowerCase().endsWith('.xlsx')
          ? cb(null, true)
          : cb(new BadRequestException('Solo se permiten archivos .xlsx'), false),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  importar(@UploadedFile() file: Express.Multer.File, @Body() dto: ImportarMallaDto) {
    if (!file) throw new BadRequestException('Debe adjuntar la planilla .xlsx');
    return this.importarMalla.importar(file.buffer, dto.codigo_carrera, dto.simular === 'true');
  }

  // GET /api/horario/asignaturas/importar/plantilla?id_plan=
  @Get('importar/plantilla')
  async plantilla(@Query() q: PlantillaMallaDto, @Res() res: Response) {
    const { nombre, archivo } = await this.importarMalla.plantilla(q.id_plan);
    // Directo con `res`: el DateFormatInterceptor global convierte a JSON lo que se retorna
    res
      .type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .attachment(nombre)
      .send(archivo);
  }

  @Post()
  @UseGuards(CsrfGuard)
  create(@Body() dto: CreateAsignaturaDto) {
    return this.service.create(dto);
  }

  @Get()
  findAll(@Query() q: QueryAsignaturaDto) {
    return this.service.findAll(q);
  }

  @Get(':codigo')
  findOne(@Param('codigo') codigo: string) {
    return this.service.findOne(codigo);
  }

  @Patch(':codigo')
  @UseGuards(CsrfGuard)
  update(@Param('codigo') codigo: string, @Body() dto: UpdateAsignaturaDto) {
    return this.service.update(codigo, dto);
  }

  @Delete(':codigo')
  @UseGuards(CsrfGuard)
  remove(@Param('codigo') codigo: string) {
    return this.service.remove(codigo);
  }

  // ---------- Bloques de asignaturas EXTERNAS (ADM-F02-T3) ----------
  @Post(':codigo/bloques-externos')
  @UseGuards(CsrfGuard)
  agregarBloquesExternos(
    @Param('codigo') codigo: string,
    @Body() dto: CreateBloquesExternosDto,
  ) {
    return this.bloques.agregarExternos(codigo, dto.bloques);
  }

  @Delete(':codigo/bloques-externos/:idBloque')
  @UseGuards(CsrfGuard)
  eliminarBloqueExterno(
    @Param('codigo') codigo: string,
    @Param('idBloque', ParseIntPipe) idBloque: number,
  ) {
    return this.bloques.eliminarExterno(codigo, idBloque);
  }
}
