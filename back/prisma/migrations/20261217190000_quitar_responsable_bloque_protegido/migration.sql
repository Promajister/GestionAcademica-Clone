-- Se quita el responsable de la reserva de sala de una fecha (decisión del PO, 17/12).
-- Deshace 20261217180000_bloque_protegido_responsable; la columna no tenía uso fuera de las pruebas.
-- AlterTable
ALTER TABLE `bloques_protegidos` DROP COLUMN `responsable`;
