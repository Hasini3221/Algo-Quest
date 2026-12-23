import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, CheckCircle2, Lock } from 'lucide-react';
import { AlgoZenithLogo } from '../components/AlgoZenithLogo';
import { api, ServerHealth } from '../lib/api';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

interface OrganiserLoginPageProps {
  onNavigate: (path: string) => void;
  onLoginSuccess: (organiser: { id: string; name: string; user_id: string }) => void;
}

export function OrganiserLoginPage({ onNavigate, onLoginSuccess }: OrganiserLoginPageProps) {
  const [identifier, setIdentifier] = useState('AlgoZenith');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [healthChecked, setHealthChecked] = useState(false);

  useEffect(() => {
    let active = true;
    api
      .health()
      .then((h) => {
        if (active) setHealth(h);
      })
      .catch(() => {
        if (active) setHealth(null);
      })
      .finally(() => {
        if (active) setHealthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const showSetupCard =
    healthChecked &&
    health !== null &&
    (!isSupabaseConfigured || !health.supabaseConfigured || !health.serverRoleConfigured);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (showSetupCard) {
      setError('Connect your Supabase environment variables before signing in.');
      return;
    }

    if (!identifier.trim() || !password) {
      setError('Enter both your organiser name or email and your password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.organiserLogin(identifier.trim(), password);
      if (supabase) {
        const { error: sessErr } = await supabase.auth.setSession({
          access_token: res.access_token,
          refresh_token: res.refresh_token,
        });
        if (sessErr) {
          throw new Error('Could not establish your browser session. Please try again.');
        }
      }
      onLoginSuccess(res.organiser);
      onNavigate('/organiser');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-teal-50/30 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-teal-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to ALGO QUEST
          </button>
          <span className="font-display text-sm font-semibold text-slate-900 whitespace-nowrap">
            Organiser Access
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-4 py-12">
        <div className="w-full max-w-md space-y-5">
          <div className="aq-card p-6 sm:p-8 bg-white space-y-6">
            <div className="flex flex-col items-center text-center gap-3">
              <AlgoZenithLogo height={72} />
              <div>
                <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
                  Organiser Login
                </h1>
                <p className="text-sm text-slate-600 mt-1">
                  Sign in with your authorised <span className="font-semibold text-slate-800">AlgoZenith</span> account
                </p>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="organiser-identifier"
                  className="block text-sm font-medium text-slate-700"
                >
                  Organiser Name or Email
                </label>
                <input
                  id="organiser-identifier"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="AlgoZenith or email@example.com"
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
                />
                {!health?.organiserAliasConfigured && (
                  <p className="text-xs text-slate-500">
                    Enter your Supabase Auth organiser email address unless{' '}
                    <code className="font-mono text-[11px]">ORGANISER_AUTH_EMAIL</code> is set on
                    the server.
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="organiser-password"
                  className="block text-sm font-medium text-slate-700"
                >
                  Password
                </label>
                <input
                  id="organiser-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-teal-500"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-teal-600 rounded-xl hover:bg-teal-700 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Lock className="w-4 h-4" />
                {submitting ? 'Verifying with Supabase…' : 'Sign In as AlgoZenith'}
              </button>
            </form>

            <p className="text-xs text-slate-500 text-center leading-relaxed">
              Authentication is verified directly against your Supabase Auth account and the{' '}
              <code className="font-mono text-[11px]">organisers</code> table. No credentials are
              stored in this app.
            </p>
          </div>

          {showSetupCard && (
            <div className="aq-card-flat p-5 bg-white space-y-3">
              <div className="text-sm font-semibold text-slate-900">
                Supabase connection required
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">
                Add your existing Supabase project variables to the environment to enable live
                authentication, question storage, QR registration, and Realtime multiplayer:
              </p>
              <ul className="space-y-1.5 text-xs">
                {[
                  { label: 'VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY', ok: isSupabaseConfigured },
                  {
                    label: 'SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY (server-only)',
                    ok: Boolean(health?.serverRoleConfigured),
                  },
                  {
                    label: 'ORGANISER_AUTH_EMAIL (optional, maps "AlgoZenith")',
                    ok: Boolean(health?.organiserAliasConfigured),
                  },
                ].map((item) => (
                  <li key={item.label} className="flex items-center gap-2 text-slate-700">
                    {item.ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    )}
                    <span className="font-mono text-[11px]">{item.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
