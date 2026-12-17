# Módulo Horario — Backend

Estado del módulo y contrato de la API adaptado al nuevo esquema de base de datos del equipo (modelos de Isaac Contreras + extensiones mínimas del Sprint 1).

## Puesta en marcha

```bash
git switch feat/horario-bloques-protegidos
cd back
npm install
npx prisma migrate deploy   # aplica las migraciones del módulo
npx prisma generate
npx prisma db seed          # carga datos base e idempotentes de demo
npm run start:dev
```

El seed carga las 6 salas oficiales, los 7 días, los 12 bloques pedagógicos, los bloques protegidos base, las carreras 311 y 336 con sus planes (2016, 2025, 2005) y mallas completas, además de los cursos y horarios externos de demo para el Plan 2025 v1 (DU113 y DU042).

Pruebas manuales: `back/test/horario/*.http` (extensión REST Client de VS Code). Ejecutar primero el login de cada archivo.

## Autenticación

Todos los endpoints exigen sesión (`JwtCookieAuthGuard`, cookie `access_token`). **Todavía no tienen `@Roles`**: los perfiles del módulo se definen en ADM-F04.

## Grilla pedagógica

12 bloques de 45 min, lunes a viernes. Pausas de 10 min en la mañana y 5 min en la tarde; colación entre los bloques 6 y 7.
Definida en `common/grilla.ts` y expuesta en `GET /api/horario/grilla`.

| Bloque | Horario | | Bloque | Horario |
|---|---|---|---|---|
| 1 | 08:00–08:45 | | 7 | 14:45–15:30 |
| 2 | 08:45–09:30 | | 8 | 15:30–16:15 |
| 3 | 09:40–10:25 | | 9 | 16:20–17:05 |
| 4 | 10:25–11:10 | | 10 | 17:05–17:50 |
| 5 | 11:20–12:05 | | 11 | 17:55–18:40 |
| 6 | 12:05–12:50 | | 12 | 18:40–19:25 |

## Modelo de datos (Nueva BD del equipo)

```
Carrera 1─N Plan 1─N Malla N─1 Asignatura 1─N Curso
                                                ├─ 1─N HorarioExterno (externas bloqueadas)
                                                ├─ 1─N CargaDocente (docentes del curso)
                                                └─ 1─N Horario (clases, por estado)
Sala 1─N Horario / HorarioExterno / OcupacionPuntual
Dia, BloqueHorario 1─N Horario / HorarioExterno / BloqueProtegido / Disponibilidad
```

| Modelo | Notas |
|---|---|
| `Sala` (`salas`) | `id_sala` (PK), `nombre` único (`@unique`), `tipo` (`CLASES`/`REUNIONES`), `capacidad`, `activo` (default `true`). Sin campo `codigo`. |
| `Carrera` (`carreras`) | `codigo` string (PK, "311", "336"), `nombre`. |
| `Plan` (`planes`) | `id_plan` (PK), `year`, `version`, `codigo_carrera`. |
| `Asignatura` (`asignaturas`) | `codigo` string (PK), `nombre`, `catedraSemanal`, `tallerSemanal`, `labSemanal`, `origen` (`INTERNA`/`EXTERNA`). |
| `Malla` (`mallas`) | `id_malla` (PK), `id_plan`, `codigo_asignatura`, `semestre`. Permite que una misma asignatura pertenezca a múltiples planes. |
| `Curso` (`cursos`) | `id_curso` (PK), `tipo` (`CATEDRA`/`TALLER`/`LABORATORIO`), `grupo`, `inscritos` (cupo), `year`, `semestre` (**período**: 1 = primer semestre, 2 = segundo), `codigo_asignatura`, `id_malla` (el nivel es `malla.semestre`). |
| `HorarioExterno` (`horarios_externos`) | `id` (PK), `id_curso`, `id_dia`, `id_bloque`, `id_sala` (opcional), `sala_externa` (opcional). Bloques fijos y bloqueados de asignaturas externas. |
| `Horario` (`horarios`) | `id_curso`, `id_sala`, `id_dia`, `id_bloque`, `estado` (`ACTIVO`/`PROPUESTA`/`BORRADOR`). PK (`id_sala`, `id_dia`, `id_bloque`, `estado`): dentro de un estado, una sala tiene un solo curso por bloque. `@@unique` (`id_curso`, `id_dia`, `id_bloque`, `estado`). El docente se obtiene por `curso → CargaDocente`; el nivel y el plan por `curso → malla`. |
| `OcupacionPuntual` (`ocupaciones_puntuales`) | Clave compuesta (`id_bloque`, `id_sala`, `fecha`). Reservas de salas puntuales por fecha. |
| `BloqueProtegido` (`bloques_protegidos`) | `id_bloque_protegido` (PK), `nombre`, `alcance` (UNIVERSIDAD, FACULTAD, CARRERA, ESTUDIANTES, PRACTICA_PREPRACTICA, ACADEMICOS, ACADEMICO_INDIVIDUAL, SALA), `id_dia`, `id_bloque`, destinatarios condicionales (`codigo_carrera`, `semestre`, `contrato`, `id_usuario`, `id_sala`), `fecha?` (null: se repite cada semana; con fecha: solo ese día). |

