/*
  La propuesta de horario pasa a guardarse en `horarios` con su `estado`
  (ver 20261126060000_horario_curso_estado). Se eliminan las tablas de la
  implementación anterior: el estado por periodo (cerrar/reabrir) y los
  movimientos manuales (GEN-F02, se reimplementará sobre el borrador).
*/

-- DropTable
DROP TABLE `movimientos_horario`;

-- DropTable
DROP TABLE `periodos_horario`;
