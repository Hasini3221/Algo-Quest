-- ALGO QUEST (AlgoZenith) — Safe, Idempotent Migration Script
-- Review against your existing Supabase schema before executing.
-- This script NEVER drops tables or overwrites existing rows.

-- 1. Optional extension columns on existing tables (explained below):
--    games.registration_open: separates whether new teams can submit join requests from status transitions.
--    games.special_tile_config: stores organiser-configured rewards for Treasure Chest, Lucky Wheel, Bonus Coins, Start.
--    games.questions_asked_count: tracks how many questions have been served toward question_limit.
ALTER TABLE public.games
  ADD COLUMN IF NOT EXISTS registration_open boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS special_tile_config jsonb NOT NULL DEFAULT '{"treasure_min_coins":50,"treasure_max_coins":150,"bonus_coins":75,"start_bonus_coins":50,"lucky_wheel_outcomes":[-50,50,100,150,200,0]}'::jsonb,
  ADD COLUMN IF NOT EXISTS questions_asked_count integer NOT NULL DEFAULT 0;

--    teams.token_color: persists each team's unique board token color across reloads and devices.
ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS token_color text;

--    game_state.has_rolled_this_turn: enforces one dice roll per turn server-side.
--    game_state.paused_remaining_seconds: preserves remaining question timer across pause/resume.
--    game_state.last_event: broadcasts dice, special tile, answer result, and timeout summaries via Realtime.
--    game_state.questions_asked_count: keeps turn/question limit counter synced inside the Realtime game_state row.
ALTER TABLE public.game_state
  ADD COLUMN IF NOT EXISTS has_rolled_this_turn boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS paused_remaining_seconds integer,
  ADD COLUMN IF NOT EXISTS last_event jsonb,
  ADD COLUMN IF NOT EXISTS questions_asked_count integer NOT NULL DEFAULT 0;

-- 2. Integrity constraints (prevents duplicate team names per game & duplicate submissions)
CREATE UNIQUE INDEX IF NOT EXISTS teams_unique_name_per_game_idx
  ON public.teams (game_id, lower(trim(team_name)));

CREATE UNIQUE INDEX IF NOT EXISTS game_answers_unique_submission_idx
  ON public.game_answers (game_id, team_id, question_id);

CREATE UNIQUE INDEX IF NOT EXISTS game_results_unique_team_per_game_idx
  ON public.game_results (game_id, team_id);

CREATE UNIQUE INDEX IF NOT EXISTS game_questions_unique_question_per_game_idx
  ON public.game_questions (game_id, question_id);

CREATE UNIQUE INDEX IF NOT EXISTS games_unique_room_code_idx
  ON public.games (upper(trim(room_code)));

-- 3. Row Level Security (RLS) hardening
--    Backend API / Edge Functions execute privileged mutations with the service_role key.
--    Players cannot directly write coins, positions, answers, game_state, or read correct_option.
ALTER TABLE public.organisers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_state ENABLE ROW LEVEL SECURITY;

-- Organisers can read their own organiser record
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'organisers' AND policyname = 'organisers_read_own'
  ) THEN
    CREATE POLICY organisers_read_own ON public.organisers
      FOR SELECT TO authenticated
      USING (user_id = auth.uid());
  END IF;
END $$;

-- Only verified organisers can manage questions directly (anon/players cannot read correct_option)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'questions' AND policyname = 'questions_organiser_all'
  ) THEN
    CREATE POLICY questions_organiser_all ON public.questions
      FOR ALL TO authenticated
      USING (EXISTS (SELECT 1 FROM public.organisers o WHERE o.user_id = auth.uid()))
      WITH CHECK (EXISTS (SELECT 1 FROM public.organisers o WHERE o.user_id = auth.uid()));
  END IF;
END $$;

-- Public read policies strictly for Realtime-subscribed game state tables (no direct client writes)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'games' AND policyname = 'games_public_read'
  ) THEN
    CREATE POLICY games_public_read ON public.games FOR SELECT TO anon, authenticated USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'teams' AND policyname = 'teams_public_read'
  ) THEN
    CREATE POLICY teams_public_read ON public.teams FOR SELECT TO anon, authenticated USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'game_state' AND policyname = 'game_state_public_read'
  ) THEN
    CREATE POLICY game_state_public_read ON public.game_state FOR SELECT TO anon, authenticated USING (true);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE tablename = 'game_results' AND policyname = 'game_results_public_read'
  ) THEN
    CREATE POLICY game_results_public_read ON public.game_results FOR SELECT TO anon, authenticated USING (true);
  END IF;
END $$;

-- 4. Ensure Realtime publication contains the 4 synchronized tables (safe/idempotent)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.games; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.teams; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.game_state; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.game_results; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;
