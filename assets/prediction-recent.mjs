// Current-season match logs, captured before a forecast. No browser requests per player.
export const RECENT_FIELDS = ["fixture", "round", "kickoff_time", "minutes", "starts",
  "opponent_team", "was_home", "goals_scored", "assists", "expected_goals",
  "expected_assists", "expected_goals_conceded", "defensive_contribution", "bonus",
  "saves", "total_points"];

export function recentMatches(player, fixtures, gameweek) {
  const data = player.prediction_recent;
  if (!data || !Array.isArray(data.matches)) return [];
  const cutoff = Date.parse(data.capturedAt);
  if (!Number.isFinite(cutoff)) return [];
  const finished = new Set(fixtures.filter(f => f.finished && f.event < gameweek).map(f => f.id));
  const seen = new Set();
  return data.matches.filter(r => {
    if (seen.has(r.fixture) || !finished.has(r.fixture) || !(r.round < gameweek) ||
        !Number.isFinite(r.minutes) || r.minutes < 0 || r.minutes > 90 ||
        !Number.isFinite(Date.parse(r.kickoff_time)) || Date.parse(r.kickoff_time) >= cutoff) return false;
    seen.add(r.fixture); return true;
  }).sort((a,b) => Date.parse(b.kickoff_time)-Date.parse(a.kickoff_time));
}
