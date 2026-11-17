import { SeasonPredictor } from "@/components/season-predictor";
import { PageIntro } from "@/components/ui";
import { TEAMS } from "@/lib/teams";
import { CURRENT_SEASON, getCurrentSeasonMatchups } from "@/lib/league-data";
import { getSeasonGames } from "@/lib/games";
import { REGULAR_SEASON_WEEKS, type PickMap } from "@/lib/predictor";

export const metadata = { title: "Season Predictor - MGL Fantasy" };

export default async function PredictorPage() {
  const matchups = Array.from({ length: REGULAR_SEASON_WEEKS }, (_, i) => i + 1).flatMap((week) =>
    getCurrentSeasonMatchups(week),
  );

  // Weeks already played are not up for tipping. Their real results seed the
  // ladder, so the season is predicted from where it actually stands rather
  // than from 0-0. The fixture and the game log are keyed differently, so the
  // two are matched on the week and the pair of franchises.
  const played = await getSeasonGames(CURRENT_SEASON);
  const byPairing = new Map(
    played.map((g) => [`${g.week}|${[g.home.teamId, g.away.teamId].sort((a, b) => a - b).join("-")}`, g]),
  );
  const results: PickMap = {};
  for (const m of matchups) {
    const g = byPairing.get(`${m.week}|${[m.home.team.id, m.away.team.id].sort((a, b) => a - b).join("-")}`);
    if (!g) continue;
    const home = g.home.teamId === m.home.team.id ? g.home : g.away;
    const away = home === g.home ? g.away : g.home;
    const homeWon = home.total >= away.total;
    results[m.id] = {
      winnerId: homeWon ? m.home.team.id : m.away.team.id,
      margin: Math.round(Math.abs(home.total - away.total)),
      winnerScore: homeWon ? home.total : away.total,
      loserScore: homeWon ? away.total : home.total,
    };
  }

  const toTip = matchups.length - Object.keys(results).length;

  return (
    <div>
      <PageIntro
        title="Season Predictor"
        subtitle={
          toTip === matchups.length
            ? `Tip any ${CURRENT_SEASON} games and let the model fill the rest`
            : `${CURRENT_SEASON} so far is locked in — tip the last ${toTip} games or let the model fill them`
        }
      />
      <SeasonPredictor matchups={matchups} teams={TEAMS} season={CURRENT_SEASON} results={results} />
    </div>
  );
}
