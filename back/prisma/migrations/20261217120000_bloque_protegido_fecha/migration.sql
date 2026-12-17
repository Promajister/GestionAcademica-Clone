-- Bloque protegido de una sola fecha. NULL: se repite cada semana (todos los existentes quedan así)
-- AlterTable
ALTER TABLE `bloques_protegidos` ADD COLUMN `fecha` DATE NULL;

-- CreateIndex
CREATE INDEX `bloques_protegidos_fecha_idx` ON `bloques_protegidos`(`fecha`);
