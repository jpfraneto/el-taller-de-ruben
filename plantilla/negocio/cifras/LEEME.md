# La plata

Lo que entra, lo que sale y lo que se debe en el negocio de {{DUENO}}, en tres partes:

- **Las filas**, cada una con su origen y su fuente: un CSV por cosa, por ejemplo `libro.csv` (lo que pasó) y
  `calendario.csv` (lo que viene).
- **El script** que las lee y calcula. Una sola forma de calcular cada cosa, con su definición.
- **Los estados** que escribe el script: un JSON por vez, con la lista «cifras» (`id`, `nombre`, `valor`, `unidad`,
  `definicion`, `formula`, `fuentes`, `origenes`, `firmeza`), «cambios» (lo que se movió desde el anterior, con el
  porqué) y los supuestos ordenados por cuánto mueven el resultado.

**El origen de cada fila**, de esta lista: `cartola` (lo que ya pasó en el banco) · `contrato` (firmado) · `sii` (lo
que muestra el SII) · `factura` (con folio) · `comprobante` (transferencia, boleta, guía) · `acuerdo` (por escrito, sin
contrato) · `dicho` ({{DUENO}} lo dijo con el número exacto) · `cotizacion` (lo que pide un proveedor) · `presupuesto`
(lo que se le cobra al cliente: precio, no costo) · `estimado` · `supuesto` (para poder calcular: una fecha, una tasa) ·
`por saber` (no entra en las cuentas). El contrato manda en lo pactado y la cartola en lo que pasó.

**Preguntar o suponer:** se le pregunta a {{DUENO}} el supuesto que más mueve el resultado y todavía no está
respondido, uno a la vez. Lo que no mueve nada queda como supuesto, rotulado.

Cada monto que se le da a {{DUENO}} sale de un estado, nunca de una suma en el mensaje, y el mensaje lo cita con
`>> CIFRAS: <ruta>`. Si una cifra cambió, se dice primero: «antes te dije X, ahora es Y, porque Z».
