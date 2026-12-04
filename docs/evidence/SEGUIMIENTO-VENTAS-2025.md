# Evidencia de conciliación de Seguimiento de ventas

Fecha de validación local: 2026-12-02.

## Instancia y filtros comprobados

- Frontend: `http://localhost:5183` (contenedor `aplicacion-conta-desarrollo-web-1`).
- Backend: `http://localhost:5093` (contenedor `aplicacion-conta-desarrollo-api-1`).
- Base: `APLICACION_CONTA_DESARROLLO`, SQL Server local.
- Usuario autenticado: `admin`, rol `Admin`, id `1`.
- Vista: Inicio > Seguimiento mensual.
- Periodo: noviembre de 2025.
- Cortes comprobados: 26/11/2025 y 30/11/2025.
- Alimentos y Limpieza: visibles e incluidos en el total mediante sus columnas independientes.
- Columnas personales: únicamente líneas de área LICORES.

## Conciliación al 26/11/2025

| Vendedor | Original | Recibido | Perdido | Esperado reasignado | Interfaz | Diferencia |
|---|---:|---:|---:|---:|---:|---:|
| Alejandra | S/ 66,122.99 | S/ 45,283.20 | S/ 1,657.60 | S/ 109,748.59 | S/ 109,748.59 | S/ 0.00 |
| Enrique | S/ 0.00 | S/ 78,625.41 | S/ 0.00 | S/ 78,625.41 | S/ 78,625.41 | S/ 0.00 |
| Manuel | S/ 138,484.94 | S/ 32,490.90 | S/ 11,579.20 | S/ 159,396.64 | S/ 159,396.64 | S/ 0.00 |
| Richard | S/ 0.00 | S/ 0.00 | S/ 0.00 | S/ 0.00 | S/ 0.00 | S/ 0.00 |
| Rommel | S/ 1,749.47 | S/ 51,505.76 | S/ 907.43 | S/ 52,347.80 | S/ 52,347.80 | S/ 0.00 |
| Ronald | S/ 0.00 | S/ 374,072.09 | S/ 0.00 | S/ 374,072.09 | S/ 374,072.09 | S/ 0.00 |
| Rosina | S/ 0.00 | S/ 47,493.06 | S/ 0.00 | S/ 47,493.06 | S/ 47,493.06 | S/ 0.00 |

## Conciliación al cierre de noviembre

| Vendedor | Esperado | Interfaz | Diferencia |
|---|---:|---:|---:|
| Alejandra | S/ 116,919.92 | S/ 116,919.92 | S/ 0.00 |
| Enrique | S/ 89,130.49 | S/ 89,130.49 | S/ 0.00 |
| Manuel | S/ 184,408.56 | S/ 184,408.56 | S/ 0.00 |
| Richard | S/ 0.00 | S/ 0.00 | S/ 0.00 |
| Rommel | S/ 58,983.57 | S/ 58,983.57 | S/ 0.00 |
| Ronald | S/ 442,052.79 | S/ 442,052.79 | S/ 0.00 |
| Rosina | S/ 48,081.44 | S/ 48,081.44 | S/ 0.00 |

## Clasificación general comprobada

La consulta utiliza la misma regla para cualquier año histórico:

- `LICORES`: se atribuye al vendedor o grupo resuelto.
- `ALIMENTOS`: columna fija Alimentos.
- `LIMPIEZA`: columna fija Limpieza.
- Otras áreas, incluido `MENAJE`: no forman parte de este indicador.

Al 26/11/2025, MENAJE representa S/ 35,835.81 en toda la empresa y S/ 1,557.31 para la cartera reasignada de Alejandra. No se suma a las columnas de LICORES.

En 2026 se aplicó la misma clasificación: LICORES + ALIMENTOS + LIMPIEZA al 26/11/2026 totalizan S/ 1,935,996.17; MENAJE (S/ 15,463.43) queda fuera del indicador.

## Capturas

- `seguimiento-2025-11-26.png`: corte al día 26.
- `seguimiento-2025-11-30.png`: cierre mensual.

Las capturas fueron generadas desde Chrome contra la interfaz local, no a partir de respuestas API aisladas.
