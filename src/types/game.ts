export type QuestionCategory = 'Java' | 'Python' | 'C' | 'Logic Puzzle';

export type GameStatus =
  | 'draft'
  | 'registration_open'
  | 'waiting_for_approval'
  | 'ready'
  | 'in_progress'
  | 'running'
  | 'paused'
  | 'completed';

export type TeamStatus = 'pending' | 'approved' | 'rejected';

export type TileType =
  | 'Start'
  | 'Java'
  | 'Python'
  | 'C'
  | 'Logic Puzzle'
  | 'Treasure Chest'
  | 'Lucky Wheel'
  | 'Bonus Coins';

export interface SpecialTileConfig {
  treasure_min_coins: number;
  treasure_max_coins: number;
  bonus_coins: number;
  start_bonus_coins: number;
  lucky_wheel_outcomes: number[];
}

export interface OrganiserRecord {
  id: string;
  name: string;
  user_id: string;
  created_at: string;
}

export interface QuestionRecord {
  id: string;
  category: QuestionCategory;
  question_text: string;
  options: string[];
  correct_option: number; // 0-3 index (or string matched safely on server)
  created_at: string;
}

export interface PublicQuestion {
  id: string;
  category: QuestionCategory;
  question_text: string;
  options: string[];
  // correct_option intentionally excluded until submitted or timed out
}

export interface GameRecord {
  id: string;
  room_code: string;
  status: GameStatus;
  question_limit: number;
  timer_seconds: number;
  created_at: string;
  registration_open?: boolean;
  special_tile_config?: SpecialTileConfig;
  questions_asked_count?: number;
}

export interface TeamRecord {
  id: string;
  game_id: string;
  team_name: string;
  coins: number;
  position: number;
  status: TeamStatus;
  created_at: string;
  token_color?: string;
}

export interface GameQuestionRecord {
  id: string;
  game_id: string;
  question_id: string;
  question_order: number;
}

export interface GameResultRecord {
  id: string;
  game_id: string;
  team_id: string;
  final_coins: number;
  final_position: number;
  rank: number;
  created_at: string;
  team_name?: string;
}

export interface GameAnswerRecord {
  id: string;
  game_id: string;
  team_id: string;
  question_id: string;
  selected_option: number | null;
  is_correct: boolean;
  coins_awarded: number;
  answered_at: string;
}

export interface LastGameEvent {
  type: 'dice' | 'answer' | 'timeout' | 'treasure' | 'wheel' | 'bonus' | 'start' | 'system';
  team_id?: string;
  team_name?: string;
  title: string;
  detail: string;
  coins_delta?: number;
  correct_option?: number | null;
  selected_option?: number | null;
  is_correct?: boolean;
  dice_value?: number;
  timestamp: string;
}

export interface GameStateRecord {
  game_id: string;
  active_team_id: string | null;
  current_question_id: string | null;
  dice_value: number | null;
  turn_number: number;
  question_started_at: string | null;
  updated_at: string;
  has_rolled_this_turn?: boolean;
  paused_remaining_seconds?: number | null;
  last_event?: LastGameEvent | null;
  questions_asked_count?: number;
}

export interface AnswerResultEvent {
  id: string;
  team_id: string;
  team_name: string;
  question_id: string;
  selected_option: number | null;
  is_correct: boolean;
  coins_awarded: number;
  reason: 'Correct Answer' | 'Incorrect Answer' | "Time's Up";
  answered_at: string;
}

export interface PublicGameSnapshot {
  game: GameRecord;
  teams: TeamRecord[];
  gameState: GameStateRecord | null;
  currentQuestion: PublicQuestion | null;
  results: GameResultRecord[];
  lastAnswerResult?: AnswerResultEvent | null;
  serverTime: string;
  totalConfiguredQuestions: number;
}

export interface GameHistoryItem {
  game: GameRecord;
  team_count: number;
  winner_name: string | null;
  winner_coins: number | null;
  results: GameResultRecord[];
}
