-- HOR-21: quién pide la reserva de sala de una sola fecha. NULL en los demás bloques protegidos
-- AlterTable
ALTER TABLE `bloques_protegidos` ADD COLUMN `responsable` VARCHAR(80) NULL;
