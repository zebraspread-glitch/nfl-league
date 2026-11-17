// Shared Sleeper -> MGL franchise resolution for the fetch-sleeper-* scripts.
//
// Sleeper's roster_id is assigned by join order and means nothing to us, and
// managers rename their handles between seasons, so the stable key is a
// hand-kept username map. Old handles are kept alongside current ones.
// Mirrors SLEEPER_USERNAME_TO_TEAM_ID in lib/sleeper.ts — update both when
// someone joins or renames.

export const USERNAME_TO_FRANCHISE = {
  dimmymgl: "Dimmy", // old handle
  dimmmmy: "Dimmy", // renamed mid-2026
  thomopatto: "Thomo", // old handle
  thomoo: "Thomo",
  deaaroncronin: "De'Aaron Cronin",
  ginnivanjefferson: "GinniVan Jefferson",
  lavarballs27: "Lavar Balls", // old handle
  lavarballsmgl: "Lavar Balls", // old handle
  ballsmgl: "Lavar Balls", // renamed mid-2026
  monkevengence: "Monke Vengeance",
  tinklevanginkel: "Tinkle Van Ginkel",
  lucasdalts98746: "Dalts", // old handle
  tyhillmgl: "Dalts",
  pahomgl: "Paho",
  chicook: "ChiChi",
  brownlowrow: "Brownlowrowbottom",
  luckybison: "Lucky Bison",
};

/**
 * Sleeper username -> franchise id, for the graphics that key off the numeric
 * ids in badges.mjs. Mirrors SLEEPER_USERNAME_TO_TEAM_ID in lib/sleeper.ts and
 * is derived from the map above, so a rename only has to be added once.
 */
const FRANCHISE_ID = {
  Dimmy: 1, Thomo: 2, "De'Aaron Cronin": 3, 'GinniVan Jefferson': 4,
  'Lavar Balls': 5, 'Monke Vengeance': 6, 'Tinkle Van Ginkel': 7, Dalts: 8,
  Paho: 9, ChiChi: 10, Brownlowrowbottom: 11, 'Lucky Bison': 12,
};
export const USERNAME_TO_FRANCHISE_ID = Object.fromEntries(
  Object.entries(USERNAME_TO_FRANCHISE).map(([handle, name]) => [handle, FRANCHISE_ID[name]]),
);

/**
 * roster_id -> franchise name, resolved through each roster's owner.
 * Throws rather than emitting a "Team N" placeholder, so an unmapped manager
 * fails the fetch loudly instead of quietly landing in committed data.
 */
export function franchiseByRoster(rosters, users) {
  const userById = new Map(users.map((u) => [u.user_id, u]));
  const map = new Map();
  for (const roster of rosters) {
    const user = roster.owner_id ? userById.get(roster.owner_id) : undefined;
    const name = user && USERNAME_TO_FRANCHISE[user.display_name.toLowerCase()];
    if (!name) {
      throw new Error(
        `Roster ${roster.roster_id} has no franchise mapping ` +
          `(owner "${user ? user.display_name : "none"}"). Add it to USERNAME_TO_FRANCHISE.`,
      );
    }
    map.set(roster.roster_id, name);
  }
  return map;
}

/** "Nov 20, 6:08am" in league time, matching the scraped NFL.com date format. */
export function formatTradeDate(ms) {
  const parts = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Melbourne",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(new Date(ms));
  const get = (type) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("month")} ${get("day")}, ${get("hour")}:${get("minute")}${get("dayPeriod").toLowerCase().replace(/\./g, "")}`;
}
