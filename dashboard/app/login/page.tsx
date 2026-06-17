'use client';

import { useState, FormEvent } from 'react';
import { useAuth } from '../contexts/AuthContext';

type Mode = 'login' | 'signup';

// Common passwords blocked by CMS policy
const COMMON_PASSWORDS = new Set([
  'password','password1','Password1','12345678','123456789','87654321',
  'qwerty123','qwerty','abc123','letmein','welcome','welcome1',
  'admin','admin123','root','toor','monkey','dragon','master',
  'sunshine','princess','shadow','superman','batman','iloveyou',
  'trustno1','hello123','passw0rd','p@ssword','p@ssw0rd','changeme','temp1234',
]);

function PasswordStrength({ password }: { password: string }) {
  const checks = [
    { label: '12+ characters',         ok: password.length >= 12 },
    { label: 'Uppercase (A–Z)',         ok: /[A-Z]/.test(password) },
    { label: 'Lowercase (a–z)',         ok: /[a-z]/.test(password) },
    { label: 'Number (0–9)',            ok: /[0-9]/.test(password) },
    { label: 'Special character (!@#…)', ok: /[^A-Za-z0-9]/.test(password) },
  ];
  const isCommon = COMMON_PASSWORDS.has(password.toLowerCase());
  const passed = checks.filter(c => c.ok).length;
  const score = isCommon ? 0 : passed;

  const barColors = ['#f87171', '#f87171', '#f87171', '#fb923c', '#facc15', '#34d399'];
  const strengthLabels = ['', 'Weak', 'Weak', 'Fair', 'Almost', 'Strong'];

  if (!password) return null;
  return (
    <div style={{ marginTop: 10 }}>
      {/* Progress bars */}
      <div style={{ display: 'flex', gap: 4, marginBottom: 10 }}>
        {[0, 1, 2, 3, 4].map(i => (
          <div key={i} style={{
            flex: 1, height: 3, borderRadius: 2,
            background: i < score ? barColors[score] : 'rgba(255,255,255,0.1)',
            transition: 'background 0.25s',
          }} />
        ))}
      </div>

      {/* Checklist */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {checks.map(c => (
          <span key={c.label} style={{
            fontSize: 11, display: 'flex', alignItems: 'center', gap: 6,
            color: c.ok ? '#34d399' : 'rgba(255,255,255,0.3)',
            transition: 'color 0.2s',
          }}>
            <span style={{
              width: 14, height: 14, borderRadius: '50%', flexShrink: 0,
              border: `1.5px solid ${c.ok ? '#34d399' : 'rgba(255,255,255,0.15)'}`,
              background: c.ok ? 'rgba(52,211,153,0.15)' : 'transparent',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 9, transition: 'all 0.2s',
            }}>{c.ok ? '✓' : ''}</span>
            {c.label}
          </span>
        ))}
        {isCommon && (
          <span style={{ fontSize: 11, color: '#f87171', display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 14, height: 14, borderRadius: '50%', border: '1.5px solid #f87171', background: 'rgba(248,113,113,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 9, flexShrink: 0 }}>✕</span>
            Too common — choose a less predictable password
          </span>
        )}
      </div>

      {/* Strength label */}
      {score > 0 && (
        <div style={{ marginTop: 8, fontSize: 11, fontWeight: 600, color: barColors[score] }}>
          {strengthLabels[score]}{score === 5 ? ' — meets all requirements' : ''}
        </div>
      )}
    </div>
  );
}

export default function LoginPage() {
  const { login, signup } = useAuth();
  const [mode, setMode] = useState<Mode>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const switchMode = (m: Mode) => {
    setMode(m);
    setError('');
    setPassword('');
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        await login(email, password);
      } else {
        await signup(email, password, displayName);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--page-bg)',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px 16px',
      fontFamily: '"SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif',
    }}>
      {/* Subtle radial glow */}
      <div style={{
        position: 'fixed', inset: 0, pointerEvents: 'none',
        background: 'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(99,102,241,0.12) 0%, transparent 70%)',
      }} />

      <div style={{ width: '100%', maxWidth: 420, position: 'relative' }}>

        {/* Logo */}
        <div style={{ textAlign: 'center', marginBottom: 36 }}>
          <div style={{
            width: 48, height: 48, borderRadius: 14, margin: '0 auto 14px',
            background: 'linear-gradient(135deg, var(--accent), var(--accent-light))',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 22, boxShadow: '0 8px 24px rgba(99,102,241,0.3)',
          }}>⚡</div>
          <h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: '-0.5px', color: '#f0f0f2', margin: 0 }}>Momentum</h1>
          <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.35)', marginTop: 4 }}>Your personal productivity tracker</p>
        </div>

        {/* Card */}
        <div style={{
          background: 'rgba(255,255,255,0.04)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 20,
          padding: '28px 28px 32px',
          backdropFilter: 'blur(12px)',
        }}>

          {/* Tab switcher */}
          <div style={{
            display: 'flex', background: 'rgba(255,255,255,0.05)', borderRadius: 10,
            padding: 3, marginBottom: 28, gap: 3,
          }}>
            {(['login', 'signup'] as const).map(m => (
              <button key={m} onClick={() => switchMode(m)} style={{
                flex: 1, padding: '8px 0', borderRadius: 8, border: 'none', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: 13, fontWeight: 500,
                background: mode === m ? 'rgba(255,255,255,0.1)' : 'transparent',
                color: mode === m ? '#f0f0f2' : 'rgba(255,255,255,0.4)',
                transition: 'all 0.15s',
              }}>
                {m === 'login' ? 'Sign in' : 'Create account'}
              </button>
            ))}
          </div>

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>

            {/* Display name (signup only) */}
            {mode === 'signup' && (
              <div>
                <label style={{ display: 'block', fontSize: 12, color: 'rgba(255,255,255,0.45)', marginBottom: 6, fontWeight: 500 }}>
                  Display name
                </label>
                <input
                  value={displayName}
                  onChange={e => setDisplayName(e.target.value)}
                  placeholder="Your name"
                  autoComplete="name"
                  style={inputStyle}
                />
              </div>
            )}

            {/* Email */}
            <div>
              <label style={{ display: 'block', fontSize: 12, color: 'rgba(255,255,255,0.45)', marginBottom: 6, fontWeight: 500 }}>
                Email
              </label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="you@example.com"
                required
                autoComplete="email"
                style={inputStyle}
              />
            </div>

            {/* Password */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                <label style={{ fontSize: 12, color: 'rgba(255,255,255,0.45)', fontWeight: 500 }}>Password</label>
                {mode === 'login' && (
                  <span style={{ fontSize: 12, color: 'rgba(99,102,241,0.8)', cursor: 'pointer' }}>Forgot password?</span>
                )}
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  placeholder={mode === 'signup' ? '12+ chars, uppercase, number, special char' : '••••••••'}
                  required
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  style={{ ...inputStyle, paddingRight: 42 }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(v => !v)}
                  style={{
                    position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)',
                    background: 'none', border: 'none', cursor: 'pointer',
                    color: 'rgba(255,255,255,0.3)', fontSize: 14, padding: 0,
                  }}
                >
                  {showPassword ? '🙈' : '👁'}
                </button>
              </div>
              {mode === 'signup' && <PasswordStrength password={password} />}
            </div>

            {/* Error message */}
            {error && (
              <div style={{
                background: 'rgba(248,113,113,0.1)', border: '1px solid rgba(248,113,113,0.25)',
                borderRadius: 8, padding: '10px 14px',
                fontSize: 13, color: '#fca5a5', lineHeight: 1.5,
              }}>
                {error}
              </div>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={loading}
              style={{
                marginTop: 4, width: '100%', padding: '12px 0',
                borderRadius: 10, border: 'none', cursor: loading ? 'not-allowed' : 'pointer',
                fontFamily: 'inherit', fontSize: 14, fontWeight: 600,
                background: loading ? 'rgba(99,102,241,0.5)' : 'var(--accent)',
                color: '#fff',
                boxShadow: loading ? 'none' : '0 4px 16px rgba(99,102,241,0.3)',
                transition: 'all 0.15s',
              }}
            >
              {loading ? '...' : mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          {/* Footer note */}
          <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.2)', textAlign: 'center', marginTop: 20, lineHeight: 1.6 }}>
            {mode === 'login'
              ? "Don't have an account? "
              : 'Already have an account? '}
            <span
              onClick={() => switchMode(mode === 'login' ? 'signup' : 'login')}
              style={{ color: 'rgba(99,102,241,0.8)', cursor: 'pointer', textDecoration: 'underline' }}
            >
              {mode === 'login' ? 'Create one' : 'Sign in'}
            </span>
          </p>
        </div>

        {/* Security note */}
        <p style={{ fontSize: 11, color: 'rgba(255,255,255,0.15)', textAlign: 'center', marginTop: 20, lineHeight: 1.6 }}>
          🔒 Passwords are bcrypt-hashed. Sessions use short-lived JWTs with rotating refresh tokens.
        </p>
      </div>
    </div>
  );
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '10px 14px',
  borderRadius: 9,
  fontSize: 14,
  fontFamily: '"SF Pro Display", -apple-system, BlinkMacSystemFont, sans-serif',
  background: 'rgba(255,255,255,0.06)',
  border: '1px solid rgba(255,255,255,0.1)',
  color: '#f0f0f2',
  outline: 'none',
  boxSizing: 'border-box',
  transition: 'border-color 0.15s',
};
