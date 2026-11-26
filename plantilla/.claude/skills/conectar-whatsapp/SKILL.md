---
name: conectar-whatsapp
description: Instala y conecta a Ruben con el WhatsApp del negocio, sentado frente a este computador con el dueño. Úsala cuando digan "conecta mi WhatsApp", "instala Ruben", "quiero hablarle a Ruben por WhatsApp", o cuando `taller.py estado` diga que falta algo. No es para el chat de WhatsApp.
---

# Conectar a Ruben con el WhatsApp del negocio

El dueño le escribe desde **su WhatsApp personal** al **número del negocio** (un chip propio, en un teléfono de la
pega). Meta avisa a **su pasarela** (un Worker en **su** Cloudflare), este computador la recoge y Ruben trabaja aquí.
Todo queda en cuentas del dueño: su app de Meta, su Cloudflare, su computador. No depende de El Taller.

Tú guías y corres los comandos; **el dueño escribe los secretos**. Nunca le pidas que pegue un token, una clave o un
código en este chat: los secretos se escriben en `taller.py whatsapp`, que los lee sin mostrarlos. Si pega uno aquí,
dile que lo cambie en Meta y sigue.

```
~/ElTaller/taller estado    # qué falta, en orden (JSON, sin secretos). Empieza por aquí y vuelve aquí después de cada paso.
```

Si `~/ElTaller/taller` no existe: falta la línea de El Taller (`curl -fsSL https://eltallerderuben.cl/instalar | bash`). Abre el panel
(localhost:4747), y en el panel: Claude instalado y con sesión, y el negocio con nombre.

## 1. La app de Meta del dueño (unos 30 min, la primera vez)
Dile qué va a hacer y acompáñalo pantalla por pantalla (tú no puedes apretar botones en Meta):
1. developers.facebook.com → entrar con su Facebook → registrarse como desarrollador.
2. Crear app → caso de uso **"Conectarse con clientes por WhatsApp"** → elegir (o crear) **su** portafolio comercial.
3. Su número: el chip del negocio **no puede tener WhatsApp instalado** (si lo tiene, que borre la cuenta de
   WhatsApp en ese teléfono primero; la app WhatsApp Business y la API no conviven sin un proveedor de Meta).
   WhatsApp → Configuración de la API → Agregar número → nombre del negocio → código por SMS (o llamada).
4. Token permanente: business.facebook.com → Configuración → Usuarios del sistema → Agregar (administrador) →
   Asignar activos: la app (control total) y su cuenta de WhatsApp (control total) → Generar token → caducidad
   **Nunca** → permisos `whatsapp_business_messaging` y `whatsapp_business_management`.
5. Que tenga a mano: App ID y Clave secreta (Configuración → Básica), Phone number ID y WABA ID (Configuración de la
   API), y el token.

Plan B si el número no está listo para la demo: el **número de prueba** de Meta (viene en Configuración de la API) sirve
igual de punta a punta; su WhatsApp personal se agrega como destinatario con un código. Se cambia después.

## 2. Los datos, sin pasar por ti
Pídele que escriba en este chat (con el `!` adelante, así corre en su terminal y tú no ves lo que escribe):
```
! ~/ElTaller/taller whatsapp
```
Termina diciendo si Meta reconoce el número. Si falla, el mensaje de Meta dice por qué (token sin permisos, ID equivocado).

## 3. Su pasarela, en su Cloudflare
```
~/ElTaller/taller pasarela
```
Abre el navegador para que entre a **su** Cloudflare (si no tiene cuenta, la crea gratis ahí). Despliega `ruben-<negocio>`,
le pone sus secretos, le dice a Meta que avise ahí y lo prueba. Si dice que falta la dirección workers.dev: que abra
dash.cloudflare.com → Workers y Pages una vez, y se corre de nuevo. Volver a correrlo no rompe nada.

Después, en su app de Meta: Configuración → Básica → política de privacidad `https://<su pasarela>/privacidad`, borrar
datos `https://<su pasarela>/borrar-datos`, un ícono → **Publicar** la app (modo Live: sin eso Meta puede no avisar los
mensajes de un número real). No necesita revisión de Meta.

## 4. Él, asociado
```
~/ElTaller/taller codigo
```
Que mande ese código desde **su WhatsApp personal** al número del negocio. Desde ese momento solo ese número da órdenes.
```
~/ElTaller/taller encender
~/ElTaller/taller estado
```
Con `"listo": true`, que le escriba algo de verdad desde su teléfono: "Rubén, ¿qué sabes de mi negocio?".

## 5. Sus proyectos
Ruben escribe solo en la carpeta del negocio. Si su página u otro proyecto vive en otra carpeta de este computador:
`~/ElTaller/taller proyecto <carpeta>`. Lo mejor es que la página viva dentro de la carpeta del negocio (por ejemplo `pagina/`) y que
`negocio/proyectos.md` diga cómo se publica: Ruben publica solo con su sí por WhatsApp.

## Qué contarle al final (corto, en sus palabras)
- Le escribe al número del negocio desde su WhatsApp, como a una persona. Ruben trabaja en este computador.
- Si el computador está apagado, la pasarela le avisa y el mensaje se atiende al volver. Que quede enchufado.
- Publicar, borrar, pagar o pautar: Ruben pregunta y espera su *sí*.
- Todo es suyo: su app de Meta, su Cloudflare, su número, esta carpeta.
