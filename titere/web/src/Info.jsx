// Debajo de la escena (JP, 2026-12-11): qué es Rubén, cómo funciona, cuánto cuesta y dónde está su código.
// Corto y para dueños de negocio: lo técnico va en «el código» y en las preguntas.

const REPO = "https://github.com/jpfraneto/el-taller-de-ruben";
// Links de pago de Stripe (Anky, Inc.). El del Plan se cierra solo a las 5 ventas.
const PAGO_PLAN = "https://buy.stripe.com/5kQ28s6CJ9b6aQg03QaVa03";
const PAGO_TALLER = "https://buy.stripe.com/aFa5kEd17gDy9McbMyaVa02";

const HACE = [
  ["Tu página", "La cambia cuando se lo pides y la publica cuando dices que sí. También la conecta a tu dominio."],
  ["Tus reels", "Grabas una vez al día. Él saca de 1 a 5 reels con portada y texto, tú los revisas en el teléfono y salen solos a su hora."],
  ["Tu marca", "Mira el Instagram de tu negocio y escribe cómo se ve, cómo habla y qué funciona."],
  ["Lo que sabe de tu negocio", "Anota decisiones, tareas y pendientes. Cuando preguntas «¿cómo vamos?», te lo resume."],
];

const PASOS = [
  ["Pega la línea", "Aquí abajo está la línea para tu computador. Pégala en el Terminal: esta página te muestra cómo va y abre tu panel sola."],
  ["Entra con tu IA", "Elige Claude o ChatGPT y entra con tu cuenta. Rubén trabaja con tu suscripción, nunca con una clave."],
  ["Conecta Telegram", "El panel te da un enlace a tu Rubén. Quien lo abre queda como dueño, y desde ahí solo esa persona le da órdenes."],
  ["Háblale", "Mándale audios, fotos o textos, como a una persona. Él hace el trabajo y te cuenta qué hizo."],
];

const SEGURO = [
  ["Vive en tu computador", "Tu negocio queda en una carpeta tuya. No hay nada de El Taller en el medio."],
  ["Lo que no se deshace espera tu sí", "Publicar, pagar, borrar o escribirle a otros: lo deja listo y te pregunta."],
  ["Trabaja dentro de una caja", "La IA escribe en la carpeta de tu negocio y no ve tus llaves ni tus secretos."],
  ["Se actualiza solo", "Solo acepta paquetes firmados por El Taller."],
];

// Lo que compran los 88 (JP, 2026-12-11): que Rubén ande, inteligencia en WhatsApp (sin plan: pasos fijos) y avanzar con misiones.
const PLAN = [
  ["Lo mantenemos andando", "Si tu computador se duerme, tu IA llega a su límite o algo se rompe, lo vemos y lo arreglamos. Tú no ves errores."],
  ["Rubén con inteligencia en WhatsApp", "Te contesta todo lo que le mandes, no solo los pasos de tu misión."],
  ["Una misión a la semana", "Una meta concreta para tu negocio. Rubén te acompaña hasta lograrla y El Taller revisa cómo va."],
];

const PREGUNTAS = [
  ["¿Tengo que saber programar?", "No. Pegas una línea una vez y después todo es con botones y por Telegram."],
  ["¿Qué computador necesito?", "Un Mac, un PC con Windows 10 u 11, o un servidor Linux (Ubuntu o Debian). En Windows todavía no hay caja: igual solo tú das órdenes, y lo que no se deshace espera tu sí."],
  ["¿El computador tiene que estar prendido?", "Sí. Rubén trabaja ahí, así que si el computador duerme, Rubén también. El panel deja un Mac listo para no dormirse y para volver solo si se corta la luz."],
  ["¿Qué IA usa?", "La tuya: Claude o ChatGPT, con tu cuenta. Lo que pagas por ella es fijo cada mes, y se lo pagas directo a quien te la vende."],
  ["¿Puedo tener más de un Rubén?", "Sí. Puedes tener varios en el mismo computador, cada uno con su propio negocio."],
];

function Icono({ d }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>;
}
const FLECHA = <Icono d={<path d="M5 12h14M13 6l6 6-6 6" />} />;
const GITHUB = <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a10 10 0 0 0-3.2 19.5c.5.1.7-.2.7-.5v-1.7c-2.8.6-3.4-1.3-3.4-1.3-.4-1.2-1.1-1.5-1.1-1.5-.9-.6.1-.6.1-.6 1 .1 1.5 1 1.5 1 .9 1.6 2.4 1.1 3 .9.1-.7.4-1.1.6-1.4-2.2-.2-4.6-1.1-4.6-5 0-1.1.4-2 1-2.7-.1-.3-.4-1.3.1-2.7 0 0 .8-.3 2.8 1a9.6 9.6 0 0 1 5 0c1.9-1.3 2.8-1 2.8-1 .5 1.4.2 2.4.1 2.7.6.7 1 1.6 1 2.7 0 3.9-2.3 4.7-4.6 5 .4.3.7.9.7 1.9v2.8c0 .3.2.6.7.5A10 10 0 0 0 12 2z" /></svg>;

