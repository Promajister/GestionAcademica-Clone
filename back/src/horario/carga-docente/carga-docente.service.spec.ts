import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CargaDocenteService } from './carga-docente.service';
import { PrismaService } from '../../../prisma/prisma.service';

describe('CargaDocenteService', () => {
  let service: CargaDocenteService;

  const prismaMock = {
    curso: { findUnique: jest.fn() },
    profesor: { findMany: jest.fn() },
    cargaDocente: {
      deleteMany: jest.fn(),
      createMany: jest.fn(),
      findFirst: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  const cursoPropio = { id_curso: 1, asignatura: { origen: 'INTERNA' } };

  beforeEach(async () => {
    jest.resetAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CargaDocenteService,
        { provide: PrismaService, useValue: prismaMock },
      ],
    }).compile();

    service = module.get<CargaDocenteService>(CargaDocenteService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('rechaza un curso que no existe', async () => {
    prismaMock.curso.findUnique.mockResolvedValue(null);

    await expect(
      service.asignarCarga({ id_curso: 99, profesores: [] }),
    ).rejects.toThrow(NotFoundException);
  });

  it('rechaza asignar carga a una asignatura externa', async () => {
    prismaMock.curso.findUnique.mockResolvedValue({
      id_curso: 1,
      asignatura: { origen: 'EXTERNA' },
    });

    await expect(
      service.asignarCarga({ id_curso: 1, profesores: [] }),
    ).rejects.toThrow(BadRequestException);
  });

  it('CA4: rechaza profesores inactivos o no registrados', async () => {
    prismaMock.curso.findUnique.mockResolvedValue(cursoPropio);
    prismaMock.profesor.findMany.mockResolvedValue([{ id_usuario: 5 }]);

    await expect(
      service.asignarCarga({
        id_curso: 1,
        profesores: [
          { id_usuario: 5, cantidad_horas: 2 },
          { id_usuario: 6, cantidad_horas: 2 },
        ],
      }),
    ).rejects.toThrow(BadRequestException);
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('CA1: reemplaza la carga del curso en una transacción', async () => {
    prismaMock.curso.findUnique.mockResolvedValue(cursoPropio);
    prismaMock.profesor.findMany.mockResolvedValue([
      { id_usuario: 5 },
      { id_usuario: 6 },
    ]);
    prismaMock.$transaction.mockResolvedValue([{ count: 0 }, { count: 2 }]);

    await service.asignarCarga({
      id_curso: 1,
      profesores: [
        { id_usuario: 5, cantidad_horas: 2 },
        { id_usuario: 6, cantidad_horas: 4 },
      ],
    });

    expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    expect(prismaMock.cargaDocente.createMany).toHaveBeenCalledWith({
      data: [
        { id_curso: 1, id_usuario: 5, cantidad_horas: 2 },
        { id_curso: 1, id_usuario: 6, cantidad_horas: 4 },
      ],
    });
  });

  // Asignatura con 4 hrs de cátedra y 2 de taller: cada curso se limita a las horas de su tipo
  describe('límite de horas del curso', () => {
    const asignatura = {
      origen: 'INTERNA',
      catedraSemanal: 4,
      tallerSemanal: 2,
      labSemanal: 0,
    };
    const asignar = (tipo: string, ...horas: number[]) => {
      prismaMock.curso.findUnique.mockResolvedValue({
        id_curso: 1,
        tipo,
        asignatura,
      });
      prismaMock.profesor.findMany.mockResolvedValue(
        horas.map((_, i) => ({ id_usuario: i + 1 })),
      );
      return service.asignarCarga({
        id_curso: 1,
        profesores: horas.map((h, i) => ({
          id_usuario: i + 1,
          cantidad_horas: h,
        })),
      });
    };

    it('acepta justo las horas del curso, también repartidas', async () => {
      await asignar('CATEDRA', 4);
      await asignar('CATEDRA', 2, 2);
      await asignar('TALLER', 2);
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(3);
    });

    it('rechaza si entre todos superan las horas del curso', async () => {
      await expect(asignar('CATEDRA', 3, 2)).rejects.toThrow(
        'supera las horas semanales del curso (4 hrs)',
      );
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    });

    it('un taller no puede usar las horas de la cátedra', async () => {
      await expect(asignar('TALLER', 4)).rejects.toThrow(BadRequestException);
    });

    it('sin horas definidas para el tipo no hay límite', async () => {
      await asignar('LABORATORIO', 3);
      expect(prismaMock.$transaction).toHaveBeenCalledTimes(1);
    });
  });

  it('404 al eliminar una asignación que no existe', async () => {
    prismaMock.cargaDocente.findFirst.mockResolvedValue(null);

    await expect(service.eliminarCarga(1, 5)).rejects.toThrow(
      NotFoundException,
    );
  });
});
