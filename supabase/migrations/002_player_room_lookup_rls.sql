-- ALGO QUEST (AlgoZenith) — Safe Player Room Lookup & RLS Policies
-- Idempotent script: keeps Row Level Security (RLS) ENABLED on all tables.
-- Never disables RLS, never drops tables, and never exposes questions.correct_option or organisers.

-- 1. Ensure RLS remains enabled on all application tables
ALTER TABLE public.organisers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_questions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.game_state ENABLE ROW LEVEL SECURITY;

-- 2. Secure server-side RPC for looking up a game by room code
--    Runs with SECURITY DEFINER so players can validate a specific room code
--    even if direct SELECT access to public.games is restricted.
--    Exposes ONLY safe public room metadata (no answers, no organiser data).
CREATE OR REPLACE FUNCTION public.lookup_game_by_room_code(p_room_code text)
RETURNS TABLE (
  id uuid,
  room_code text,
  status text,
  question_limit integer,
  timer_seconds integer,
  registration_open boolean,
  special_tile_config jsonb,
  questions_asked_count integer,
  created_at timestamptz
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    g.id,
    g.room_code,
    g.status::text,
    g.question_limit,
    g.timer_seconds,
    g.registration_open,
    g.special_tile_config,
    g.questions_asked_count,
    g.created_at
  FROM public.games g
  WHERE upper(trim(g.room_code)) = upper(trim(coalesce(p_room_code, '')))
    AND trim(coalesce(p_room_code, '')) <> ''
  LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.lookup_game_by_room_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_game_by_room_code(text) TO anon, authenticated;