## API

Prefijo global: `/api`. Respuestas de error con `message` en español.

### Grilla
| Método | Ruta | Respuesta |
|---|---|---|
| GET | `/horario/grilla` | `[{ numero, hora_inicio, hora_fin, jornada }]` |

### Salas (ADM-F01)
| Método | Ruta | Notas |
|---|---|---|
| GET | `/horario/salas?soloActivas=true` | Incluye `_count: { horarios, horariosExternos, ocupacionesPuntuales }` → sala "en uso" si la suma es > 0 |
| GET | `/horario/salas/:id` | Detalle de sala por `id_sala` |
| POST | `/horario/salas` | `{ nombre, tipo: CLASES\|REUNIONES, capacidad?, activo? }`. 409 si el nombre existe |
| PATCH | `/horario/salas/:id` | Campos opcionales |
| DELETE | `/horario/salas/:id` | En uso → `{ accion: 'DESACTIVADA', mensaje, sala }`. Sin uso → `{ accion: 'ELIMINADA', mensaje }` |

### Carreras y asignaturas (ADM-F02)
| Método | Ruta | Notas |
|---|---|---|
| GET | `/horario/carreras` | Carreras con `planes` y nombre formateado (`Plan {year} v{version}`) |
| GET | `/horario/asignaturas?origen=&id_carrera=&id_plan=&semestre=` | Asignaturas con mallas, cursos y bloques externos con sala |
| GET | `/horario/asignaturas/:codigo` | Detalle por código de asignatura |
| POST | `/horario/asignaturas` | `{ codigo, nombre, id_plan, semestre, bloques_semanales?, catedraSemanal?, tallerSemanal?, labSemanal?, cupo?, origen, bloques_externos? }` |
| PATCH | `/horario/asignaturas/:codigo` | Campos opcionales. `bloques_externos` reemplaza los bloques externos actuales |
| DELETE | `/horario/asignaturas/:codigo` | 409 si tiene cursos con carga docente |

### Bloques de asignaturas externas (ADM-F02-T3 / DIS-F01-CA2)
| Método | Ruta | Notas |
|---|---|---|
| POST | `/horario/asignaturas/:codigo/bloques-externos` | `{ bloques: [BloqueExterno] }`. Devuelve bloques guardados; si colisiona con un bloque protegido aplicable, adjunta `advertencias: string[]` sin rechazar la operación. |
| DELETE | `/horario/asignaturas/:codigo/bloques-externos/:idBloque` | Elimina un bloque de HorarioExterno por su id |
| GET | `/horario/bloques?dia=&id_sala=&origen=` | Todos los bloques programados con `curso.asignatura`, `sala`, `origen` y `bloqueado` |

