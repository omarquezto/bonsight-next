/**
 * Los cinco medidores del resumen de dirección.
 *
 * Cuatro son fracciones calculadas en SQL. El de hipótesis es un juicio del
 * modelo, y por eso lleva marca visible: no puede leerse igual que "2 de 3
 * criterios", que es un conteo.
 */

const ESTADO_HIPOTESIS = {
  confirmandose: { etiqueta: 'Confirmándose', valor: 0.75 },
  en_duda: { etiqueta: 'En duda', valor: 0.4 },
  refutada: { etiqueta: 'No se sostiene', valor: 0.15 },
  sin_evidencia: { etiqueta: 'Sin evidencia todavía', valor: 0 },
};

export default function Medidores({ medidores, hipotesis }) {
  const h = hipotesis ? ESTADO_HIPOTESIS[hipotesis.estado] : null;

  const lista = [
    h && {
      clave: 'hipotesis',
      etiqueta: 'Hipótesis',
      valor: h.valor,
      detalle: hipotesis.detalle || h.etiqueta,
      titulo: h.etiqueta,
      origen: 'ia',
    },
    { ...medidores.exito, titulo: medidores.exito.detalle },
    { ...medidores.ejecucion, titulo: medidores.ejecucion.detalle },
    { ...medidores.conocimiento, titulo: medidores.conocimiento.detalle },
    { ...medidores.documentacion, titulo: medidores.documentacion.detalle },
  ].filter(Boolean);

  return (
    <div className="sv-medidores">
      {lista.map((m) => (
        <div key={m.clave} className="sv-medidor">
          <span className="sv-medidor-label">
            {m.etiqueta}
            {/* Lo que juzga el modelo se distingue de lo que se cuenta. */}
            {m.origen === 'ia' && <span className="sv-medidor-ia" title="Lectura de la IA">IA</span>}
          </span>

          <span className="sv-medidor-barra">
            <span
              className={`sv-medidor-relleno${m.origen === 'ia' ? ' sv-medidor-relleno--ia' : ''}`}
              style={{ width: `${Math.round(m.valor * 100)}%` }}
            />
          </span>

          <span className={`sv-medidor-detalle${m.sinDatos ? ' sv-medidor-detalle--vacio' : ''}`}>
            {m.titulo}
          </span>
        </div>
      ))}
    </div>
  );
}
