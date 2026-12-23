import { getAccessToken } from './supabase';
import type {
  GameHistoryItem,
  GameRecord,
  GameStatus,
  PublicGameSnapshot,
  QuestionCategory,
  QuestionRecord,
  SpecialTileConfig,
  TeamRecord,
} from '../types/game';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function apiRequest<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'ALGO-QUEST',
    ...(options.headers as Record<string, string> | undefined),
  };

  if (options.auth) {
    const token = await getAccessToken();
    if (!token) {
      throw new ApiError('Your organiser session has expired. Please sign in again.', 401);
    }
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
    credentials: 'include',
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof payload?.error === 'string'
        ? payload.error
        : `Request failed (${res.status}). Please try again.`;
    throw new ApiError(msg, res.status);
  }
  return payload as T;
}

export interface ServerHealth {
  ok: boolean;
  supabaseConfigured: boolean;
  serverRoleConfigured: boolean;
  organiserAliasConfigured: boolean;
}

export const api = {
  health: () => apiRequest<ServerHealth>('/api/health', { cache: 'no-store' }),

  organiserLogin: (identifier: string, password: string) =>
    apiRequest<{
      access_token: string;
      refresh_token: string;
      organiser: { id: string; name: string; user_id: string };
    }>('/api/auth/organiser-login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),

  verifyOrganiser: () =>
    apiRequest<{ organiser: { id: string; name: string; user_id: string } }>(
      '/api/auth/verify-organiser',
      { auth: true }
    ),

  // Organiser dashboard data
  listQuestions: () =>
    apiRequest<{ questions: QuestionRecord[] }>('/api/organiser/questions', { auth: true }),

  createQuestion: (input: {
    category: QuestionCategory;
    question_text: string;
    options: [string, string, string, string];
    correct_option: number;
  }) =>
    apiRequest<{ question: QuestionRecord }>('/api/organiser/questions', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    }),

  updateQuestion: (
    id: string,
    input: {
      category: QuestionCategory;
      question_text: string;
      options: [string, string, string, string];
      correct_option: number;
    }
  ) =>
    apiRequest<{ question: QuestionRecord }>(`/api/organiser/questions/${encodeURIComponent(id)}`, {
      method: 'PUT',
      auth: true,
      body: JSON.stringify(input),
    }),

  deleteQuestion: (id: string) =>
    apiRequest<{ deleted: boolean }>(`/api/organiser/questions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      auth: true,
    }),

  listGames: () =>
    apiRequest<{ games: GameHistoryItem[] }>('/api/organiser/games', { auth: true }),

  getGameDetail: (gameId: string) =>
    apiRequest<{
      game: GameRecord;
      teams: TeamRecord[];
      selectedQuestionIds: string[];
      snapshot: PublicGameSnapshot;
    }>(`/api/organiser/games/${encodeURIComponent(gameId)}`, { auth: true }),

  createGame: (input: {
    question_limit: number;
    timer_seconds: number;
    selected_question_ids: string[];
    special_tile_config: SpecialTileConfig;
    open_registration?: boolean;
  }) =>
    apiRequest<{ game: GameRecord }>('/api/organiser/games', {
      method: 'POST',
      auth: true,
      body: JSON.stringify(input),
    }),

  updateGameConfig: (
    gameId: string,
    input: {
      question_limit?: number;
      timer_seconds?: number;
      selected_question_ids?: string[];
      special_tile_config?: SpecialTileConfig;
      registration_open?: boolean;
      status?: GameStatus;
    }
  ) =>
    apiRequest<{ game: GameRecord }>(`/api/organiser/games/${encodeURIComponent(gameId)}`, {
      method: 'PATCH',
      auth: true,
      body: JSON.stringify(input),
    }),

  setGameStatus: (gameId: string, action: 'open_registration' | 'close_registration' | 'ready' | 'start' | 'pause' | 'resume' | 'end') =>
    apiRequest<{ game: GameRecord; message: string }>(
      `/api/organiser/games/${encodeURIComponent(gameId)}/status`,
      {
        method: 'POST',
        auth: true,
        body: JSON.stringify({ action }),
      }
    ),

  reviewTeam: (teamId: string, decision: 'approved' | 'rejected', gameId?: string) =>
    apiRequest<{ team: TeamRecord }>(`/api/organiser/teams/${encodeURIComponent(teamId)}/review`, {
      method: 'POST',
      auth: true,
      body: JSON.stringify(gameId ? { decision, game_id: gameId } : { decision }),
    }),

  advanceTurn: (gameId: string) =>
    apiRequest<{ ok: boolean }>(`/api/organiser/games/${encodeURIComponent(gameId)}/advance-turn`, {
      method: 'POST',
      auth: true,
    }),

  // Player & public routes
  getPublicGame: (roomCode: string) =>
    apiRequest<PublicGameSnapshot>(`/api/games/${encodeURIComponent(roomCode)}/public`),

  getMyTeam: (roomCode: string) =>
    apiRequest<{ team: TeamRecord | null }>(`/api/games/${encodeURIComponent(roomCode)}/me`),

  joinGame: (roomCode: string, teamName: string) =>
    apiRequest<{ team: TeamRecord; game: GameRecord }>(
      `/api/games/${encodeURIComponent(roomCode)}/join`,
      {
        method: 'POST',
        body: JSON.stringify({ team_name: teamName }),
      }
    ),

  rollDice: (roomCode: string) =>
    apiRequest<{
      dice_value: number;
      new_position: number;
      tile_type: string;
      event_title: string;
      event_detail: string;
      coins_delta?: number;
      question_id?: string | null;
    }>(`/api/games/${encodeURIComponent(roomCode)}/roll`, {
      method: 'POST',
    }),

  submitAnswer: (roomCode: string, questionId: string, selectedOption: number) =>
    apiRequest<{
      is_correct: boolean;
      coins_awarded: number;
      correct_option: number;
      game_completed: boolean;
    }>(`/api/games/${encodeURIComponent(roomCode)}/answer`, {
      method: 'POST',
      body: JSON.stringify({ question_id: questionId, selected_option: selectedOption }),
    }),

  reportTimeout: (roomCode: string, questionId: string) =>
    apiRequest<{
      resolved: boolean;
      correct_option?: number;
      game_completed?: boolean;
    }>(`/api/games/${encodeURIComponent(roomCode)}/timeout`, {
      method: 'POST',
      body: JSON.stringify({ question_id: questionId }),
    }),
};