export default function Info({ instalar }) {
  return (
    <main className="info">
      <section id="precio" className="bloque">
        <p className="ceja">cuánto cuesta</p>
        <h2>Elige cómo tener a tu Rubén.</h2>
        <p className="bajada">
          Precios en dólares, con tarjeta. Tu IA (Claude o ChatGPT, desde 20 USD al mes) la pagas aparte, directo a quien te la vende.
        </p>
        <div className="precios">
          <article className="precio">
            <h3>Rubén</h3>
            <p className="monto">Gratis</p>
            <p>Lo instalas tú en tu computador y le hablas por Telegram. Todo lo que hace Rubén, sin pagarnos nada.</p>
            <a className="boton suave" href="#">Crea a tu Rubén</a>
          </article>
          <article className="precio destacado">
            <h3>Plan Rubén <span className="pronto">5 cupos</span></h3>
            <p className="monto">88 USD<small>/mes</small></p>
            <ul className="incluye">
              {PLAN.map(([t, d]) => <li key={t}><b>{t}.</b> {d}</li>)}
            </ul>
            <p>Aquí corremos misiones. Entras con tu WhatsApp y Rubén te da la primera: un video de un minuto hablando de tu negocio.</p>
            <p>Cancelas cuando quieras y te devolvemos lo que no usaste, proporcional y sin preguntas.</p>
            <a className="boton" href={PAGO_PLAN} target="_blank" rel="noopener">Pagar 88 USD {FLECHA}</a>
          </article>
          <article className="precio">
            <h3>El Taller con JP</h3>
            <p className="monto">1618 USD<small>/30 días</small></p>
            <p>Un mes trabajando 1:1 con JP en tu negocio, junto a tu Rubén. Hay 6 cupos al mes.</p>
            <a className="boton" href={PAGO_TALLER} target="_blank" rel="noopener">Pagar 30 días {FLECHA}</a>
            <a className="mas" href="https://ig.me/m/eltallerconjp" target="_blank" rel="noopener">¿Dudas? Escríbele a JP</a>
          </article>
        </div>
        <p className="letra">
          Pagas en Stripe, a nombre de Anky, Inc. (EE. UU.), la empresa de JP. En tu cartola aparece como «TURUBEN PLAN RUBEN» o «ANKY, INC.».
        </p>
      </section>

      <section id="que-es" className="bloque">
        <p className="ceja">qué es rubén</p>
        <h2>Un ayudante con IA que trabaja en tu negocio.</h2>
        <p className="bajada">
          Le escribes por Telegram como a una persona y él hace el trabajo. Corre en tu computador, con tu IA,
          y te explica todo lo que hace.
        </p>
        <ul className="rejilla">
          {HACE.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}
        </ul>
      </section>

      <section id="como-funciona" className="bloque">
        <p className="ceja">cómo funciona</p>
        <h2>Una línea, y después le hablas.</h2>
        {instalar}
        <ol className="pasos">
          {PASOS.map(([t, d], i) => <li key={t}><span className="num">{i + 1}</span><div><h3>{t}</h3><p>{d}</p></div></li>)}
        </ol>
        <ul className="seguro">
          {SEGURO.map(([t, d]) => <li key={t}><h3>{t}</h3><p>{d}</p></li>)}
        </ul>
      </section>

      <section id="codigo" className="bloque codigo">
        <div>
          <p className="ceja">el código</p>
          <h2>Todo está a la vista.</h2>
          <p className="bajada">
            El código de Rubén es público. Puedes leer qué hace en tu computador antes de instalarlo, y cómo se arma
            cada parte.
          </p>
        </div>
        <a className="repo" href={REPO} target="_blank" rel="noopener">
          {GITHUB}
          <span><b>jpfraneto/el-taller-de-ruben</b><small>github.com</small></span>
          {FLECHA}
        </a>
      </section>

      <section id="preguntas" className="bloque">
        <p className="ceja">preguntas</p>
        <h2>Lo que nos preguntan.</h2>
        <div className="preguntas">
          {PREGUNTAS.map(([q, r]) => <details key={q}><summary>{q}</summary><p>{r}</p></details>)}
        </div>
      </section>

      <footer className="pie">
        <a href="#">tu rubén ↑</a>
        <nav>
          <a href={REPO} target="_blank" rel="noopener">GitHub</a>
          <a href="https://instagram.com/eltallerconjp" target="_blank" rel="noopener">Instagram</a>
        </nav>
      </footer>
    </main>
  );
}
