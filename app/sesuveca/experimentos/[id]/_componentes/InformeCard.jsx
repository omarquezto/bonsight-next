/**
 * El informe estructurado que devuelve `present_report`.
 *
 * Se muestra cuando el asistente consultó datos: la regla del prompt es que
 * después de mirar registros tiene que presentar así y no en prosa suelta.
 *
 * La confianza y la base van siempre visibles: un informe sobre 3 registros no
 * vale lo mismo que uno sobre 300, y quien decide tiene que poder
 * distinguirlos de un vistazo.
 */

const ESTADO_LABEL = {
  normal: 'Normal',
  atencion: 'Requiere atención',
  critico: 'Crítico',
};

export default function InformeCard({ informe }) {
  const estado = informe.estado ?? 'normal';

  return (
    <article className="sv-informe">
      <header className={`sv-informe-head sv-informe-head--${estado}`}>
        <span className="sv-informe-estado">{ESTADO_LABEL[estado] ?? estado}</span>
        <h3 className="sv-informe-titulo">{informe.titulo}</h3>
        {informe.periodo && <span className="sv-meta">{informe.periodo}</span>}
      </header>

      <p className="sv-informe-titular">{informe.titular}</p>

      {informe.metricas?.length > 0 && (
        <div className="sv-metricas">
          {informe.metricas.map((m, i) => (
            <div key={i} className="sv-metrica">
              <span className="sv-metrica-label">{m.label}</span>
              <span className="sv-metrica-valor">{m.valor}</span>
              {m.detalle && <span className="sv-metrica-detalle">{m.detalle}</span>}
            </div>
          ))}
        </div>
      )}

      {informe.hallazgos?.length > 0 && (
        <>
          <h4 className="sv-informe-sub">Hallazgos</h4>
          <ul className="sv-hallazgos">
            {informe.hallazgos.map((h, i) => (
              <li key={i} className={`sv-hallazgo sv-hallazgo--${h.tipo ?? 'dato'}`}>
                {h.texto}
              </li>
            ))}
          </ul>
        </>
      )}

      {informe.recomendaciones?.length > 0 && (
        <>
          <h4 className="sv-informe-sub">Recomendaciones</h4>
          <ul className="sv-hallazgos">
            {informe.recomendaciones.map((r, i) => <li key={i} className="sv-hallazgo">{r}</li>)}
          </ul>
        </>
      )}

      <footer className="sv-informe-pie">
        <span className={`sv-confianza sv-confianza--${informe.confianza ?? 'media'}`}>
          Confianza {informe.confianza ?? 'media'}
        </span>
        {informe.base && <span className="sv-meta">{informe.base}</span>}
      </footer>
    </article>
  );
}
