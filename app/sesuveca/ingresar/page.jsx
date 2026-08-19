'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';

// Ingreso del operador: código compartido + nombre. Sin cuenta ni contraseña
// (RF-01), pero queda identificado en cada registro que carga (RF-04).
//
// El nombre se recuerda en el dispositivo para que no lo tenga que escribir
// cada vez. La sesión igual vive en la cookie: esto es comodidad, no identidad.
const NOMBRE_KEY = 'sesuveca:operador:nombre';

export default function IngresarPage() {
  const router = useRouter();
  const [codigo, setCodigo] = useState('');
  const [nombre, setNombre] = useState('');
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  useEffect(() => {
    try {
      const guardado = localStorage.getItem(NOMBRE_KEY);
      if (guardado) setNombre(guardado);
    } catch {
      // localStorage puede fallar en modo privado — no es crítico.
    }
  }, []);

  async function onSubmit(e) {
    e.preventDefault();
    if (enviando) return;

    setEnviando(true);
    setError(null);

    try {
      const res = await fetch('/api/sesuveca/auth/operador', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ codigo, nombre }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo ingresar.');
        setEnviando(false);
        return;
      }

      try {
        localStorage.setItem(NOMBRE_KEY, data.user.nombre);
      } catch { /* sin persistencia, pero la sesión ya está creada */ }

      router.push('/sesuveca/registro');
      router.refresh();
    } catch {
      setError('No se pudo conectar. Revisá tu conexión.');
      setEnviando(false);
    }
  }

  return (
    <div className="sv-auth">
      <div className="sv-auth-card">
        <h1 className="sv-auth-title">Registro de experimentos</h1>
        <p className="sv-auth-sub">Escribí el código que te dieron y tu nombre.</p>

        {error && <p className="sv-error" role="alert">{error}</p>}

        <form onSubmit={onSubmit} noValidate>
          <div className="sv-field">
            <label className="sv-label" htmlFor="codigo">Código</label>
            <input
              id="codigo"
              className="sv-input sv-input--code"
              type="text"
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              autoCorrect="off"
              spellCheck={false}
              required
            />
          </div>

          <div className="sv-field">
            <label className="sv-label" htmlFor="nombre">Tu nombre</label>
            <input
              id="nombre"
              className="sv-input"
              type="text"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              autoComplete="name"
              required
            />
          </div>

          <button className="sv-btn" type="submit" disabled={enviando}>
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>

        <p className="sv-auth-alt">
          Escribí siempre tu nombre igual, así tus registros quedan juntos.
        </p>
      </div>
    </div>
  );
}