### Bloques protegidos (DIS-F01)
| Método | Ruta | Notas |
|---|---|---|
| GET | `/horario/bloques-protegidos?tipo=&alcance=&dia=&codigo_carrera=&semestre=&id_usuario=&id_sala=` | Lista agrupada por rangos continuos `{ dia, bloque_inicio, bloque_fin, hora_inicio, hora_fin }` con `fecha` (YYYY-MM-DD o null) y datos de carrera, profesor y sala. `tipo`: `SEMANAL` o `FECHA`; sin tipo, todos |
| GET | `/horario/bloques-protegidos/profesores` | Lista de docentes para el selector de destinatario individual |
| GET | `/horario/bloques-protegidos/aplicables?codigo_carrera=&semestre=`, `?id_usuario=` o `?id_sala=` | Bloques protegidos aplicables a un grupo de estudiantes, a un académico o a una sala (sus reservas). Solo los semanales |
| GET | `/horario/bloques-protegidos/:id` | Detalle de un bloque protegido individual |
| POST | `/horario/bloques-protegidos` | `{ nombre, alcance, dias: ['MARTES', ...] o fecha: 'YYYY-MM-DD', bloque_inicio, bloque_fin, codigo_carrera?, semestre?, contrato?, id_usuario?, id_sala? }`. Expande días × bloques en transacción. 409 en duplicados. Con alcance `SALA` responde `advertencias` con las clases (vigentes, propuestas o en borrador) que ya están en la sala en esos bloques |
| PATCH | `/horario/bloques-protegidos/:id` | Con `bloque_inicio`, `bloque_fin`, `dias` o `fecha` edita el rango completo, con las validaciones del POST (`fecha: null` lo vuelve semanal). Sin ellos, solo los datos de esa fila |
| DELETE | `/horario/bloques-protegidos/:id?grupo=true` | Si `grupo=true`, elimina el rango completo (mismo nombre, alcance, día y destinatario). Sin `grupo`, elimina la fila individual |

**Reserva semanal de sala (alcance `SALA`, requiere `id_sala`):** una reunión fija (ej. consejo de departamento en la Sala multifunción). No afecta a estudiantes ni docentes; solo a la sala:
- el generador no pone clases en esa sala en esos bloques (las demás salas siguen disponibles);
- mover una clase a la sala reservada responde 400;
- una clase que ya está ahí se informa en `validacion.cruces_protegido` (impide cerrar el horario);
- un bloque externo o una ocupación puntual en ese día y bloque responde 409;
- en Grilla semanal, "Salas libres" la muestra en naranjo y la vista por sala la muestra como bloque protegido.

**De una sola fecha (`fecha`, de lunes a viernes; el día se deduce):** cualquier alcance. No son parte de la semana tipo: el generador, mover, la validación, `aplicables`, "Horario" y "Salas libres" los ignoran. Toda consulta nueva que arme la semana tipo debe usar `SOLO_SEMANALES` (`common/protegidos-fecha.ts`).
- Con alcance `SALA` responde 409 si la sala ya tiene otra reserva (semanal o de esa fecha) o una ocupación puntual; si tiene una clase, solo lo informa en `advertencias`.
- Una ocupación puntual sobre esa reserva responde 409.
- En la vista "Por semana", los de la sala aparecen en su día y los de otros alcances se listan como actividades de esa semana.

### Ocupaciones de sala
| Método | Ruta | Notas |
|---|---|---|
| GET | `/horario/ocupaciones?id_sala=&desde=&hasta=` | Ocupaciones puntuales por rango de fechas |
| POST | `/horario/ocupaciones` | `{ fecha, bloque_inicio, bloque_fin, id_sala }`. 409 si choca con clase u ocupación |
| GET | `/horario/ocupaciones/semana?id_sala=&periodo=&fecha=` | Ocupación de una sala en una semana (OCU-F03). `fecha`: cualquier día de la semana; si se omite, la semana actual o la más cercana del semestre. 400 fuera del semestre, 404 si la sala no existe |

`/semana` responde `{ semestre, sala, semanas, semana: { numero, lunes, viernes, anterior, siguiente }, dias, usos, actividades, fin_de_semana }`. Cada uso tiene `tipo`: `CLASE` (por plan, horario vigente o propuesta guardada; nunca el borrador; y externas), `RESERVA` (bloque protegido de alcance `SALA`; `semanal: false` si es solo de esa fecha) o `PUNTUAL`. `actividades`: bloques protegidos de una fecha de otros alcances, que no ocupan la sala. Si dos usos coinciden se entregan ambos. Lógica pura en `ocupaciones/ocupacion-semanal.ts`.

