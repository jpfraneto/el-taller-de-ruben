# La plata

Lo que entra, lo que sale y lo que se debe en el negocio de {{DUENO}}, en tres partes:

- **Las filas**, cada una con su fuente (la cartola, el SII, un contrato, lo que {{DUENO}} dijo con el número exacto):
  un CSV por cosa, por ejemplo `libro.csv` (lo que pasó) y `calendario.csv` (lo que viene, con su firmeza).
- **El script** que las lee y calcula. Una sola forma de calcular cada cosa, con su definición.
- **Los estados** que escribe el script: un JSON por vez, con la lista «cifras» (`id`, `nombre`, `valor`, `unidad`,
  `definicion`, `formula`, `fuentes`, `firmeza`) y «cambios» (lo que se movió desde el anterior, con el porqué).

Cada monto que se le da a {{DUENO}} sale de un estado, nunca de una suma en el mensaje, y el mensaje lo cita con
`>> CIFRAS: <ruta>`. Si una cifra cambió, se dice primero: «antes te dije X, ahora es Y, porque Z».
