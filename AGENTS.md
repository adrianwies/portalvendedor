# Instrucciones visuales obligatorias para Airy

Todo desarrollo frontend debe respetar `docs/AIRY-DESIGN-SYSTEM.md`.

- Antes de crear una pantalla o componente, comprobar si existe una solución reutilizable.
- Consumir tokens de `web/airy-tokens.css`; no introducir tamaños tipográficos, colores corporativos, espaciados, radios, sombras o z-index arbitrarios.
- Usar las primitivas de `web/airy-components.css` para encabezados, botones, formularios, tablas, tarjetas, estados, modales, vacíos, notificaciones y toasts.
- Mantener Inter y la escala basada en Órdenes de pedido. No reducir texto para hacer encajar contenido.
- Implementar claro y oscuro mediante tokens semánticos, nunca con versiones independientes de una pantalla.
- Mantener foco visible, nombres accesibles, contraste AA, navegación por teclado y movimiento reducido.
- No usar `!important` salvo para interoperar con una regla histórica que no pueda migrarse en el mismo cambio; documentar la excepción junto a la regla.
- Toda modificación visual futura debe comenzar en `airy-tokens.css` o `airy-components.css`. Un estilo local nuevo requiere una responsabilidad estructural o funcional específica que no pueda expresarse con una primitiva compartida.
- Antes de agregar una declaración local, verificar en Chrome el estilo computado y la cascada. No duplicar un token con valores literales equivalentes.
- No agregar nuevos `!important` para ganar especificidad. Si una regla histórica obliga a usarlo temporalmente, documentar el archivo que la origina, limitar el selector y registrar su futura migración.
- No crear otra hoja global correctiva. Extender primero tokens o primitivas; dejar en CSS local solo estructura o comportamiento específico del módulo.
- Conservar las excepciones justificadas de Seguimiento mensual, impresión y visualizaciones especializadas.
- Antes de entregar, ejecutar build y la prueba visual del Design System en Chrome.
- Los cambios visuales nunca deben modificar lógica de negocio, endpoints, permisos, datos, cálculos ni auditoría.
