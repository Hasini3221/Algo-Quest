// Supabase Edge Function: game-action
// Deploy with: supabase functions deploy game-action
// Uses Deno environment variables (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY) — never expose service_role to browsers.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': Deno.env.get('ALLOWED_ORIGIN') ?? '',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-team-session',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'Server environment is not configured' }, 500);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const authHeader = req.headers.get('Authorization') ?? '';
  const body = await req.json().catch(() => null);
  if (!body || typeof body.action !== 'string') {
    return json({ error: 'Invalid request body' }, 400);
  }

  if (body.action === 'verify_organiser') {
    const token = authHeader.replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Missing bearer token' }, 401);
    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userData.user) return json({ error: 'Unauthorised' }, 401);

    const { data: org } = await admin
      .from('organisers')
      .select('id, name, user_id')
      .eq('user_id', userData.user.id)
      .maybeSingle();

    if (!org) return json({ error: 'Account is not registered as an AlgoZenith organiser' }, 403);
    return json({ organiser: org });
  }

  if (body.action === 'roll_dice') {
    const { room_code, team_id } = body;
    if (!room_code || !team_id) return json({ error: 'Missing room_code or team_id' }, 400);

    const { data: game } = await admin
      .from('games')
      .select('*')
      .eq('room_code', String(room_code).trim().toUpperCase())
      .maybeSingle();
    if (!game || game.status !== 'running') {
      return json({ error: 'Game is not currently running' }, 409);
    }

    const { data: state } = await admin
      .from('game_state')
      .select('*')
      .eq('game_id', game.id)
      .maybeSingle();
    if (!state || state.active_team_id !== team_id) {
      return json({ error: 'It is not your team turn' }, 403);
    }
    if (state.current_question_id || state.has_rolled_this_turn) {
      return json({ error: 'Turn action already taken' }, 409);
    }

    const diceBytes = new Uint32Array(1);
    crypto.getRandomValues(diceBytes);
    const diceValue = (diceBytes[0] % 6) + 1;

    const { data: team } = await admin
      .from('teams')
      .select('*')
      .eq('id', team_id)
      .eq('game_id', game.id)
      .maybeSingle();
    if (!team || team.status !== 'approved') return json({ error: 'Team is not approved' }, 403);

    const newPosition = (Number(team.position || 0) + diceValue) % 24;
    await admin.from('teams').update({ position: newPosition }).eq('id', team_id);
    await admin
      .from('game_state')
      .update({
        dice_value: diceValue,
        has_rolled_this_turn: true,
        updated_at: new Date().toISOString(),
      })
      .eq('game_id', game.id);

    return json({ dice_value: diceValue, new_position: newPosition });
  }

  return json({ error: 'Unsupported action. Use the Express /api/* backend for full game actions.' }, 400);
});
