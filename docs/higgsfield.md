# Higgsfield en el chat de Rubén

En el computador de Rubén, corre `~/ElTaller/taller higgsfield conectar` y autoriza a El Taller de Rubén en el navegador. Necesitas una sesión propia de Higgsfield y un navegador en ese computador. Se usa el [servidor MCP oficial](https://higgsfield.ai/mcp) con OAuth y PKCE. Cada Rubén guarda su sesión en su carpeta privada. El modelo que conversa contigo no recibe las credenciales.

## Pide una toma o música

En el chat privado del dueño por WhatsApp, Telegram o la app, prueba con «Rubén, cotízame en Higgsfield cinco segundos de un completo en órbita sobre Chile». También puedes usar estas órdenes directamente.

- `HIGGSFIELD SALDO` consulta los créditos.
- `HIGGSFIELD VIDEO 5 Un completo italiano flota sobre la Tierra, con palta y tomate en gravedad cero` cotiza una toma vertical con sonido. Admite entre 4 y 15 segundos, en 720p.
- `HIGGSFIELD MUSICA 20 Cumbia instrumental con bronces de película espacial` cotiza música instrumental. Admite entre 4 y 60 segundos. La duración que entrega el proveedor puede variar.
- `GENERAR <código>` confirma una sola cotización desde el mismo chat durante diez minutos. Envía esa frase sola. Una respuesta de «sí» no gasta créditos.
- `HIGGSFIELD ESTADO <código>` recupera el resultado si se cortó la conexión o si la generación demoró más de cuatro minutos.

Solo se envía a Higgsfield la descripción de la toma o la música para cotizar. Evita incluir datos privados. La integración por chat parte de texto y no adjunta material del negocio. Los archivos quedan en `negocio/material/higgsfield/` para seguir editando. Si el servidor no recibe el comprobante de una generación, revisa primero el historial en Higgsfield para evitar un segundo cargo.

Para comprobar la sesión, usa `~/ElTaller/taller higgsfield saldo`. Para eliminarla de este equipo, usa `~/ElTaller/taller higgsfield desconectar`. La revocación del acceso en la cuenta se hace en Higgsfield.

## Verificación local

Desde el repositorio, ejecuta `python3 -m unittest discover -s servidor -p test_higgsfield.py`. Las pruebas simulan la API y no gastan créditos.
