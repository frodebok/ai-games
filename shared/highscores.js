// Shared Supabase Highscore client for ai-games
// Uses Supabase publishable key + Row Level Security (SELECT & INSERT only)
// Deduplicated per player via public.leaderboard view (one best score per player per game)

export const SUPABASE_URL = "https://vrnndoyfwizulrwfsbfb.supabase.co";
export const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_vP8yVitr3nXp0dmNDmWQkA_o02iAm-M";

const PLAYER_NAME_KEY = "ai_games_player_name_v1";
const PLAYER_ID_KEY = "ai_games_player_id_v1";

export function getPlayerId() {
  try {
    let id = localStorage.getItem(PLAYER_ID_KEY);
    if (!id) {
      id = (crypto && crypto.randomUUID)
        ? crypto.randomUUID()
        : `p_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      localStorage.setItem(PLAYER_ID_KEY, id);
    }
    return id;
  } catch {
    return "anon";
  }
}

export function getPlayerName() {
  try {
    return (localStorage.getItem(PLAYER_NAME_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function setPlayerName(name) {
  const clean = String(name || "").trim().slice(0, 24);
  try {
    if (clean) localStorage.setItem(PLAYER_NAME_KEY, clean);
  } catch {}
  return clean;
}

function headers(extra = {}) {
  return {
    apikey: SUPABASE_PUBLISHABLE_KEY,
    "Content-Type": "application/json",
    ...extra,
  };
}

/**
 * Fetch deduplicated top highscores for a game (one best score per player).
 * @param {string} game - e.g. 'manual-3d', 'froskehopp'
 * @param {{ limit?: number, ascending?: boolean }} opts
 */
export async function fetchLeaderboard(game, { limit = 10, ascending = false } = {}) {
  const dir = ascending ? "asc" : "desc";
  const params = new URLSearchParams({
    select: "id,player_name,score,meta,created_at",
    game: `eq.${game}`,
    order: `score.${dir},created_at.asc`,
    limit: String(limit),
  });
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/leaderboard?${params.toString()}`, {
      method: "GET",
      headers: headers(),
    });
    if (!res.ok) return { data: [], error: `HTTP ${res.status}` };
    const data = await res.json();
    return { data: Array.isArray(data) ? data : [], error: null };
  } catch (err) {
    return { data: [], error: err?.message || "Offline" };
  }
}

/**
 * Look up a player's current best score for a game (case-insensitive name match).
 */
export async function fetchPlayerBest(game, playerName) {
  const cleanName = String(playerName || "").trim();
  if (!cleanName) return null;
  const params = new URLSearchParams({
    select: "score,player_name",
    game: `eq.${game}`,
    player_name: `ilike.${cleanName}`,
    order: "score.desc",
    limit: "1",
  });
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/leaderboard?${params.toString()}`, {
      method: "GET",
      headers: headers(),
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return rows && rows[0] ? Number(rows[0].score) : null;
  } catch {
    return null;
  }
}

/**
 * Submit a new score to the shared leaderboard.
 * Skips inserting if the same player already has an equal or better score.
 */
export async function submitScore(game, playerName, score, meta = {}) {
  const cleanName = setPlayerName(playerName);
  const numScore = Math.round(Number(score) * 100) / 100;
  if (!cleanName) return { ok: false, error: "Skriv inn et navn først" };
  if (!Number.isFinite(numScore) || numScore <= 0) return { ok: false, error: "Ugyldig score" };

  const existingBest = await fetchPlayerBest(game, cleanName);
  if (existingBest !== null && existingBest >= numScore) {
    return {
      ok: true,
      improved: false,
      existingBest,
      error: null,
    };
  }

  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/highscores`, {
      method: "POST",
      headers: headers({ Prefer: "return=representation" }),
      body: JSON.stringify({
        game,
        player_name: cleanName,
        score: numScore,
        meta: { ...meta, player_id: getPlayerId() },
      }),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      return { ok: false, error: `Kunne ikke lagre (${res.status}) ${txt}`.trim() };
    }
    const rows = await res.json().catch(() => []);
    return { ok: true, improved: true, row: rows[0] || null, error: null };
  } catch (err) {
    return { ok: false, error: "Ingen nettforbindelse" };
  }
}
