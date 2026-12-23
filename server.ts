import crypto from 'crypto';
import dotenv from 'dotenv';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { createServer as createViteServer } from 'vite';
import { z } from 'zod';
import {
  BOARD_LENGTH,
  BOARD_TILES,
  DEFAULT_SPECIAL_TILE_CONFIG,
  TEAM_TOKEN_COLORS,
  isActiveGameStatus,
  isQuestionTile,
} from './src/lib/board.ts';
import type {
  GameRecord,
  GameResultRecord,
  GameStateRecord,
  LastGameEvent,
  PublicQuestion,
  QuestionCategory,
  SpecialTileConfig,
  TeamRecord,
} from './src/types/game.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const SUPABASE_URL = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '')
  .trim()
  .replace(/\/rest\/v1\/?$/i, '')
  .replace(/\/+$/, '');
const SUPABASE_ANON_KEY = (
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  ''
).trim();
function normalizeSecretEnv(raw: string | undefined, varName?: string): string {
  let value = (raw || '').trim();
  if (!value) return '';
  if (varName) {
    const prefix = new RegExp(`^${varName}\\s*=\\s*`);
    value = value.replace(prefix, '').trim();
  }
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1).trim();
  }
  value = value.replace(/^Bearer\s+/i, '').trim();
  return value;
}

type ServiceRoleKeyFormat =
  | 'missing'
  | 'valid_secret'
  | 'valid_service_role_jwt'
  | 'publishable_key'
  | 'anon_jwt'
  | 'unrecognized_format';

function classifyServiceRoleKey(key: string): ServiceRoleKeyFormat {
  if (!key) return 'missing';
  if (key.startsWith('sb_secret_')) return 'valid_secret';
  if (key.startsWith('sb_publishable_')) return 'publishable_key';
  const parts = key.split('.');
  if (parts.length !== 3) return 'unrecognized_format';
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (payload?.role === 'service_role') return 'valid_service_role_jwt';
    if (payload?.role === 'anon') return 'anon_jwt';
    return 'unrecognized_format';
  } catch {
    return 'unrecognized_format';
  }
}

const SUPABASE_SERVICE_ROLE_KEY = normalizeSecretEnv(
  process.env.SUPABASE_SERVICE_ROLE_KEY,
  'SUPABASE_SERVICE_ROLE_KEY'
);
const SERVICE_ROLE_KEY_FORMAT = classifyServiceRoleKey(SUPABASE_SERVICE_ROLE_KEY);
const ORGANISER_AUTH_EMAIL = normalizeSecretEnv(process.env.ORGANISER_AUTH_EMAIL, 'ORGANISER_AUTH_EMAIL');
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const hasSupabaseClient = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
const hasServerRole = Boolean(SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY);

const supabaseAdmin: SupabaseClient | null = hasServerRole
  ? createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

// Non-secret runtime verification status for SUPABASE_SERVICE_ROLE_KEY.
// Only ever trusts keys that either match sb_secret_.../service_role JWT format OR pass Supabase's auth.admin check.
let serviceRoleVerifyState: 'pending' | 'verified' | 'rejected' | 'skipped' =
  !supabaseAdmin || SERVICE_ROLE_KEY_FORMAT === 'publishable_key' || SERVICE_ROLE_KEY_FORMAT === 'anon_jwt'
    ? 'skipped'
    : 'pending';
let serviceRoleVerifyHttpStatus: number | null = null;
let serviceRoleVerifyPromise: Promise<boolean> | null = null;

