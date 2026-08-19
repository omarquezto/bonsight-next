'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

// Login de supervisor y gestión. Los operadores entran por /sesuveca/ingresar.

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    if (enviando) return;

    setEnviando(true);
    setError(null);

    try {
      const res = await fetch('/api/sesuveca/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo iniciar sesión.');
        setEnviando(false);
        return;
      }

      router.push('/sesuveca');
      router.refresh();
    } catch {
      setError('No se pudo conectar. Revisá tu conexión.');
      setEnviando(false);
    }
  }

  return (
    <div className="sv-auth">
      <div className="sv-auth-card">
        <h1 className="sv-auth-title">SESUVECA</h1>
        <p className="sv-auth-sub">Ingresá con tu cuenta para ver proyectos e informes.</p>

        {error && <p className="sv-error" role="alert">{error}</p>}

        <form onSubmit={onSubmit} noValidate>
          <div className="sv-field">
            <label className="sv-label" htmlFor="email">Email</label>
            <input
              id="email"
              className="sv-input"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              required
            />
          </div>

          <div className="sv-field">
            <label className="sv-label" htmlFor="password">Contraseña</label>
            <input
              id="password"
              className="sv-input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>

          <button className="sv-btn" type="submit" disabled={enviando}>
            {enviando ? 'Ingresando…' : 'Ingresar'}
          </button>
        </form>

        <p className="sv-auth-alt">
          ¿Vas a registrar datos de un experimento?{' '}
          <a href="/sesuveca/ingresar">Ingresá con tu código</a>
        </p>
      </div>
    </div>
  );
}
