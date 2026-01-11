import { FormEvent, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import type { Location } from 'react-router-dom';

import { useAuth } from '@/modules/auth/AuthProvider';

type LocationState = {
  from?: Location;
};

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as LocationState | null;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login(email.trim(), password);
      const redirectTo = state?.from?.pathname ?? '/';
      navigate(redirectTo, { replace: true });
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'response' in err
          ? (err as { response?: { data?: { message?: string | string[] } } }).response?.data?.message
          : null;
      if (Array.isArray(message)) {
        setError(message.join(', '));
      } else if (typeof message === 'string') {
        setError(message);
      } else {
        setError('Connexion impossible.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <section style={{ maxWidth: 420, margin: '64px auto', background: '#fff', padding: 24, borderRadius: 12 }}>
      <h2 style={{ marginTop: 0 }}>Connexion</h2>
      <p style={{ marginTop: 0, color: '#475569' }}>Accedez au CRM avec votre compte.</p>
      <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 12 }}>
        <label style={{ display: 'grid', gap: 6 }}>
          Email
          <input
            type="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            required
          />
        </label>
        <label style={{ display: 'grid', gap: 6 }}>
          Mot de passe
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </label>
        {error ? <p style={{ color: '#b91c1c', margin: 0 }}>{error}</p> : null}
        <button type="submit" disabled={isSubmitting}>
          Se connecter
        </button>
      </form>
    </section>
  );
}