async function verifyServiceRoleKeyOnce(): Promise<boolean> {
  if (!supabaseAdmin) return false;
  if (SERVICE_ROLE_KEY_FORMAT === 'publishable_key' || SERVICE_ROLE_KEY_FORMAT === 'anon_jwt') {
    return false;
  }
  if (serviceRoleVerifyState === 'verified') return true;
  if (serviceRoleVerifyState === 'rejected') return false;
  if (!serviceRoleVerifyPromise) {
    serviceRoleVerifyPromise = (async () => {
      try {
        const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?page=1&per_page=1`, {
          method: 'GET',
          headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
          },
        });
        serviceRoleVerifyHttpStatus = res.status;
        if (res.ok) {
          serviceRoleVerifyState = 'verified';
          return true;
        }
        serviceRoleVerifyState = 'rejected';
        console.warn(
          `[supabase-config] SUPABASE_SERVICE_ROLE_KEY verification rejected by Supabase (HTTP ${res.status}, format=${SERVICE_ROLE_KEY_FORMAT})`
        );
        return false;
      } catch (err) {
        serviceRoleVerifyState = 'rejected';
        console.warn(
          `[supabase-config] SUPABASE_SERVICE_ROLE_KEY verification failed:`,
          err instanceof Error ? err.message : 'network error'
        );
        return false;
      }
    })();
  }
  return serviceRoleVerifyPromise;
}

if (supabaseAdmin && serviceRoleVerifyState === 'pending') {
  void verifyServiceRoleKeyOnce();
}

const supabaseAuthClient: SupabaseClient | null = hasSupabaseClient
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    })
  : null;

// Per-game in-process mutex to prevent concurrent turn races on single instance
const gameLocks = new Map<string, Promise<unknown>>();
async function withGameLock<T>(gameId: string, fn: () => Promise<T>): Promise<T> {
  const prev = gameLocks.get(gameId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  gameLocks.set(gameId, prev.then(() => current));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (gameLocks.get(gameId) === current) {
      gameLocks.delete(gameId);
    }
  }
}

function getAdmin(res: Response): SupabaseClient | null {
  const priv = getPrivilegedAdmin();
  if (!priv) {
    let error =
      'A valid Supabase secret key (sb_secret_... or service_role JWT) is required in SUPABASE_SERVICE_ROLE_KEY for server-side gameplay mutations. Your publishable key belongs in VITE_SUPABASE_ANON_KEY.';
    if (SERVICE_ROLE_KEY_FORMAT === 'publishable_key') {
      error =
        'SUPABASE_SERVICE_ROLE_KEY currently holds a Supabase publishable key (sb_publishable_...). Replace it in Secrets with your server-only secret key (sb_secret_... or legacy service_role JWT) from Supabase Project Settings → API Keys.';
    } else if (SERVICE_ROLE_KEY_FORMAT === 'anon_jwt') {
      error =
        'SUPABASE_SERVICE_ROLE_KEY currently holds a Supabase anon JWT instead of a service_role key. Replace it in Secrets with your server-only service_role JWT or sb_secret_... key.';
    } else if (SERVICE_ROLE_KEY_FORMAT === 'unrecognized_format') {
      error =
        serviceRoleVerifyState === 'rejected'
          ? `SUPABASE_SERVICE_ROLE_KEY was received by the server, but its value is not a valid Supabase secret key and was rejected by Supabase (HTTP ${serviceRoleVerifyHttpStatus ?? 'error'}). Paste the full sb_secret_... or legacy service_role JWT into Secrets and restart the server.`
          : 'SUPABASE_SERVICE_ROLE_KEY is set, but its value is not a valid Supabase secret key (expected sb_secret_... or a JWT with role "service_role"). Check the value stored in Secrets.';
    }
    res.status(503).json({ error });
    return null;
  }
  return priv;
}

function getPublicReadClient(res: Response): SupabaseClient | null {
  const client = getPrivilegedAdmin() ?? supabaseAuthClient;
  if (!client) {
    res.status(503).json({
      error: 'Supabase URL and publishable key are not configured.',
    });
    return null;
  }
  return client;
}

// Secure HMAC-signed player session cookies
const TEAM_COOKIE_NAME = 'aq_team_session';

interface TeamSessionPayload {
  teamId: string;
  gameId: string;
  roomCode: string;
  iat: number;
}

function signSession(payload: TeamSessionPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySession(token: string | undefined): TeamSessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (
      typeof parsed?.teamId === 'string' &&
      typeof parsed?.gameId === 'string' &&
      typeof parsed?.roomCode === 'string'
    ) {
      return parsed as TeamSessionPayload;
    }
    return null;
  } catch {
    return null;
  }
}

function parseCookies(req: Request): Record<string, string> {
  const raw = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!raw) return out;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    out[key] = val;
  }
  return out;
}

function readTeamSessions(req: Request): Record<string, string> {
  const cookies = parseCookies(req);
  const raw = cookies[TEAM_COOKIE_NAME];
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function setTeamSessionCookie(req: Request, res: Response, roomCode: string, token: string): void {
  const current = readTeamSessions(req);
  current[roomCode.toUpperCase()] = token;
  const serialized = encodeURIComponent(JSON.stringify(current));
  res.setHeader(
    'Set-Cookie',
    `${TEAM_COOKIE_NAME}=${serialized}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned; Max-Age=86400`
  );
}

function getTeamSessionForRoom(req: Request, roomCode: string): TeamSessionPayload | null {
  const sessions = readTeamSessions(req);
  const token = sessions[roomCode.toUpperCase()];
  const payload = verifySession(token);
  if (!payload || payload.roomCode.toUpperCase() !== roomCode.toUpperCase()) {
    return null;
  }
  return payload;
}

// CSRF guard for cookie-authenticated state-changing endpoints
function requireCsrfHeader(req: Request, res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const requestedWith = req.headers['x-requested-with'];
  if (requestedWith === 'ALGO-QUEST') {
    next();
    return;
  }
  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host.split(',')[0].trim()) {
        next();
        return;
      }
    } catch {
      // fall through to reject
    }
  }
  res.status(403).json({ error: 'Cross-site request blocked' });
}

interface OrganiserAuth {
  userId: string;
  organiser: { id: string; name: string; user_id: string };
  client: SupabaseClient;
}

function isLikelyServiceRoleKey(key: string): boolean {
  const fmt = classifyServiceRoleKey(key);
  return fmt === 'valid_secret' || fmt === 'valid_service_role_jwt';
}

function createUserScopedClient(accessToken: string): SupabaseClient | null {
  if (!hasSupabaseClient) return null;
  return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
}

function getPrivilegedAdmin(): SupabaseClient | null {
  if (!supabaseAdmin) return null;
  if (SERVICE_ROLE_KEY_FORMAT === 'publishable_key' || SERVICE_ROLE_KEY_FORMAT === 'anon_jwt') {
    return null;
  }
  if (isLikelyServiceRoleKey(SUPABASE_SERVICE_ROLE_KEY)) {
    return supabaseAdmin;
  }
  if (serviceRoleVerifyState === 'verified') {
    return supabaseAdmin;
  }
  return null;
}

interface OrganiserLookupResult {
  ok: true;
  organiser: { id: string; name: string; user_id: string };
}
interface OrganiserLookupFailure {
  ok: false;
  status: number;
  error: string;
}

async function lookupOrganiserByUserId(
  _admin: SupabaseClient | null,
  userId: string,
  userAccessToken?: string
): Promise<OrganiserLookupResult | OrganiserLookupFailure> {
  const privAdmin = getPrivilegedAdmin();
  const userClient = userAccessToken ? createUserScopedClient(userAccessToken) : null;
  const queryClient = privAdmin ?? userClient;

  if (!queryClient) {
    return {
      ok: false,
      status: 503,
      error: 'Supabase connection is not configured properly.',
    };
  }

  let { data: rows, error: orgErr } = await queryClient
    .from('organisers')
    .select('id, name, user_id')
    .eq('user_id', userId)
    .limit(2);

  // If the service-role client failed (e.g. rotated/wrong-project key) and we have a verified user JWT,
  // retry strictly under the user's own RLS policy (user_id = auth.uid()).
  if (orgErr && privAdmin && userClient) {
    console.warn(
      `[organiser-auth] service-role lookup failed (${orgErr.code || 'ERR'}: ${orgErr.message}); retrying under user JWT + RLS`
    );
    const retry = await userClient
      .from('organisers')
      .select('id, name, user_id')
      .eq('user_id', userId)
      .limit(2);
    rows = retry.data;
    orgErr = retry.error;
  }

  if (orgErr) {
    console.warn(
      `[organiser-auth] organisers lookup returned ${orgErr.code || 'DB_ERROR'}: ${orgErr.message}`
    );
    return {
      ok: false,
      status: 500,
      error: `Could not query the organisers table (${orgErr.code || 'DB_ERROR'}): ${orgErr.message}`,
    };
  }

  if (rows && rows.length > 1) {
    return {
      ok: false,
      status: 409,
      error: 'Multiple organiser records match this account. Keep only one record for this user_id.',
    };
  }

  if (rows && rows.length === 1) {
    const row = rows[0] as { id: string; name: string; user_id: string };
    if (row.user_id !== userId) {
      return {
        ok: false,
        status: 403,
        error: 'Authenticated account is not listed in the organisers table.',
      };
    }
    return { ok: true, organiser: row };
  }

  // Zero rows matched. If privileged admin is available, safely check whether any row exists for diagnostics.
  if (privAdmin) {
    const { data: anyRows, error: anyErr } = await privAdmin
      .from('organisers')
      .select('id, name, user_id')
      .limit(5);

    if (!anyErr && anyRows && anyRows.length > 0) {
      const uidPrefix = userId.slice(0, 8);
      const idMatch = anyRows.some((r) => r.id === userId);
      if (idMatch) {
        return {
          ok: false,
          status: 403,
          error:
            'Mismatch found: your Auth user ID matches organisers.id instead of organisers.user_id. Update the user_id column on the existing AlgoZenith row.',
        };
      }
      const anyNull = anyRows.some((r) => !r.user_id);
      return {
        ok: false,
        status: 403,
        error: anyNull
          ? 'Authenticated account does not match organisers.user_id (one or more organiser rows have a NULL user_id).'
          : `Authenticated account (UID starting with ${uidPrefix}) does not match any organisers.user_id value in the database.`,
      };
    }
  }

  return {
    ok: false,
    status: 403,
    error: privAdmin
      ? 'Authenticated account is not listed in the organisers table.'
      : 'No matching organiser row was visible for your account under RLS. Confirm public.organisers.user_id matches your Auth UID and that the organisers_read_own RLS policy is enabled (or set a valid secret key in SUPABASE_SERVICE_ROLE_KEY).',
  };
}

async function requireOrganiser(req: Request, res: Response): Promise<OrganiserAuth | null> {
  const verifier = getPrivilegedAdmin() ?? supabaseAuthClient;
  if (!verifier) {
    res.status(503).json({ error: 'Supabase connection is not configured.' });
    return null;
  }

  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    res.status(401).json({ error: 'Organiser sign-in required.' });
    return null;
  }

  const token = match[1].trim();
  const { data: userData, error: userErr } = await verifier.auth.getUser(token);
  if (userErr || !userData?.user) {
    res.status(401).json({ error: 'Your organiser session is invalid or expired.' });
    return null;
  }

  const lookup = await lookupOrganiserByUserId(getPrivilegedAdmin(), userData.user.id, token);
  if (!lookup.ok) {
    res.status(lookup.status).json({ error: lookup.error });
    return null;
  }

  const client = getPrivilegedAdmin() ?? createUserScopedClient(token);
  if (!client) {
    res.status(503).json({ error: 'Supabase connection is not configured.' });
    return null;
  }

  return { userId: userData.user.id, organiser: lookup.organiser, client };
}

function generateRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += alphabet[crypto.randomInt(0, alphabet.length)];
  }
  return code;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function normalizeCorrectOption(raw: unknown, options: string[]): number {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw < options.length) {
    return raw;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    const asNum = Number(trimmed);
    if (Number.isInteger(asNum) && asNum >= 0 && asNum < options.length) {
      return asNum;
    }
    const letterIdx = ['A', 'B', 'C', 'D'].indexOf(trimmed.toUpperCase());
    if (letterIdx >= 0 && letterIdx < options.length) {
      return letterIdx;
    }
    const textIdx = options.findIndex((o) => o.trim().toLowerCase() === trimmed.toLowerCase());
    if (textIdx >= 0) return textIdx;
  }
  return 0;
}

function normalizeOptions(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? ''));
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.map((item) => String(item ?? ''));
    } catch {
      return [];
    }
  }
  return [];
}

function parseSpecialConfig(raw: unknown): SpecialTileConfig {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const outcomes = Array.isArray(obj.lucky_wheel_outcomes)
    ? obj.lucky_wheel_outcomes.map((n) => Number(n)).filter((n) => Number.isFinite(n))
    : DEFAULT_SPECIAL_TILE_CONFIG.lucky_wheel_outcomes;
  return {
    treasure_min_coins: Number.isFinite(Number(obj.treasure_min_coins))
      ? Number(obj.treasure_min_coins)
      : DEFAULT_SPECIAL_TILE_CONFIG.treasure_min_coins,
    treasure_max_coins: Number.isFinite(Number(obj.treasure_max_coins))
      ? Number(obj.treasure_max_coins)
      : DEFAULT_SPECIAL_TILE_CONFIG.treasure_max_coins,
    bonus_coins: Number.isFinite(Number(obj.bonus_coins))
      ? Number(obj.bonus_coins)
      : DEFAULT_SPECIAL_TILE_CONFIG.bonus_coins,
    start_bonus_coins: Number.isFinite(Number(obj.start_bonus_coins))
      ? Number(obj.start_bonus_coins)
      : DEFAULT_SPECIAL_TILE_CONFIG.start_bonus_coins,
    lucky_wheel_outcomes:
      outcomes.length > 0 ? outcomes : DEFAULT_SPECIAL_TILE_CONFIG.lucky_wheel_outcomes,
  };
}

type PublicSnapshotData = {
  game: GameRecord;
  teams: TeamRecord[];
  gameState: GameStateRecord | null;
  currentQuestion: PublicQuestion | null;
  results: GameResultRecord[];
  serverTime: string;
  totalConfiguredQuestions: number;
};

type GameLookupResult =
  | { ok: true; game: GameRecord }
  | { ok: false; status: number; error: string };

type PublicSnapshotResult =
  | { ok: true; snapshot: PublicSnapshotData }
  | { ok: false; status: number; error: string };

function normalizeRoomCode(raw: string): string {
  return raw.trim().toUpperCase();
}

function isMissingRpcError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  return (
    err.code === 'PGRST202' ||
    err.code === '42883' ||
    /lookup_game_by_room_code/i.test(err.message || '')
  );
}

async function findGameByRoomCode(
  admin: SupabaseClient,
  rawRoomCode: string
): Promise<GameLookupResult> {
  const normalized = normalizeRoomCode(rawRoomCode);
  if (!normalized) {
    return { ok: false, status: 400, error: 'Enter a room code to join a game.' };
  }

  // Look up room metadata strictly through the SECURITY DEFINER RPC (never direct public.games SELECT)
  const { data: rpcRows, error: rpcErr } = await admin.rpc('lookup_game_by_room_code', {
    p_room_code: normalized,
  });

  if (rpcErr) {
    console.error('[room-lookup] RPC lookup_game_by_room_code error:', rpcErr);
    if (isMissingRpcError(rpcErr)) {
      return {
        ok: false,
        status: 503,
        error:
          'The room-lookup function (lookup_game_by_room_code) is not available in Supabase yet. Run supabase/migrations/002_player_room_lookup_rls.sql in the Supabase SQL Editor.',
      };
    }
    return {
      ok: false,
      status: 500,
      error: `Unable to verify room code due to a database lookup error: ${rpcErr.message}`,
    };
  }

  const rpcGame = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows;
  if (rpcGame && typeof rpcGame === 'object' && 'id' in rpcGame) {
    return { ok: true, game: rpcGame as GameRecord };
  }

  return {
    ok: false,
    status: 404,
    error: `Room code "${normalized}" was not found. Check the code on the screen or scan the QR code again.`,
  };
}

async function fetchPublicSnapshotResult(
  admin: SupabaseClient,
  roomCode: string
): Promise<PublicSnapshotResult> {
  const lookup = await findGameByRoomCode(admin, roomCode);
  if (!lookup.ok) {
    return lookup;
  }

  const game = lookup.game;

  const [teamsRes, stateRes, resultsRes, gqCountRes] = await Promise.all([
    admin.from('teams').select('*').eq('game_id', game.id).order('created_at', { ascending: true }),
    admin.from('game_state').select('*').eq('game_id', game.id).maybeSingle(),
    admin.from('game_results').select('*').eq('game_id', game.id).order('rank', { ascending: true }),
    admin.from('game_questions').select('id', { count: 'exact', head: true }).eq('game_id', game.id),
  ]);

  if (teamsRes.error) console.warn('[room-lookup] teams read warning:', teamsRes.error.message);
  if (stateRes.error) console.warn('[room-lookup] game_state read warning:', stateRes.error.message);
  if (resultsRes.error) console.warn('[room-lookup] game_results read warning:', resultsRes.error.message);

  const teams = (teamsRes.data ?? []) as TeamRecord[];
  const gameState = (stateRes.data ?? null) as GameStateRecord | null;

  let currentQuestion: PublicQuestion | null = null;
  if (gameState?.current_question_id) {
    const { data: q } = await admin
      .from('questions')
      .select('id, category, question_text, options')
      .eq('id', gameState.current_question_id)
      .maybeSingle();
    if (q) {
      currentQuestion = {
        id: q.id,
        category: q.category as QuestionCategory,
        question_text: q.question_text,
        options: normalizeOptions(q.options),
      };
    }
  }

  const teamNameMap = new Map(teams.map((t) => [t.id, t.team_name]));
  const results = ((resultsRes.data ?? []) as GameResultRecord[]).map((r) => ({
    ...r,
    team_name: teamNameMap.get(r.team_id) ?? 'Unknown team',
  }));

  return {
    ok: true,
    snapshot: {
      game,
      teams,
      gameState,
      currentQuestion,
      results,
      serverTime: new Date().toISOString(),
      totalConfiguredQuestions: gqCountRes.count ?? 0,
    },
  };
}

async function fetchPublicSnapshot(
  admin: SupabaseClient,
  roomCode: string
): Promise<PublicSnapshotData | null> {
  const result = await fetchPublicSnapshotResult(admin, roomCode);
  return result.ok ? result.snapshot : null;
}

async function getNextApprovedTeamId(
  admin: SupabaseClient,
  gameId: string,
  currentTeamId: string | null
): Promise<string | null> {
  const { data: teams } = await admin
    .from('teams')
    .select('id')
    .eq('game_id', gameId)
    .eq('status', 'approved')
    .order('created_at', { ascending: true });

  if (!teams || teams.length === 0) return null;
  if (!currentTeamId) return teams[0].id;
  const idx = teams.findIndex((t) => t.id === currentTeamId);
  if (idx === -1) return teams[0].id;
  return teams[(idx + 1) % teams.length].id;
}

const OPTIONAL_GAME_STATE_COLUMNS = [
  'has_rolled_this_turn',
  'paused_remaining_seconds',
  'last_event',
  'questions_asked_count',
] as const;

const missingGameStateCols = new Set<string>();

function extractMissingOptionalGameStateCol(
  err: { code?: string; message?: string } | null | undefined
): string | null {
  if (!err || (err.code !== '42703' && err.code !== 'PGRST204')) return null;
  const msg = err.message || '';
  for (const col of OPTIONAL_GAME_STATE_COLUMNS) {
    if (msg.includes(col)) return col;
  }
  return null;
}

async function safeGameStateWrite(
  admin: SupabaseClient,
  mode: 'insert' | 'upsert' | 'update',
  gameId: string,
  rawPayload: Record<string, unknown>
): Promise<{ data: GameStateRecord | null; error: { code?: string; message?: string; details?: string; hint?: string } | null }> {
  const payload: Record<string, unknown> = { ...rawPayload };
  for (const col of missingGameStateCols) {
    delete payload[col];
  }

  for (let attempt = 0; attempt <= OPTIONAL_GAME_STATE_COLUMNS.length; attempt++) {
    let res: { data: unknown; error: { code?: string; message?: string; details?: string; hint?: string } | null };
    if (mode === 'insert') {
      res = await admin.from('game_state').insert(payload).select('*').maybeSingle();
    } else if (mode === 'upsert') {
      res = await admin
        .from('game_state')
        .upsert(payload, { onConflict: 'game_id' })
        .select('*')
        .maybeSingle();
    } else {
      res = await admin
        .from('game_state')
        .update(payload)
        .eq('game_id', gameId)
        .select('*')
        .maybeSingle();
    }

    if (!res.error) {
      return { data: (res.data as GameStateRecord | null) ?? null, error: null };
    }

    const missingCol = extractMissingOptionalGameStateCol(res.error);
    if (missingCol && missingCol in payload) {
      missingGameStateCols.add(missingCol);
      delete payload[missingCol];
      console.warn(`[game-state] optional column "${missingCol}" not found; retrying without it`, {
        code: res.error.code,
        gameId,
      });
      continue;
    }

    console.error(`[game-state] ${mode} error:`, {
      code: res.error.code,
      message: res.error.message,
      details: res.error.details,
      hint: res.error.hint,
      gameId,
    });
    return { data: null, error: res.error };
  }

  return { data: null, error: { code: 'GAME_STATE_RETRY_EXHAUSTED', message: 'Could not persist game state.' } };
}

async function updateGameToActiveStatus(
  admin: SupabaseClient,
  gameId: string,
  extraFields: Record<string, unknown> = {}
): Promise<{ data: GameRecord | null; error: { code?: string; message?: string; details?: string; hint?: string } | null }> {
  const first = await admin
    .from('games')
    .update({ ...extraFields, status: 'in_progress' })
    .eq('id', gameId)
    .select('*')
    .single();

  if (!first.error) {
    return { data: first.data as GameRecord, error: null };
  }

  // Fallback to 'running' only if the database enum/CHECK constraint restricts status values
  if (first.error.code === '22P02' || first.error.code === '23514') {
    console.warn('[organiser-start] status "in_progress" rejected by constraint; falling back to "running"', {
      code: first.error.code,
      message: first.error.message,
      gameId,
    });
    const fallback = await admin
      .from('games')
      .update({ ...extraFields, status: 'running' })
      .eq('id', gameId)
      .select('*')
      .single();
    if (fallback.error) {
      console.error('[organiser-start] status fallback "running" error:', {
        code: fallback.error.code,
        message: fallback.error.message,
        details: fallback.error.details,
        hint: fallback.error.hint,
        gameId,
      });
      return { data: null, error: fallback.error };
    }
    return { data: fallback.data as GameRecord, error: null };
  }

  console.error('[organiser-start] games status update error:', {
    code: first.error.code,
    message: first.error.message,
    details: first.error.details,
    hint: first.error.hint,
    gameId,
  });
  return { data: null, error: first.error };
}

async function finalizeGame(
  admin: SupabaseClient,
  game: GameRecord,
  lastEvent?: LastGameEvent
): Promise<GameResultRecord[]> {
  const { data: teams } = await admin
    .from('teams')
    .select('*')
    .eq('game_id', game.id)
    .eq('status', 'approved');

  const sorted = [...((teams ?? []) as TeamRecord[])].sort((a, b) => {
    if (b.coins !== a.coins) return b.coins - a.coins;
    if (b.position !== a.position) return b.position - a.position;
    return a.team_name.localeCompare(b.team_name);
  });

  const rows = sorted.map((team, idx) => ({
    game_id: game.id,
    team_id: team.id,
    final_coins: team.coins ?? 0,
    final_position: team.position ?? 0,
    rank: idx + 1,
  }));

  if (rows.length > 0) {
    await admin.from('game_results').upsert(rows, { onConflict: 'game_id,team_id' });
  }

  await admin
    .from('games')
    .update({ status: 'completed', registration_open: false })
    .eq('id', game.id);

  await safeGameStateWrite(admin, 'update', game.id, {
    current_question_id: null,
    question_started_at: null,
    paused_remaining_seconds: null,
    has_rolled_this_turn: false,
    last_event:
      lastEvent ?? {
        type: 'system',
        title: 'Game Completed',
        detail: 'Final rankings have been saved to the leaderboard.',
        timestamp: new Date().toISOString(),
      },
    updated_at: new Date().toISOString(),
  });

  const { data: saved } = await admin
    .from('game_results')
    .select('*')
    .eq('game_id', game.id)
    .order('rank', { ascending: true });

  return (saved ?? []) as GameResultRecord[];
}

// Zod schemas
const loginSchema = z.object({
  identifier: z.string().trim().min(1).max(160),
  password: z.string().min(1).max(200),
});

const questionSchema = z.object({
  category: z.enum(['Java', 'Python', 'C', 'Logic Puzzle']),
  question_text: z.string().trim().min(3).max(1200),
  options: z.tuple([
    z.string().trim().min(1).max(400),
    z.string().trim().min(1).max(400),
    z.string().trim().min(1).max(400),
    z.string().trim().min(1).max(400),
  ]),
  correct_option: z.number().int().min(0).max(3),
});

const specialConfigSchema = z.object({
  treasure_min_coins: z.number().int().min(0).max(1000),
  treasure_max_coins: z.number().int().min(0).max(2000),
  bonus_coins: z.number().int().min(0).max(1000),
  start_bonus_coins: z.number().int().min(0).max(1000),
  lucky_wheel_outcomes: z.array(z.number().int().min(-500).max(1000)).min(2).max(12),
});

const createGameSchema = z.object({
  question_limit: z.number().int().min(1).max(200),
  timer_seconds: z.number().int().min(5).max(300),
  selected_question_ids: z.array(z.string().uuid()).min(1),
  special_tile_config: specialConfigSchema.optional(),
  open_registration: z.boolean().optional(),
});

const updateGameSchema = z.object({
  question_limit: z.number().int().min(1).max(200).optional(),
  timer_seconds: z.number().int().min(5).max(300).optional(),
  selected_question_ids: z.array(z.string().uuid()).optional(),
  special_tile_config: specialConfigSchema.optional(),
  registration_open: z.boolean().optional(),
});

const statusActionSchema = z.object({
  action: z.enum([
    'open_registration',
    'close_registration',
    'ready',
    'start',
    'pause',
    'resume',
    'end',
  ]),
});

const reviewTeamSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  game_id: z.string().uuid().optional(),
});

const joinTeamSchema = z.object({
  team_name: z
    .string()
    .trim()
    .min(2, 'Team name must be at least 2 characters.')
    .max(40, 'Team name must be 40 characters or fewer.'),
});

const answerSchema = z.object({
  question_id: z.string().uuid(),
  selected_option: z.number().int().min(0).max(3),
});

const timeoutSchema = z.object({
  question_id: z.string().uuid(),
});

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '1mb' }));
app.use('/api', requireCsrfHeader);

// Health endpoint (never reveals secrets)
app.get('/api/health', async (_req, res) => {
  if (supabaseAdmin && serviceRoleVerifyState === 'pending') {
    await verifyServiceRoleKeyOnce();
  }
  res.set('Cache-Control', 'no-store');
  res.json({
    ok: true,
    supabaseConfigured: hasSupabaseClient,
    serverRoleConfigured: hasServerRole,
    serviceRoleKeyValidFormat: isLikelyServiceRoleKey(SUPABASE_SERVICE_ROLE_KEY),
    serviceRoleKeyFormat: SERVICE_ROLE_KEY_FORMAT,
    serviceRoleVerified: serviceRoleVerifyState === 'verified',
    serviceRoleVerifyState,
    serviceRoleVerifyHttpStatus,
    organiserAliasConfigured: Boolean(ORGANISER_AUTH_EMAIL),
  });
});

// Organiser authentication (maps "AlgoZenith" display name to server-side email if configured)
app.post('/api/auth/organiser-login', async (req, res) => {
  if (!supabaseAuthClient) {
    const missing = [
      !SUPABASE_URL ? 'SUPABASE_URL' : null,
      !SUPABASE_ANON_KEY ? 'SUPABASE_PUBLISHABLE_KEY / VITE_SUPABASE_ANON_KEY' : null,
    ].filter(Boolean);
    res.status(503).json({
      error: `Missing server Supabase configuration: ${missing.join(', ')}.`,
    });
    return;
  }

  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Enter your organiser name or email and password.' });
    return;
  }

  const rawId = parsed.data.identifier.trim();
  const isAlias = rawId.toLowerCase() === 'algozenith';
  let email = rawId;
  if (isAlias) {
    if (!ORGANISER_AUTH_EMAIL) {
      res.status(400).json({
        error:
          'To sign in with the organiser name "AlgoZenith", please enter your organiser email address or set ORGANISER_AUTH_EMAIL in server environment settings.',
      });
      return;
    }
    email = ORGANISER_AUTH_EMAIL;
  }

  const { data: authData, error: authErr } = await supabaseAuthClient.auth.signInWithPassword({
    email,
    password: parsed.data.password,
  });

  if (authErr || !authData.session || !authData.user) {
    res.status(401).json({ error: 'Invalid organiser credentials.' });
    return;
  }

  const lookup = await lookupOrganiserByUserId(
    getPrivilegedAdmin(),
    authData.user.id,
    authData.session.access_token
  );
  if (!lookup.ok) {
    res.status(lookup.status).json({ error: lookup.error });
    return;
  }

  res.json({
    access_token: authData.session.access_token,
    refresh_token: authData.session.refresh_token,
    organiser: lookup.organiser,
  });
});

app.get('/api/auth/verify-organiser', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  res.json({ organiser: auth.organiser });
});

// Organiser question bank CRUD
app.get('/api/organiser/questions', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const { data, error } = await admin
    .from('questions')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    res.status(500).json({ error: 'Failed to load questions from Supabase.' });
    return;
  }

  const questions = (data ?? []).map((q) => {
    const options = normalizeOptions(q.options);
    return {
      ...q,
      options,
      correct_option: normalizeCorrectOption(q.correct_option, options),
    };
  });

  res.json({ questions });
});

app.post('/api/organiser/questions', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid category, question, 4 options, and correct answer.' });
    return;
  }

  const { data, error } = await admin
    .from('questions')
    .insert({
      category: parsed.data.category,
      question_text: parsed.data.question_text,
      options: parsed.data.options,
      correct_option: parsed.data.correct_option,
    })
    .select('*')
    .single();

  if (error) {
    res.status(500).json({ error: `Could not save question: ${error.message}` });
    return;
  }

  res.status(201).json({
    question: {
      ...data,
      options: normalizeOptions(data.options),
      correct_option: normalizeCorrectOption(data.correct_option, normalizeOptions(data.options)),
    },
  });
});

app.put('/api/organiser/questions/:id', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Provide a valid category, question, 4 options, and correct answer.' });
    return;
  }

  const { data, error } = await admin
    .from('questions')
    .update({
      category: parsed.data.category,
      question_text: parsed.data.question_text,
      options: parsed.data.options,
      correct_option: parsed.data.correct_option,
    })
    .eq('id', req.params.id)
    .select('*')
    .single();

  if (error) {
    res.status(500).json({ error: `Could not update question: ${error.message}` });
    return;
  }

  res.json({
    question: {
      ...data,
      options: normalizeOptions(data.options),
      correct_option: normalizeCorrectOption(data.correct_option, normalizeOptions(data.options)),
    },
  });
});

app.delete('/api/organiser/questions/:id', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const { error } = await admin.from('questions').delete().eq('id', req.params.id);
  if (error) {
    res.status(500).json({ error: 'Could not delete question. It may be linked to a past game.' });
    return;
  }
  res.json({ deleted: true });
});

// Organiser games management
app.get('/api/organiser/games', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const { data: games, error } = await admin
    .from('games')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) {
    res.status(500).json({ error: 'Failed to load games.' });
    return;
  }

  const [teamsRes, resultsRes] = await Promise.all([
    admin.from('teams').select('id, game_id, team_name, status, coins, position'),
    admin.from('game_results').select('*').order('rank', { ascending: true }),
  ]);

  const teamsByGame = new Map<string, TeamRecord[]>();
  for (const t of (teamsRes.data ?? []) as TeamRecord[]) {
    const arr = teamsByGame.get(t.game_id) ?? [];
    arr.push(t);
    teamsByGame.set(t.game_id, arr);
  }

  const resultsByGame = new Map<string, GameResultRecord[]>();
  for (const r of (resultsRes.data ?? []) as GameResultRecord[]) {
    const arr = resultsByGame.get(r.game_id) ?? [];
    arr.push(r);
    resultsByGame.set(r.game_id, arr);
  }

  const history = ((games ?? []) as GameRecord[]).map((game) => {
    const gameTeams = teamsByGame.get(game.id) ?? [];
    const teamMap = new Map(gameTeams.map((t) => [t.id, t.team_name]));
    const approvedCount = gameTeams.filter((t) => t.status === 'approved').length;
    const rawResults = resultsByGame.get(game.id) ?? [];
    const enrichedResults = rawResults.map((r) => ({
      ...r,
      team_name: teamMap.get(r.team_id) ?? 'Unknown team',
    }));
    const winner = enrichedResults[0] ?? null;
    return {
      game,
      team_count: approvedCount || gameTeams.length,
      winner_name: winner?.team_name ?? null,
      winner_coins: winner?.final_coins ?? null,
      results: enrichedResults,
    };
  });

  res.json({ games: history });
});

app.get('/api/organiser/games/:gameId', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const { data: game } = await admin
    .from('games')
    .select('*')
    .eq('id', req.params.gameId)
    .maybeSingle();

  if (!game) {
    res.status(404).json({ error: 'Game not found.' });
    return;
  }

  const [snapshot, gqRes] = await Promise.all([
    fetchPublicSnapshot(admin, game.room_code),
    admin
      .from('game_questions')
      .select('question_id')
      .eq('game_id', game.id)
      .order('question_order', { ascending: true }),
  ]);

  res.json({
    game,
    teams: snapshot?.teams ?? [],
    selectedQuestionIds: (gqRes.data ?? []).map((r) => r.question_id),
    snapshot,
  });
});

app.post('/api/organiser/games', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const parsed = createGameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Check question limit, timer, and selected questions.' });
    return;
  }

  const uniqueQuestionIds = Array.from(new Set(parsed.data.selected_question_ids));
  if (uniqueQuestionIds.length < parsed.data.question_limit) {
    res.status(400).json({
      error: `Select at least ${parsed.data.question_limit} questions to match the question limit.`,
    });
    return;
  }

  const { data: existingQs } = await admin
    .from('questions')
    .select('id')
    .in('id', uniqueQuestionIds);
  if (!existingQs || existingQs.length < parsed.data.question_limit) {
    res.status(400).json({ error: 'Some selected questions could not be found in the database.' });
    return;
  }

  // Generate unique room code
  let roomCode = '';
  for (let i = 0; i < 10; i++) {
    const candidate = generateRoomCode();
    const { data: exists } = await admin
      .from('games')
      .select('id')
      .eq('room_code', candidate)
      .maybeSingle();
    if (!exists) {
      roomCode = candidate;
      break;
    }
  }
  if (!roomCode) {
    res.status(500).json({ error: 'Could not generate a unique room code.' });
    return;
  }

  const specialConfig = parseSpecialConfig(parsed.data.special_tile_config);
  const openReg = parsed.data.open_registration !== false;

  const { data: game, error: gameErr } = await admin
    .from('games')
    .insert({
      room_code: roomCode,
      status: openReg ? 'registration_open' : 'draft',
      question_limit: parsed.data.question_limit,
      timer_seconds: parsed.data.timer_seconds,
      registration_open: openReg,
      special_tile_config: specialConfig,
      questions_asked_count: 0,
    })
    .select('*')
    .single();

  if (gameErr || !game) {
    res.status(500).json({ error: `Could not create game: ${gameErr?.message ?? 'Unknown error'}` });
    return;
  }

  // Randomly shuffle selected questions so they never repeat inside this game
  const shuffledIds = shuffleArray(existingQs.map((q) => q.id));
  const gqRows = shuffledIds.map((qid, idx) => ({
    game_id: game.id,
    question_id: qid,
    question_order: idx + 1,
  }));

  await admin.from('game_questions').insert(gqRows);
  await safeGameStateWrite(admin, 'insert', game.id, {
    game_id: game.id,
    active_team_id: null,
    current_question_id: null,
    dice_value: null,
    turn_number: 0,
    question_started_at: null,
    has_rolled_this_turn: false,
    questions_asked_count: 0,
    updated_at: new Date().toISOString(),
  });

  res.status(201).json({ game });
});

app.patch('/api/organiser/games/:gameId', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const parsed = updateGameSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid configuration values.' });
    return;
  }

  const { data: existing } = await admin
    .from('games')
    .select('*')
    .eq('id', req.params.gameId)
    .maybeSingle();

  if (!existing) {
    res.status(404).json({ error: 'Game not found.' });
    return;
  }
  if (isActiveGameStatus(existing.status) || existing.status === 'completed') {
    res.status(409).json({ error: 'Configuration cannot be edited after the game has started.' });
    return;
  }

  const updates: Record<string, unknown> = {};
  if (parsed.data.question_limit !== undefined) updates.question_limit = parsed.data.question_limit;
  if (parsed.data.timer_seconds !== undefined) updates.timer_seconds = parsed.data.timer_seconds;
  if (parsed.data.special_tile_config !== undefined) {
    updates.special_tile_config = parseSpecialConfig(parsed.data.special_tile_config);
  }
  if (parsed.data.registration_open !== undefined) {
    updates.registration_open = parsed.data.registration_open;
  }

  if (parsed.data.selected_question_ids) {
    const uniqueIds = Array.from(new Set(parsed.data.selected_question_ids));
    const targetLimit = parsed.data.question_limit ?? existing.question_limit;
    if (uniqueIds.length < targetLimit) {
      res.status(400).json({
        error: `Select at least ${targetLimit} questions to match the question limit.`,
      });
      return;
    }
    await admin.from('game_questions').delete().eq('game_id', existing.id);
    const shuffled = shuffleArray(uniqueIds);
    await admin.from('game_questions').insert(
      shuffled.map((qid, idx) => ({
        game_id: existing.id,
        question_id: qid,
        question_order: idx + 1,
      }))
    );
  }

  const { data: updated, error } = await admin
    .from('games')
    .update(updates)
    .eq('id', existing.id)
    .select('*')
    .single();

  if (error) {
    res.status(500).json({ error: 'Could not update game configuration.' });
    return;
  }

  res.json({ game: updated });
});

app.post('/api/organiser/games/:gameId/status', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const parsed = statusActionSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid status action.' });
    return;
  }

  const result = await withGameLock(req.params.gameId, async () => {
    const { data: game } = await admin
      .from('games')
      .select('*')
      .eq('id', req.params.gameId)
      .maybeSingle();

    if (!game) return { status: 404, body: { error: 'Game not found.' } };

    const { action } = parsed.data;

    if (action === 'open_registration') {
      if (isActiveGameStatus(game.status) || game.status === 'paused' || game.status === 'completed') {
        return { status: 409, body: { error: 'Registration cannot be reopened once a game starts.' } };
      }
      const { data: updated, error: openErr } = await admin
        .from('games')
        .update({ status: 'registration_open', registration_open: true })
        .eq('id', game.id)
        .select('*')
        .single();
      if (openErr || !updated) {
        console.error('[organiser-status] open_registration error:', {
          code: openErr?.code,
          message: openErr?.message,
          gameId: game.id,
        });
        return { status: 500, body: { error: openErr?.message ? `Could not open registration: ${openErr.message}` : 'Could not open registration.' } };
      }
      return { status: 200, body: { game: updated, message: 'Team registration is now open.' } };
    }

    if (action === 'close_registration') {
      if (game.status === 'completed') {
        return { status: 409, body: { error: 'Game is already completed.' } };
      }
      const { data: pendingTeams } = await admin
        .from('teams')
        .select('id')
        .eq('game_id', game.id)
        .eq('status', 'pending');
      const nextStatus =
        isActiveGameStatus(game.status) || game.status === 'paused'
          ? game.status
          : (pendingTeams?.length ?? 0) > 0
            ? 'waiting_for_approval'
            : 'ready';
      const { data: updated, error: closeErr } = await admin
        .from('games')
        .update({ status: nextStatus, registration_open: false })
        .eq('id', game.id)
        .select('*')
        .single();
      if (closeErr || !updated) {
        console.error('[organiser-status] close_registration error:', {
          code: closeErr?.code,
          message: closeErr?.message,
          gameId: game.id,
        });
        return { status: 500, body: { error: closeErr?.message ? `Could not close registration: ${closeErr.message}` : 'Could not close registration.' } };
      }
      return { status: 200, body: { game: updated, message: 'Registration closed.' } };
    }

    if (action === 'ready') {
      if (isActiveGameStatus(game.status) || game.status === 'completed') {
        return { status: 409, body: { error: 'Cannot mark game ready from its current state.' } };
      }
      const { data: updated, error: readyErr } = await admin
        .from('games')
        .update({ status: 'ready', registration_open: false })
        .eq('id', game.id)
        .select('*')
        .single();
      if (readyErr || !updated) {
        console.error('[organiser-status] ready error:', {
          code: readyErr?.code,
          message: readyErr?.message,
          gameId: game.id,
        });
        return { status: 500, body: { error: readyErr?.message ? `Could not mark game ready: ${readyErr.message}` : 'Could not mark game ready.' } };
      }
      return { status: 200, body: { game: updated, message: 'Game is marked ready to start.' } };
    }

    if (action === 'start') {
      if (isActiveGameStatus(game.status)) {
        return { status: 409, body: { error: 'Game is already in progress.' } };
      }
      if (game.status === 'completed') {
        return { status: 409, body: { error: 'Completed games cannot be restarted.' } };
      }
      const [approvedRes, gqRes] = await Promise.all([
        admin
          .from('teams')
          .select('*')
          .eq('game_id', game.id)
          .eq('status', 'approved')
          .order('created_at', { ascending: true }),
        admin
          .from('game_questions')
          .select('id', { count: 'exact', head: true })
          .eq('game_id', game.id),
      ]);

      if (approvedRes.error) {
        console.error('[organiser-start] approved teams lookup error:', {
          code: approvedRes.error.code,
          message: approvedRes.error.message,
          details: approvedRes.error.details,
          hint: approvedRes.error.hint,
          gameId: game.id,
        });
        return {
          status: 500,
          body: { error: `Could not verify approved teams: ${approvedRes.error.message}` },
        };
      }

      if (gqRes.error) {
        console.error('[organiser-start] game_questions count error:', {
          code: gqRes.error.code,
          message: gqRes.error.message,
          details: gqRes.error.details,
          hint: gqRes.error.hint,
          gameId: game.id,
        });
        return {
          status: 500,
          body: { error: `Could not verify configured questions: ${gqRes.error.message}` },
        };
      }

      const approvedTeams = (approvedRes.data ?? []) as TeamRecord[];
      if (approvedTeams.length < 1) {
        return { status: 400, body: { error: 'Approve at least one team before starting the game.' } };
      }
      const questionCount = gqRes.count ?? 0;
      if (questionCount < game.question_limit) {
        return {
          status: 400,
          body: {
            error: `Add at least ${game.question_limit} questions to this game before starting (currently ${questionCount}).`,
          },
        };
      }

      // Assign unique token colors to approved teams only if the optional token_color column exists
      for (let i = 0; i < approvedTeams.length; i++) {
        const t = approvedTeams[i];
        if (Object.prototype.hasOwnProperty.call(t, 'token_color') && !t.token_color) {
          const { error: colorErr } = await admin
            .from('teams')
            .update({ token_color: TEAM_TOKEN_COLORS[i % TEAM_TOKEN_COLORS.length] })
            .eq('id', t.id)
            .eq('game_id', game.id);
          if (colorErr) {
            console.warn('[organiser-start] optional token_color update warning:', {
              code: colorErr.code,
              message: colorErr.message,
              teamId: t.id,
            });
          }
        }
      }

      const prevStatus = game.status;
      const prevRegistrationOpen = game.registration_open;
      const { data: updated, error: startGameErr } = await updateGameToActiveStatus(admin, game.id, {
        registration_open: false,
      });

      if (startGameErr || !updated) {
        return {
          status: 500,
          body: {
            error: startGameErr?.message
              ? `Could not start game: ${startGameErr.message}`
              : 'Could not update game status to start the match.',
          },
        };
      }

      const nowIso = new Date().toISOString();
      const { data: initializedState, error: stateErr } = await safeGameStateWrite(
        admin,
        'upsert',
        game.id,
        {
          game_id: game.id,
          active_team_id: approvedTeams[0].id,
          current_question_id: null,
          dice_value: null,
          turn_number: 1,
          question_started_at: null,
          has_rolled_this_turn: false,
          paused_remaining_seconds: null,
          questions_asked_count: 0,
          last_event: {
            type: 'system',
            team_id: approvedTeams[0].id,
            team_name: approvedTeams[0].team_name,
            title: 'Game Started',
            detail: `${approvedTeams[0].team_name} goes first. Roll the dice to begin!`,
            timestamp: nowIso,
          },
          updated_at: nowIso,
        }
      );

      if (stateErr || !initializedState) {
        // Roll back games.status so the match is never stuck in a half-started state
        await admin
          .from('games')
          .update({ status: prevStatus, registration_open: prevRegistrationOpen })
          .eq('id', game.id);
        return {
          status: 500,
          body: {
            error: stateErr?.message
              ? `Could not initialize game state: ${stateErr.message}`
              : 'Could not initialize game state for the first turn.',
          },
        };
      }

      return {
        status: 200,
        body: {
          game: updated,
          gameState: initializedState,
          message: `Game started! ${approvedTeams[0].team_name} has the first turn.`,
        },
      };
    }

    if (action === 'pause') {
      if (!isActiveGameStatus(game.status)) {
        return { status: 409, body: { error: 'Only an active game can be paused.' } };
      }
      const { data: state } = await admin
        .from('game_state')
        .select('*')
        .eq('game_id', game.id)
        .maybeSingle();

      let pausedRemaining: number | null = null;
      if (state?.current_question_id && state.question_started_at) {
        const elapsed = (Date.now() - new Date(state.question_started_at).getTime()) / 1000;
        pausedRemaining = Math.max(0, Math.ceil(game.timer_seconds - elapsed));
      }

      const { data: updated, error: pauseErr } = await admin
        .from('games')
        .update({ status: 'paused' })
        .eq('id', game.id)
        .select('*')
        .single();

      if (pauseErr || !updated) {
        console.error('[organiser-status] pause error:', { code: pauseErr?.code, message: pauseErr?.message, gameId: game.id });
        return { status: 500, body: { error: pauseErr?.message ? `Could not pause game: ${pauseErr.message}` : 'Could not pause game.' } };
      }

      await safeGameStateWrite(admin, 'update', game.id, {
        paused_remaining_seconds: pausedRemaining,
        updated_at: new Date().toISOString(),
      });

      return { status: 200, body: { game: updated, message: 'Game paused. State preserved.' } };
    }

    if (action === 'resume') {
      if (game.status !== 'paused') {
        return { status: 409, body: { error: 'Only a paused game can be resumed.' } };
      }
      const { data: state } = await admin
        .from('game_state')
        .select('*')
        .eq('game_id', game.id)
        .maybeSingle();

      const stateUpdates: Record<string, unknown> = {
        paused_remaining_seconds: null,
        updated_at: new Date().toISOString(),
      };
      if (state?.current_question_id && typeof state.paused_remaining_seconds === 'number') {
        const remainingMs = Math.max(0, state.paused_remaining_seconds) * 1000;
        const syntheticStart = Date.now() - (game.timer_seconds * 1000 - remainingMs);
        stateUpdates.question_started_at = new Date(syntheticStart).toISOString();
      }

      const { data: updated, error: resumeErr } = await updateGameToActiveStatus(admin, game.id);
      if (resumeErr || !updated) {
        return { status: 500, body: { error: resumeErr?.message ? `Could not resume game: ${resumeErr.message}` : 'Could not resume game.' } };
      }

      await safeGameStateWrite(admin, 'update', game.id, stateUpdates);

      return { status: 200, body: { game: updated, message: 'Game resumed!' } };
    }

    // end
    if (game.status === 'completed') {
      return { status: 409, body: { error: 'Game is already completed.' } };
    }
    await finalizeGame(admin, game as GameRecord, {
      type: 'system',
      title: 'Game Ended by Organiser',
      detail: 'Final scores and rankings have been recorded.',
      timestamp: new Date().toISOString(),
    });
    const { data: endedGame } = await admin.from('games').select('*').eq('id', game.id).single();
    return { status: 200, body: { game: endedGame, message: 'Game completed and results saved.' } };
  });

  res.status(result.status).json(result.body);
});

app.post('/api/organiser/teams/:teamId/review', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const teamIdCheck = z.string().uuid().safeParse(req.params.teamId);
  if (!teamIdCheck.success) {
    res.status(400).json({ error: 'Invalid team ID.' });
    return;
  }

  const parsed = reviewTeamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid decision or game reference.' });
    return;
  }

  const { data: team, error: teamErr } = await admin
    .from('teams')
    .select('*')
    .eq('id', teamIdCheck.data)
    .maybeSingle();

  if (teamErr) {
    console.error('[organiser-team-review] team lookup error:', {
      code: teamErr.code,
      message: teamErr.message,
      details: teamErr.details,
      hint: teamErr.hint,
      teamId: teamIdCheck.data,
    });
    res.status(500).json({ error: `Could not load team record (${teamErr.code || 'DB_ERROR'}).` });
    return;
  }

  if (!team) {
    res.status(404).json({ error: 'Team request not found.' });
    return;
  }

  if (parsed.data.game_id && team.game_id !== parsed.data.game_id) {
    console.warn('[organiser-team-review] game_id mismatch rejected:', {
      teamId: team.id,
      expectedGameId: parsed.data.game_id,
      actualGameId: team.game_id,
    });
    res.status(409).json({ error: 'This team does not belong to the selected game.' });
    return;
  }

  const { data: game, error: gameErr } = await admin
    .from('games')
    .select('*')
    .eq('id', team.game_id)
    .maybeSingle();

  if (gameErr) {
    console.error('[organiser-team-review] game lookup error:', {
      code: gameErr.code,
      message: gameErr.message,
      details: gameErr.details,
      hint: gameErr.hint,
      gameId: team.game_id,
    });
    res.status(500).json({ error: `Could not verify the team’s game (${gameErr.code || 'DB_ERROR'}).` });
    return;
  }

  if (!game) {
    res.status(404).json({ error: 'The game associated with this team was not found.' });
    return;
  }

  if (isActiveGameStatus(game.status) || game.status === 'completed') {
    res.status(409).json({ error: 'Team approvals are locked after the game starts.' });
    return;
  }

  // Only include token_color if that optional column exists on the fetched teams row
  const hasTokenColorCol = Object.prototype.hasOwnProperty.call(team, 'token_color');
  const updatePayload: Record<string, unknown> = { status: parsed.data.decision };

  if (parsed.data.decision === 'approved' && hasTokenColorCol && !team.token_color) {
    const { count, error: countErr } = await admin
      .from('teams')
      .select('id', { count: 'exact', head: true })
      .eq('game_id', team.game_id)
      .eq('status', 'approved');
    if (countErr) {
      console.warn('[organiser-team-review] approved count warning:', {
        code: countErr.code,
        message: countErr.message,
        gameId: team.game_id,
      });
    }
    updatePayload.token_color = TEAM_TOKEN_COLORS[(count ?? 0) % TEAM_TOKEN_COLORS.length];
  }

  let { data: updated, error } = await admin
    .from('teams')
    .update(updatePayload)
    .eq('id', team.id)
    .eq('game_id', team.game_id)
    .select('*')
    .single();

  // Safety fallback if the optional token_color column is absent from public.teams (42703)
  if (error && error.code === '42703' && 'token_color' in updatePayload) {
    console.warn('[organiser-team-review] retrying without missing token_color column:', {
      code: error.code,
      message: error.message,
      teamId: team.id,
    });
    const retry = await admin
      .from('teams')
      .update({ status: parsed.data.decision })
      .eq('id', team.id)
      .eq('game_id', team.game_id)
      .select('*')
      .single();
    updated = retry.data;
    error = retry.error;
  }

  if (error || !updated) {
    console.error('[organiser-team-review] teams update error:', {
      code: error?.code,
      message: error?.message,
      details: error?.details,
      hint: error?.hint,
      teamId: team.id,
      gameId: team.game_id,
      decision: parsed.data.decision,
    });
    res.status(500).json({
      error: error?.message
        ? `Could not update team status: ${error.message}`
        : 'Could not update team status.',
    });
    return;
  }

  res.json({ team: updated });
});

app.post('/api/organiser/games/:gameId/advance-turn', async (req, res) => {
  const auth = await requireOrganiser(req, res);
  if (!auth) return;
  const admin = auth.client;

  const result = await withGameLock(req.params.gameId, async () => {
    const { data: state } = await admin
      .from('game_state')
      .select('*')
      .eq('game_id', req.params.gameId)
      .maybeSingle();
    if (!state) return { status: 404, body: { error: 'Game state not found.' } };

    const nextTeamId = await getNextApprovedTeamId(admin, req.params.gameId, state.active_team_id);
    const { error: advanceErr } = await safeGameStateWrite(admin, 'update', req.params.gameId, {
      active_team_id: nextTeamId,
      current_question_id: null,
      question_started_at: null,
      paused_remaining_seconds: null,
      has_rolled_this_turn: false,
      turn_number: Number(state.turn_number || 0) + 1,
      updated_at: new Date().toISOString(),
    });
    if (advanceErr) {
      return {
        status: 500,
        body: { error: advanceErr.message ? `Could not advance turn: ${advanceErr.message}` : 'Could not advance turn.' },
      };
    }

    return { status: 200, body: { ok: true } };
  });

  res.status(result.status).json(result.body);
});

// Public snapshot & player join / gameplay endpoints
app.get('/api/games/:roomCode/public', async (req, res) => {
  const admin = getPublicReadClient(res);
  if (!admin) return;

  const result = await fetchPublicSnapshotResult(admin, req.params.roomCode);
  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }
  res.json(result.snapshot);
});

app.get('/api/games/:roomCode/me', async (req, res) => {
  const admin = getPublicReadClient(res);
  if (!admin) return;

  const session = getTeamSessionForRoom(req, req.params.roomCode);
  if (!session) {
    res.json({ team: null });
    return;
  }

  const { data: team } = await admin
    .from('teams')
    .select('*')
    .eq('id', session.teamId)
    .eq('game_id', session.gameId)
    .maybeSingle();

  res.json({ team: team ?? null });
});

app.post('/api/games/:roomCode/join', async (req, res) => {
  const admin = getAdmin(res);
  if (!admin) return;

  const parsed = joinTeamSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a valid team name.' });
    return;
  }

  const roomCode = normalizeRoomCode(req.params.roomCode);
  const lookup = await findGameByRoomCode(admin, roomCode);
  if (!lookup.ok) {
    res.status(lookup.status).json({ error: lookup.error });
    return;
  }
  const game = lookup.game;

  if (game.status === 'completed') {
    res.status(409).json({ error: 'This game has already ended. Old QR codes cannot join a new game.' });
    return;
  }

  if (isActiveGameStatus(game.status) || game.status === 'paused') {
    res.status(409).json({ error: 'Registration is closed because this game has already started.' });
    return;
  }

  const isOpen = game.status === 'registration_open' && game.registration_open === true;
  if (!isOpen) {
    res.status(409).json({ error: 'Registration is currently closed for this room.' });
    return;
  }

  const cleanName = parsed.data.team_name.trim();
  const { data: existingTeams } = await admin
    .from('teams')
    .select('id, team_name')
    .eq('game_id', game.id);

  const dup = (existingTeams ?? []).find(
    (t) => t.team_name.trim().toLowerCase() === cleanName.toLowerCase()
  );
  if (dup) {
    res.status(409).json({ error: 'That team name is already taken in this room. Choose a unique name.' });
    return;
  }

  const { data: team, error } = await admin
    .from('teams')
    .insert({
      game_id: game.id,
      team_name: cleanName,
      coins: 0,
      position: 0,
      status: 'pending',
    })
    .select('*')
    .single();

  if (error || !team) {
    res.status(409).json({ error: 'Could not register team. That name may already be in use.' });
    return;
  }

  const sessionToken = signSession({
    teamId: team.id,
    gameId: game.id,
    roomCode,
    iat: Date.now(),
  });
  setTeamSessionCookie(req, res, roomCode, sessionToken);

  res.status(201).json({ team, game });
});

app.post('/api/games/:roomCode/roll', async (req, res) => {
  const admin = getAdmin(res);
  if (!admin) return;

  const roomCode = req.params.roomCode.trim().toUpperCase();
  const session = getTeamSessionForRoom(req, roomCode);
  if (!session) {
    res.status(401).json({ error: 'Please join this game with your team before rolling the dice.' });
    return;
  }

  const result = await withGameLock(session.gameId, async () => {
    const [{ data: game }, { data: state }, { data: team }] = await Promise.all([
      admin.from('games').select('*').eq('id', session.gameId).maybeSingle(),
      admin.from('game_state').select('*').eq('game_id', session.gameId).maybeSingle(),
      admin.from('teams').select('*').eq('id', session.teamId).maybeSingle(),
    ]);

    if (!game) return { status: 404, body: { error: 'Game not found.' } };
    if (game.status === 'paused') {
      return { status: 409, body: { error: 'Game is currently paused by AlgoZenith.' } };
    }
    if (game.status === 'completed') {
      return { status: 409, body: { error: 'Game has already ended.' } };
    }
    if (!isActiveGameStatus(game.status)) {
      return { status: 409, body: { error: 'Game has not started yet.' } };
    }
    if (!team || team.status !== 'approved') {
      return { status: 403, body: { error: 'Your team is not approved to play.' } };
    }
    if (!state || state.active_team_id !== team.id) {
      return { status: 403, body: { error: 'It is not your team’s turn to roll.' } };
    }
    if (state.current_question_id) {
      return { status: 409, body: { error: 'Answer the active question before rolling again.' } };
    }
    if (state.has_rolled_this_turn) {
      return { status: 409, body: { error: 'Your team has already rolled during this turn.' } };
    }

    // Server-authoritative cryptographically random die (1..6)
    const diceValue = crypto.randomInt(1, 7);
    const prevPosition = Number(team.position || 0);
    const newPosition = (prevPosition + diceValue) % BOARD_LENGTH;
    const tile = BOARD_TILES[newPosition];
    const specialConfig = parseSpecialConfig(game.special_tile_config);

    let updatedCoins = Number(team.coins || 0);
    const passedStart = prevPosition + diceValue >= BOARD_LENGTH && newPosition !== 0;
    const startPassBonus = passedStart ? specialConfig.start_bonus_coins : 0;
    updatedCoins += startPassBonus;

    // Update position first
    await admin
      .from('teams')
      .update({ position: newPosition, coins: updatedCoins })
      .eq('id', team.id);

    // Handle question tiles
    if (isQuestionTile(tile.type)) {
      const [gqRes, askedRes] = await Promise.all([
        admin
          .from('game_questions')
          .select('question_id, question_order')
          .eq('game_id', game.id)
          .order('question_order', { ascending: true }),
        admin.from('game_answers').select('question_id').eq('game_id', game.id),
      ]);

      const askedSet = new Set((askedRes.data ?? []).map((r) => r.question_id));
      const poolIds = (gqRes.data ?? [])
        .map((r) => r.question_id)
        .filter((id) => !askedSet.has(id));

      if (poolIds.length === 0) {
        await finalizeGame(admin, game as GameRecord, {
          type: 'system',
          title: 'All Questions Completed',
          detail: 'No unused questions remain. Final rankings are locked!',
          timestamp: new Date().toISOString(),
        });
        return {
          status: 200,
          body: {
            dice_value: diceValue,
            new_position: newPosition,
            tile_type: tile.type,
            event_title: 'Game Completed',
            event_detail: 'All configured questions have been used.',
            question_id: null,
          },
        };
      }

      const { data: poolQuestions } = await admin
        .from('questions')
        .select('id, category')
        .in('id', poolIds);

      const qMap = new Map((poolQuestions ?? []).map((q) => [q.id, q.category]));
      // Prefer exact category match in randomized order; fallback to next unused in game order
      const matchingId = poolIds.find((id) => qMap.get(id) === tile.type) ?? poolIds[0];
      const nowIso = new Date().toISOString();
      const event: LastGameEvent = {
        type: 'dice',
        team_id: team.id,
        team_name: team.team_name,
        dice_value: diceValue,
        title: `${team.team_name} rolled ${diceValue}`,
        detail: `Landed on ${tile.label}${passedStart ? ` (+${startPassBonus} for passing Start)` : ''}. Question active!`,
        coins_delta: startPassBonus || undefined,
        timestamp: nowIso,
      };

      const { error: rollStateErr } = await safeGameStateWrite(admin, 'update', game.id, {
        dice_value: diceValue,
        current_question_id: matchingId,
        question_started_at: nowIso,
        has_rolled_this_turn: true,
        paused_remaining_seconds: null,
        last_event: event,
        updated_at: nowIso,
      });
      if (rollStateErr) {
        return {
          status: 500,
          body: { error: rollStateErr.message ? `Could not save roll: ${rollStateErr.message}` : 'Could not save roll.' },
        };
      }

      return {
        status: 200,
        body: {
          dice_value: diceValue,
          new_position: newPosition,
          tile_type: tile.type,
          event_title: event.title,
          event_detail: event.detail,
          coins_delta: startPassBonus,
          question_id: matchingId,
        },
      };
    }

    // Handle special tiles & Start
    let tileBonus = 0;
    let eventType: LastGameEvent['type'] = 'bonus';
    let eventTitle = `${team.team_name} landed on ${tile.label}`;
    let eventDetail = '';

    if (tile.type === 'Treasure Chest') {
      eventType = 'treasure';
      const min = Math.min(specialConfig.treasure_min_coins, specialConfig.treasure_max_coins);
      const max = Math.max(specialConfig.treasure_min_coins, specialConfig.treasure_max_coins);
      tileBonus = min === max ? min : crypto.randomInt(min, max + 1);
      eventTitle = `Treasure Chest: +${tileBonus} coins`;
      eventDetail = `${team.team_name} rolled ${diceValue} and opened a Treasure Chest for ${tileBonus} coins!`;
    } else if (tile.type === 'Lucky Wheel') {
      eventType = 'wheel';
      const outcomes = specialConfig.lucky_wheel_outcomes;
      tileBonus = outcomes[crypto.randomInt(0, outcomes.length)];
      const sign = tileBonus > 0 ? `+${tileBonus}` : `${tileBonus}`;
      eventTitle = `Lucky Wheel: ${sign} coins`;
      eventDetail = `${team.team_name} rolled ${diceValue} and spun ${sign} coins on the Lucky Wheel.`;
    } else if (tile.type === 'Bonus Coins') {
      eventType = 'bonus';
      tileBonus = specialConfig.bonus_coins;
      eventTitle = `Bonus Coins: +${tileBonus} coins`;
      eventDetail = `${team.team_name} rolled ${diceValue} and claimed ${tileBonus} bonus coins!`;
    } else {
      eventType = 'start';
      tileBonus = specialConfig.start_bonus_coins;
      eventTitle = `Start Tile: +${tileBonus} coins`;
      eventDetail = `${team.team_name} landed on Start and earned ${tileBonus} coins.`;
    }

    updatedCoins += tileBonus;
    await admin.from('teams').update({ coins: updatedCoins }).eq('id', team.id);

    const nextTeamId = await getNextApprovedTeamId(admin, game.id, team.id);
    const nowIso = new Date().toISOString();
    const totalDelta = tileBonus + startPassBonus;

    const { error: specialStateErr } = await safeGameStateWrite(admin, 'update', game.id, {
      dice_value: diceValue,
      current_question_id: null,
      question_started_at: null,
      has_rolled_this_turn: false,
      active_team_id: nextTeamId,
      turn_number: Number(state.turn_number || 0) + 1,
      last_event: {
        type: eventType,
        team_id: team.id,
        team_name: team.team_name,
        dice_value: diceValue,
        title: eventTitle,
        detail: passedStart
          ? `${eventDetail} (Includes +${startPassBonus} passing Start bonus.)`
          : eventDetail,
        coins_delta: totalDelta,
        timestamp: nowIso,
      },
      updated_at: nowIso,
    });
    if (specialStateErr) {
      return {
        status: 500,
        body: { error: specialStateErr.message ? `Could not advance turn: ${specialStateErr.message}` : 'Could not advance turn.' },
      };
    }

    return {
      status: 200,
      body: {
        dice_value: diceValue,
        new_position: newPosition,
        tile_type: tile.type,
        event_title: eventTitle,
        event_detail: eventDetail,
        coins_delta: totalDelta,
        question_id: null,
      },
    };
  });

  res.status(result.status).json(result.body);
});

app.post('/api/games/:roomCode/answer', async (req, res) => {
  const admin = getAdmin(res);
  if (!admin) return;

  const roomCode = req.params.roomCode.trim().toUpperCase();
  const session = getTeamSessionForRoom(req, roomCode);
  if (!session) {
    res.status(401).json({ error: 'Please join this game with your team before answering.' });
    return;
  }

  const parsed = answerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Select one of the four answer options.' });
    return;
  }

  const result = await withGameLock(session.gameId, async () => {
    const [{ data: game }, { data: state }, { data: team }] = await Promise.all([
      admin.from('games').select('*').eq('id', session.gameId).maybeSingle(),
      admin.from('game_state').select('*').eq('game_id', session.gameId).maybeSingle(),
      admin.from('teams').select('*').eq('id', session.teamId).maybeSingle(),
    ]);

    if (!game) return { status: 404, body: { error: 'Game not found.' } };
    if (game.status === 'paused') {
      return { status: 409, body: { error: 'Game is currently paused.' } };
    }
    if (!isActiveGameStatus(game.status)) {
      return { status: 409, body: { error: 'Game is not running.' } };
    }
    if (!team || team.status !== 'approved') {
      return { status: 403, body: { error: 'Your team is not approved.' } };
    }
    if (!state || state.active_team_id !== team.id) {
      return { status: 403, body: { error: 'Only the active team can answer this question.' } };
    }
    if (!state.current_question_id || state.current_question_id !== parsed.data.question_id) {
      return { status: 409, body: { error: 'This question is no longer active.' } };
    }

    // Enforce server-authoritative timer (500ms grace for network latency only)
    const startedMs = state.question_started_at
      ? new Date(state.question_started_at).getTime()
      : 0;
    const deadlineMs = startedMs + Number(game.timer_seconds) * 1000 + 500;
    if (!startedMs || Date.now() > deadlineMs) {
      return { status: 409, body: { error: 'Time has expired! Answer rejected.' } };
    }

    // Check duplicate submission
    const { data: existingAnswer } = await admin
      .from('game_answers')
      .select('id')
      .eq('game_id', game.id)
      .eq('team_id', team.id)
      .eq('question_id', parsed.data.question_id)
      .maybeSingle();

    if (existingAnswer) {
      return { status: 409, body: { error: 'Your team has already submitted an answer for this question.' } };
    }

    const { data: question } = await admin
      .from('questions')
      .select('*')
      .eq('id', parsed.data.question_id)
      .maybeSingle();

    if (!question) {
      return { status: 404, body: { error: 'Question not found.' } };
    }

    const options = normalizeOptions(question.options);
    const correctIndex = normalizeCorrectOption(question.correct_option, options);
    const isCorrect = parsed.data.selected_option === correctIndex;
    const coinsAwarded = isCorrect ? 100 : -100;
    const nowIso = new Date().toISOString();

    const { error: insertErr } = await admin.from('game_answers').insert({
      game_id: game.id,
      team_id: team.id,
      question_id: question.id,
      selected_option: parsed.data.selected_option,
      is_correct: isCorrect,
      coins_awarded: coinsAwarded,
      answered_at: nowIso,
    });

    if (insertErr) {
      return { status: 409, body: { error: 'Answer already submitted.' } };
    }

    const newCoins = Number(team.coins || 0) + coinsAwarded;
    await admin.from('teams').update({ coins: newCoins }).eq('id', team.id);

    const askedCount = Number(state.questions_asked_count ?? game.questions_asked_count ?? 0) + 1;
    await admin.from('games').update({ questions_asked_count: askedCount }).eq('id', game.id);

    const answerEvent: LastGameEvent = {
      type: 'answer',
      team_id: team.id,
      team_name: team.team_name,
      title: isCorrect ? `${team.team_name}: Correct! (+100)` : `${team.team_name}: Incorrect (-100)`,
      detail: `${question.category} question resolved.`,
      coins_delta: coinsAwarded,
      correct_option: correctIndex,
      selected_option: parsed.data.selected_option,
      is_correct: isCorrect,
      timestamp: nowIso,
    };

    if (askedCount >= Number(game.question_limit)) {
      await finalizeGame(admin, game as GameRecord, {
        ...answerEvent,
        detail: `Final question reached (${askedCount}/${game.question_limit}). Final results saved!`,
      });
      return {
        status: 200,
        body: {
          is_correct: isCorrect,
          coins_awarded: coinsAwarded,
          correct_option: correctIndex,
          game_completed: true,
        },
      };
    }

    const nextTeamId = await getNextApprovedTeamId(admin, game.id, team.id);
    const { error: answerStateErr } = await safeGameStateWrite(admin, 'update', game.id, {
      active_team_id: nextTeamId,
      current_question_id: null,
      question_started_at: null,
      has_rolled_this_turn: false,
      paused_remaining_seconds: null,
      questions_asked_count: askedCount,
      turn_number: Number(state.turn_number || 0) + 1,
      last_event: answerEvent,
      updated_at: nowIso,
    });
    if (answerStateErr) {
      return {
        status: 500,
        body: { error: answerStateErr.message ? `Could not advance turn after answer: ${answerStateErr.message}` : 'Could not advance turn after answer.' },
      };
    }

    return {
      status: 200,
      body: {
        is_correct: isCorrect,
        coins_awarded: coinsAwarded,
        correct_option: correctIndex,
        game_completed: false,
      },
    };
  });

  res.status(result.status).json(result.body);
});

app.post('/api/games/:roomCode/timeout', async (req, res) => {
  const admin = getAdmin(res);
  if (!admin) return;

  const parsed = timeoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Missing question_id.' });
    return;
  }

  const roomCode = req.params.roomCode.trim().toUpperCase();
  const { data: game } = await admin
    .from('games')
    .select('*')
    .eq('room_code', roomCode)
    .maybeSingle();

  if (!game) {
    res.status(404).json({ error: 'Game not found.' });
    return;
  }

  const result = await withGameLock(game.id, async () => {
    const [{ data: freshGame }, { data: state }] = await Promise.all([
      admin.from('games').select('*').eq('id', game.id).maybeSingle(),
      admin.from('game_state').select('*').eq('game_id', game.id).maybeSingle(),
    ]);

    if (!freshGame || !isActiveGameStatus(freshGame.status) || !state) {
      return { status: 200, body: { resolved: false } };
    }
    if (!state.current_question_id || state.current_question_id !== parsed.data.question_id) {
      return { status: 200, body: { resolved: false } };
    }

    const startedMs = state.question_started_at
      ? new Date(state.question_started_at).getTime()
      : 0;
    const deadlineMs = startedMs + Number(freshGame.timer_seconds) * 1000;
    if (!startedMs || Date.now() < deadlineMs) {
      return { status: 409, body: { error: 'Timer has not expired yet on the server.' } };
    }

    const { data: question } = await admin
      .from('questions')
      .select('*')
      .eq('id', parsed.data.question_id)
      .maybeSingle();

    const options = question ? normalizeOptions(question.options) : [];
    const correctIndex = question ? normalizeCorrectOption(question.correct_option, options) : 0;

    let activeTeamName = 'Active team';
    if (state.active_team_id) {
      const { data: t } = await admin
        .from('teams')
        .select('team_name')
        .eq('id', state.active_team_id)
        .maybeSingle();
      if (t) activeTeamName = t.team_name;

      // Record 0-coin timeout if no submission exists
      const { data: existingAns } = await admin
        .from('game_answers')
        .select('id')
        .eq('game_id', freshGame.id)
        .eq('team_id', state.active_team_id)
        .eq('question_id', parsed.data.question_id)
        .maybeSingle();

      if (!existingAns) {
        await admin.from('game_answers').insert({
          game_id: freshGame.id,
          team_id: state.active_team_id,
          question_id: parsed.data.question_id,
          selected_option: null,
          is_correct: false,
          coins_awarded: 0,
          answered_at: new Date().toISOString(),
        });
      }
    }

    const askedCount =
      Number(state.questions_asked_count ?? freshGame.questions_asked_count ?? 0) + 1;
    await admin.from('games').update({ questions_asked_count: askedCount }).eq('id', freshGame.id);

    const nowIso = new Date().toISOString();
    const timeoutEvent: LastGameEvent = {
      type: 'timeout',
      team_id: state.active_team_id ?? undefined,
      team_name: activeTeamName,
      title: `${activeTeamName}: Time Expired (0 coins)`,
      detail: 'No answer was submitted before the server deadline.',
      coins_delta: 0,
      correct_option: correctIndex,
      selected_option: null,
      is_correct: false,
      timestamp: nowIso,
    };

    if (askedCount >= Number(freshGame.question_limit)) {
      await finalizeGame(admin, freshGame as GameRecord, {
        ...timeoutEvent,
        detail: `Final question timed out (${askedCount}/${freshGame.question_limit}). Final rankings saved!`,
      });
      return {
        status: 200,
        body: { resolved: true, correct_option: correctIndex, game_completed: true },
      };
    }

    const nextTeamId = await getNextApprovedTeamId(admin, freshGame.id, state.active_team_id);
    const { error: timeoutStateErr } = await safeGameStateWrite(admin, 'update', freshGame.id, {
      active_team_id: nextTeamId,
      current_question_id: null,
      question_started_at: null,
      has_rolled_this_turn: false,
      paused_remaining_seconds: null,
      questions_asked_count: askedCount,
      turn_number: Number(state.turn_number || 0) + 1,
      last_event: timeoutEvent,
      updated_at: nowIso,
    });
    if (timeoutStateErr) {
      return {
        status: 500,
        body: { error: timeoutStateErr.message ? `Could not advance turn after timeout: ${timeoutStateErr.message}` : 'Could not advance turn after timeout.' },
      };
    }

    return {
      status: 200,
      body: { resolved: true, correct_option: correctIndex, game_completed: false },
    };
  });

  res.status(result.status).json(result.body);
});

// Mount Vite in dev or serve dist/ in production
async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const httpServer = http.createServer(app);

  if (!isProd) {
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: hmrDisabled ? false : true,
        ws: hmrDisabled ? false : { server: httpServer },
        watch: hmrDisabled ? null : {},
      },
      appType: 'custom',
    });

    // When HMR is disabled (AI Studio preview), Vite 8's CSS transform still imports
    // updateStyle/removeStyle/createHotContext from /@vite/client, which would otherwise
    // open a failing WebSocket to port 24678. Serve a lightweight no-WS shim instead.
    if (hmrDisabled) {
      app.get('/@vite/client', (_req, res) => {
        res
          .status(200)
          .type('application/javascript')
          .set('Cache-Control', 'no-store')
          .end(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  }
  style.textContent = content;
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (!url || !queryToInject) return url;
  return url.includes('?') ? url + '&' + queryToInject : url + '?' + queryToInject;
}
export class ErrorOverlay extends HTMLElement {}
`);
      });
    }

    app.use(vite.middlewares);

    // Serve SPA HTML via Vite transforms; omit /@vite/client when HMR is intentionally disabled
    // so Vite 8's middlewareMode does not attempt a dead WebSocket connection on port 24678.
    app.use('*', async (req, res, next) => {
      if (req.originalUrl.startsWith('/api/')) {
        next();
        return;
      }
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf-8');
        let html = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        if (hmrDisabled) {
          html = html.replace(
            /<script\s+type="module"\s+src="\/@vite\/client"><\/script>\s*/gi,
            ''
          );
        }
        res
          .status(200)
          .set({ 'Content-Type': 'text/html', 'Cache-Control': 'no-store' })
          .end(html);
      } catch (err) {
        vite.ssrFixStacktrace(err as Error);
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ALGO QUEST server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ALGO QUEST server:', err);
  process.exit(1);
});