Las fechas de cada semestre están en `common/semestres.ts` y son un **supuesto por confirmar** con el calendario académico oficial.

Front: vista "Por semana" de Grilla semanal (componente `horario-ocupacion-semanal`).

### Disponibilidad docente (DIS-F02)
Solo para el docente autenticado: el `id_usuario` se toma del JWT, nunca del body ni de la URL. Requiere registro en `profesores`; solo el contrato `HORAS` declara disponibilidad (`CONTRATOS_CON_DISPONIBILIDAD` en `disponibilidad.service.ts`).

| Método | Ruta | Notas |
|---|---|---|
| GET | `/horario/disponibilidad/mia` | `{ profesor, habilitado, contratos_habilitados, bloques: [{ dia, bloque }] }`. 403 si el usuario no es docente. Contrato no habilitado → `habilitado: false` |
| PUT | `/horario/disponibilidad/mia` | `{ bloques: [{ dia: 'LUNES'..'VIERNES', bloque: 1..12 }] }`. Reemplaza toda la disponibilidad en una transacción. 403 si el contrato no está habilitado. Los bloques protegidos no se consideran en la disponibilidad |

Front: `/horario/mi-disponibilidad` (perfil `profesor`), reutiliza `app-horario-grilla` en modo selección. Para probarla, entrar con un docente por horas del seed (correo `@academicos.uta.cl`, clave `123456`), por ejemplo `alan.rodriguez@academicos.uta.cl`; uno de planta (ej. `misael.camus@academicos.uta.cl`) ve la pantalla como no habilitada.

### Importar carga docente (HU "Importar carga docente")
Carga en una sola operación los cursos propios y sus profesores desde la planilla Excel de carga docente que entrega el sistema de la universidad. El código está en `carga-docente/importacion/`: `importar-carga.parser.ts` lee la planilla (funciones puras, con pruebas en `importar-carga.parser.spec.ts`) e `importar-carga.service.ts` la guarda.

**Formato de la planilla:** primera hoja, con la fila de encabezados `#`, `Cursos`, `Docente`, `Carreras`, `Inscritos`.

| Columna | Ejemplo | Se lee |
|---|---|---|
| Cursos | `HG068-C-A INTRODUCCION A LA HISTORIA (4 HRS.)` | Código, tipo (C cátedra, T taller, L laboratorio), grupo, nombre y horas |
| Docente | `JAMETT IBARRA, CHRISTIAN RODRIGO 4-CONV` | Nombre (apellidos, nombres), horas y contrato. Vacío = sin docente |
| Carreras | `311-PEDAGOGÍA EN HISTORIA, GEOGRAFÍA Y CIENCIAS SOCIALES` | Código de carrera |
| Inscritos | `22` | Inscritos del curso |

Un curso para dos carreras ocupa dos filas con `#`, `Cursos`, `Docente` e `Inscritos` combinadas: la segunda solo agrega la carrera.

**Reglas:** no se crean asignaturas ni profesores. Por fila:
- Se **omite** (con su número de fila en Excel y el motivo) si el formato no se reconoce (las equivalencias, `4-EQUI [HG079-C-A]`, se informan como formato de docente no reconocido), si la asignatura no está registrada, si no está en la malla de la carrera de la fila, o si el docente no está registrado o su nombre coincide con más de uno. El docente se busca por nombre sin tildes ni orden.
- **Sin docente:** el curso se importa sin carga.
- El curso (asignatura + tipo + grupo + año + período) no se duplica: si ya existe se actualizan inscritos y malla. La carga del mismo profesor en el mismo curso tampoco: se actualizan sus horas. Nada se borra.

| Método | Ruta | Notas |
|---|---|---|
| POST | `/horario/carga-docente/importar` | Multipart: `file` (.xlsx, máx. 5 MB), `year`, `periodo` (1 o 2). Responde `{ year, periodo, filas_leidas, cursos_creados, cursos_actualizados, cargas_creadas, cargas_actualizadas, sin_docente: [{ fila, curso }], omitidas: [{ fila, curso, motivo }] }`. 400 si el archivo no es .xlsx o no tiene los encabezados |

