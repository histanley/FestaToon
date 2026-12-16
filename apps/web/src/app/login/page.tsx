'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ApiClientError,
  loadStoredSession,
  loginOwner,
  registerOwner,
} from '../../lib/api-client';

export default function LoginPage() {
  const router = useRouter();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const session = loadStoredSession();
    if (session) {
      router.replace('/dashboard');
    }
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      if (mode === 'register') {
        await registerOwner({ name, email, password });
      } else {
        await loginOwner({ email, password });
      }
      router.push('/dashboard');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setError(err.message);
      } else {
        setError('Não foi possível conectar ao servidor da API');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="container" style={{ maxWidth: '480px' }}>
      <div style={{ marginBottom: '1rem' }}>
        <Link href="/" style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
          ← Voltar ao início
        </Link>
      </div>

      <section className="card">
        <span className="badge">Portal do Operador</span>
        <h1 style={{ marginTop: '0.75rem', marginBottom: '0.4rem' }}>
          {mode === 'login' ? 'Entrar no FestaToon' : 'Criar conta de operador'}
        </h1>
        <p style={{ color: 'var(--muted)', marginTop: 0, marginBottom: '1.25rem' }}>
          Gerencie seus eventos, códigos de acesso, QR Codes e telões ao vivo.
        </p>

        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1.25rem' }}>
          <button
            type="button"
            className={`btn ${mode === 'login' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
          >
            Entrar
          </button>
          <button
            type="button"
            className={`btn ${mode === 'register' ? 'btn-primary' : 'btn-secondary'}`}
            style={{ flex: 1 }}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
          >
            Criar conta
          </button>
        </div>

        {error && <div className="alert-error">{error}</div>}

        <form onSubmit={handleSubmit}>
          {mode === 'register' && (
            <div className="field">
              <label htmlFor="owner-name">Nome ou estúdio</label>
              <input
                id="owner-name"
                className="input"
                type="text"
                required
                minLength={2}
                placeholder="Ex.: Estúdio Alegria Eventos"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="owner-email">E-mail</label>
            <input
              id="owner-email"
              className="input"
              type="email"
              required
              placeholder="voce@suaempresa.com.br"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="owner-password">Senha</label>
            <input
              id="owner-password"
              className="input"
              type="password"
              required
              minLength={mode === 'register' ? 8 : 1}
              placeholder={mode === 'register' ? 'Mínimo de 8 caracteres' : 'Sua senha'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ width: '100%' }}
            disabled={submitting}
          >
            {submitting
              ? 'Processando...'
              : mode === 'login'
                ? 'Entrar no painel'
                : 'Cadastrar e acessar painel'}
          </button>
        </form>
      </section>
    </main>
  );
}
