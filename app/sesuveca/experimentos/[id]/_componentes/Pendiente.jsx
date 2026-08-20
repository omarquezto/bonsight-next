/**
 * Placeholder de una sección que todavía no está construida.
 *
 * Se muestra la sección en el sidebar en vez de esconderla porque durante el
 * rediseño ver la estructura completa vale más que ocultar lo que falta. Pero
 * la pantalla dice claramente que no hay nada todavía: fingir una vista vacía
 * haría creer que el experimento no tiene datos.
 */
export default function Pendiente({ titulo, sub, fase, queVaAHaber }) {
  return (
    <>
      <h2 className="sv-seccion-titulo">{titulo}</h2>
      <p className="sv-seccion-sub">{sub}</p>

      <section className="sv-card sv-card--pendiente">
        <p className="sv-pendiente-fase">{fase}</p>
        <p className="sv-note">
          Esta sección todavía no está construida. No es que no haya datos: no
          existe el código que los junta.
        </p>
        <ul className="sv-pendiente-lista">
          {queVaAHaber.map((q) => <li key={q}>{q}</li>)}
        </ul>
      </section>
    </>
  );
}