Front: `/horario/carga-docente/importar` (jefatura y secretaría), con acceso desde el botón **Importar planilla** de Carga docente.

### Propuesta de horario (HU "Generar propuesta de horario")
Por **plan y período** (1 = primer semestre → niveles impares; 2 = segundo → niveles pares), sobre los cursos propios del año en curso. El algoritmo está documentado paso a paso en `propuestas/generador.ts` (función pura). Los validadores de cruces (GEN-F03/F04) están en `propuestas/validador.ts`, con pruebas en `validador.spec.ts`. Las reglas para mover a mano (GEN-F02) están en `propuestas/reglas-mover.ts`, con pruebas en `reglas-mover.spec.ts`. Cada respuesta de la propuesta trae `validacion` (cruces del plan contra el resto del período).

| Método | Ruta | Notas |
|---|---|---|
| GET | `/horario/propuestas?id_plan=&periodo=` | Borrador del plan si existe; si no, la propuesta guardada (`estado: null` si no hay nada). Los motivos de cursos no asignados solo vienen al generar |
| POST | `/horario/propuestas/generar` | `{ id_plan, periodo }`. Reemplaza el `BORRADOR` del plan con el resultado. Incluye `asignaturas_sin_cursos` |
| POST | `/horario/propuestas/guardar` | `{ id_plan, periodo }`. Elimina la `PROPUESTA` anterior del plan y pasa el `BORRADOR` a `PROPUESTA`. 400 si no hay borrador o si tiene cruces de sala o de docente |
| POST | `/horario/propuestas/editar` | `{ id_plan, periodo }`. GEN-F02: copia la `PROPUESTA` guardada a un `BORRADOR` (si ya hay borrador, lo devuelve). 400 si no hay propuesta |
| PATCH | `/horario/propuestas/mover` | `{ id_plan, periodo, id_curso, desde_dia, desde_bloque, hacia_dia, hacia_bloque, hacia_sala? }`. GEN-F02: mueve una sesión completa del `BORRADOR` (o le cambia la sala). 400 con el motivo si la sala está ocupada, choca con el mismo nivel, no es un par alineado o la sala no tiene capacidad. A mano sí se permiten dos sesiones del mismo curso el mismo día. Responde la propuesta revalidada y `avisos` (docente por horas sin disponibilidad). Deshacer = mover al revés |
| DELETE | `/horario/propuestas?id_plan=&periodo=` | Elimina el `BORRADOR` del plan; la `PROPUESTA` guardada no se toca |
| GET | `/horario/propuestas/clases?periodo=` | Clases del período (todas las carreras y planes) para Grilla semanal y Asignaturas. Por plan: el horario `ACTIVO` si existe; si no, la `PROPUESTA` guardada. Cada clase trae su `estado`; `mostrando` resume `ACTIVO`, `PROPUESTA` o `MIXTO`. Incluye `salas` y `validacion` |
| GET | `/horario/propuestas/validacion?periodo=&estado=` | Cruces de sala, docente y bloques protegidos de un estado del horario (por defecto `PROPUESTA`), con las externas |

Al generar, las salas y docentes usados por **otros planes** (cualquier estado, mismo año y período) y las **reservas de sala** (bloques protegidos de alcance `SALA`) se consideran ocupados. `ACTIVO` lo deja vigente jefatura de carrera (fuera de esta HU). La edición manual de la propuesta (GEN-F02, mover y deshacer) se reimplementará sobre el `BORRADOR`.

### Emitir horario institucional (OCU-F01, HOR-20)
| Método | Ruta | Qué hace |
|---|---|---|
| GET | `/horario/emision/catalogos?periodo=` | Cursos, profesores y salas del período, con su número de clases |
| GET | `/horario/emision?periodo=&tipo=&id=&nivel=` | Datos de la hoja. `tipo` es `CURSO`, `PROFESOR` o `SALA`. `CURSO` es un semestre de un plan: `id` = `id_plan` y `nivel` = semestre de la malla |

Solo jefatura y secretaría. Las clases salen de `PropuestasService.clases()`, igual que en Grilla semanal. El PDF (carta horizontal, formato de la hoja del departamento) se arma en el front: `components/horario-emitir/hoja-horario.pdf.ts`.
