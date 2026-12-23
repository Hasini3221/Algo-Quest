import React, { useCallback, useEffect, useState } from 'react';
import { api } from './lib/api';
import { supabase } from './lib/supabase';
import { JoinGamePage } from './pages/JoinGamePage';
import { LandingPage } from './pages/LandingPage';
import { LobbyPage } from './pages/LobbyPage';
import { OrganiserDashboardPage } from './pages/OrganiserDashboardPage';
import { OrganiserLoginPage } from './pages/OrganiserLoginPage';
import { PlayGamePage } from './pages/PlayGamePage';

interface OrganiserIdentity {
  id: string;
  name: string;
  user_id: string;
}

function parseRoute(pathname: string): {
  view: 'landing' | 'login' | 'organiser' | 'join' | 'lobby' | 'play';
  roomCode?: string;
} {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/login') return { view: 'login' };
  if (clean === '/organiser' || clean.startsWith('/organiser/')) return { view: 'organiser' };
  if (clean === '/join') return { view: 'join' };
  const joinMatch = clean.match(/^\/join\/([^/]+)$/i);
  if (joinMatch) return { view: 'join', roomCode: decodeURIComponent(joinMatch[1]) };
  const lobbyMatch = clean.match(/^\/lobby\/([^/]+)$/i);
  if (lobbyMatch) return { view: 'lobby', roomCode: decodeURIComponent(lobbyMatch[1]) };
  const playMatch = clean.match(/^\/play\/([^/]+)$/i);
  if (playMatch) return { view: 'play', roomCode: decodeURIComponent(playMatch[1]) };
  return { view: 'landing' };
}

export default function App() {
  const [pathname, setPathname] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [organiser, setOrganiser] = useState<OrganiserIdentity | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const navigate = useCallback((nextPath: string) => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setPathname(nextPath);
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const onPop = () => setPathname(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Verify existing Supabase Auth session belongs to the organisers table
  useEffect(() => {
    let active = true;
    async function verifySession() {
      if (!supabase) {
        if (active) setCheckingAuth(false);
        return;
      }
      try {
        const { data } = await supabase.auth.getSession();
        if (data.session?.access_token) {
          const res = await api.verifyOrganiser();
          if (active) setOrganiser(res.organiser);
        }
      } catch {
        if (active) setOrganiser(null);
      } finally {
        if (active) setCheckingAuth(false);
      }
    }
    verifySession();

    const sub = supabase?.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        setOrganiser(null);
      }
    });

    return () => {
      active = false;
      sub?.data.subscription.unsubscribe();
    };
  }, []);

  const route = parseRoute(pathname);

  if (route.view === 'organiser') {
    if (checkingAuth) {
      return (
        <div className="min-h-screen bg-white flex items-center justify-center text-sm text-slate-500">
          Verifying organiser access…
        </div>
      );
    }
    if (!organiser) {
      return (
        <OrganiserLoginPage
          onNavigate={navigate}
          onLoginSuccess={(org) => setOrganiser(org)}
        />
      );
    }
    return (
      <OrganiserDashboardPage
        organiser={organiser}
        onNavigate={navigate}
        onSignOut={() => setOrganiser(null)}
      />
    );
  }

  if (route.view === 'login') {
    if (organiser) {
      return (
        <OrganiserDashboardPage
          organiser={organiser}
          onNavigate={navigate}
          onSignOut={() => setOrganiser(null)}
        />
      );
    }
    return (
      <OrganiserLoginPage
        onNavigate={navigate}
        onLoginSuccess={(org) => setOrganiser(org)}
      />
    );
  }

  if (route.view === 'join') {
    return <JoinGamePage initialRoomCode={route.roomCode} onNavigate={navigate} />;
  }

  if (route.view === 'lobby' && route.roomCode) {
    return <LobbyPage roomCode={route.roomCode} onNavigate={navigate} />;
  }

  if (route.view === 'play' && route.roomCode) {
    return <PlayGamePage roomCode={route.roomCode} onNavigate={navigate} />;
  }

  return (
    <LandingPage
      onNavigate={navigate}
      isOrganiserSignedIn={Boolean(organiser)}
    />
  );
}
