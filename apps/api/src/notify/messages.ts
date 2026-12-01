import type { MatchResult } from '@tourney/bracket';
import type { TournamentProjection, TournamentSettings } from '@tourney/protocol';
import type { MatchBetSummary, TournamentBetSummary } from '../bets/betting.js';
import type { DiscordPost, Embed } from './discord-out.js';

/** Texts of the Discord notifications (pure functions, one language per installation). */

export type Lang = 'de' | 'en';

const T = {
  de: {
    single: 'Single Elimination',
    double: 'Double Elimination',
    fixtures: 'Ligaspieltag',
    ffa: 'Neuro Brawl',
    players: 'Plätze',
    teams: 'Teams',
    mode1: '1v1 Deathmatch',
    modeTdm: '{k}on{k} Team-Deathmatch',
    modeMh: '{k}on{k} Monster Hunt (Zeitrennen)',
    announce: '📣 **{name}** – Anmeldung offen! {mode}, {size}, {format}.{start} Anmelden: {link}',
    start: ' Start: {when}.',
    checkIn:
      '🟢 Check-in für **{name}** läuft, der Server ist online. Verbinden mit deinem persönlichen Befehl von der Website: {link} – Start spätestens {when}.',
    forfeit: '{w} gewinnt kampflos gegen {l}',
    simulated: '{w} schlägt {l} (simuliert){score}',
    override: '{w} gewinnt gegen {l} (vom Veranstalter festgelegt)',
    played: '{w} schlägt {l}{score}',
    champion: '🏆 **{w}** gewinnt **{name}**!{places} Turnierbaum: {link}',
    dmCheckIn:
      'Der Server für **{name}** ist online, der Check-in läuft. In der UT-Konsole eingeben:{connect}\n(Persönlicher Zugang, bitte nicht weitergeben.) Turnier: {link}',
    dmCheckInNoAddr:
      'Der Check-in für **{name}** läuft. Deinen Verbindungsbefehl findest du hier: {link}',
    dmMatch:
      'Dein Match **{match}** gegen **{opp}** in **{name}** beginnt jetzt (Map-Vote).{connect}',
    dmReminder: '⏰ **{name}** beginnt {when}. Du bist angemeldet: {link}',
    dmJoinedTeam: 'Du bist jetzt im Team **{team}** für **{name}**: {link}',
    dmTeamJoin: '**{who}** ist deinem Team **{team}** in **{name}** beigetreten.',
    dmOut: '**{name}**: {who} ist ausgeschieden – Platz {place}. Danke fürs Mitspielen!',
    dmOutYou: '**{name}**: Du bist ausgeschieden – Platz {place}. Danke fürs Mitspielen!',
    dmWon: '🏆 Glückwunsch! {who} hat **{name}** gewonnen.',
    dmWonYou: '🏆 Glückwunsch! Du hast **{name}** gewonnen.',
    eChampion: '🏆 {w} gewinnt {name}!',
    eMode: 'Modus',
    eFormat: 'Format',
    eSize: 'Plätze',
    eStart: 'Start',
    eSignUp: 'Anmeldung offen – jetzt auf der Website anmelden.',
    eCheckInTitle: '🟢 Check-in: {name}',
    eCheckIn:
      'Der Server ist online. Verbinde dich mit deinem persönlichen Befehl von der Website.',
    eStartLatest: 'Start spätestens',
    eGame: 'Spiel {n}',
    eSeries: 'Serie',
    eBets: '💰 Wetten',
    ePlaces: 'Platzierungen',
    eBracket: 'Zum Turnierbaum',
    eBetsOpenTitle: '🎲 Wetten offen: {a} vs {b}',
    eBetsOpen: 'Noch mindestens **{sec} s**, dann startet der Countdown. [Jetzt wetten]({link})',
    eBetsClosedTitle: '🔒 Wetten geschlossen: {a} vs {b}',
    ePool: 'Pool',
    eBiggest: 'Größte Wette',
    eOdds: 'Quote {odds}',
    eBetsSummary: '📊 Wetten',
    eNoGame: 'kein Spiel gespielt',
    betsOpen: '🎲 Wetten offen: **{a}** vs **{b}** – noch mindestens {sec} s: {link}',
    betsClosed: '🔒 Wetten geschlossen: **{a}** vs **{b}** – Pool {pool} · {sides}{big}',
    betsSide: '{name} {odds} ({n})',
    betsOne: '1 Wette',
    betsMany: '{n} Wetten',
    betsBig: ' · größte Wette: {who} {amount} auf {pick}',
    betsPaid: '💰 {upset}{bets} auf **{w}**: +{profit}{best}',
    betsUpset: 'Überraschung! ',
    betsBest: ' – größter Gewinn: {who} +{profit} ({odds})',
    betsNoGame: '↩️ Wetten zurückgezahlt (kein Spiel gespielt)',
    betsOneSided: '↩️ Wetten zurückgezahlt (nur auf eine Seite gewettet)',
    betsTournament: '📊 Wetten: {parts}',
    betsTop: 'größter Gewinner {who} {net}',
    betsFlop: 'größter Verlierer {who} {net}',
    betsVersus: 'Mensch vs. Maschine: Menschen {h} / Bots {b}',
    // Challenges (decision 339)
    chFriendly: 'Freundschaftsspiel',
    chStake: '{n} je Team',
    chDm: '{k}v{k} Deathmatch · Bo{n}',
    chMh: 'Monster Hunt 5v5 · {hard}',
    chVote: 'Map-Abstimmung',
    chHard_normal: 'Normal',
    chHard_hard: 'Hart',
    chHard_nightmare: 'Albtraum',
    chOpen: 'alle',
    chNew:
      '⚔️ **{from}** fordert dein Team heraus: {format} · {map} · {stake} · {when}. Antworten bis {until}: {link}',
    chCounter:
      '↩️ **{from}** antwortet mit einem Gegenvorschlag: {format} · {map} · {stake} · {when}. Antworten bis {until}: {link}',
    chRematch:
      '🔁 **{from}** will eine Revanche: {format} · {map} · {stake} · {when}. Antworten bis {until}: {link}',
    chAccepted: '✅ **{to}** nimmt deine Challenge an: {when}.{held} {link}',
    chHeld: ' Beide Einsätze ({stake}) liegen in Treuhand.',
    chDeclined: '❌ **{to}** lehnt deine Challenge ab. Dein Einsatz ist zurück.',
    cupDrawn:
      '🎟️ Du spielst in **{name}**: {n} Teams wollten, {size} Plätze – dein Team ist dabei. {link}',
    cupNotDrawn:
      '🎟️ **{name}**: {n} Teams wollten, {size} Plätze – diesmal waren andere an der Reihe. Beim nächsten Cup stehst du weiter vorn.{back} {link}',
    cupBack: ' Dein Ticket ist zurück.',
    cupUnfit:
      '🎟️ **{name}**: Deine Aufstellung passt nicht mehr zu den Regeln ({why}) – dein Team ist abgemeldet.{back} Passt sie wieder, melde es neu an (mit „Automatisch anmelden“ geschieht das von selbst). {link}',
    cupUnfitBots: '{n} von {size} Bots dürfen spielen',
    cupUnfitSkill: 'Skill bis {n}',
    cupUnfitRating: 'Wertung bis {n}',
    cupUnfitStars: 'höchstens {n} Bots mit Skill 6–7',
    cupUnfitValue: 'Teamwert bis {n}',
    eBrPlanned: '🥊 Neuro Brawl · KW {week}',
    eBrPlannedText:
      'Diese Woche: **{mode}** mit **{size} Bots**, alle gegen alle. Jedes Team ist automatisch dabei – Bot wählen oder abmelden bis {lock}.',
    eBrStart: 'Start',
    eBrPrize: 'Sieger-Prämie',
    eBrMap: 'Map',
    eBrResult: '🏆 Neuro Brawl · KW {week}: {winner} gewinnt',
    eBrTop: 'Top 3',
    eBrNoMan: 'Ein Füllbot hat gewonnen – {manager} rückt auf.',
    brReminder:
      '🥊 Der **Neuro Brawl** beginnt {when}. Dein Team ist dabei mit **{bot}** – bis {lock} kannst du den Bot wechseln oder dich abmelden: {link}',
    eBrField: '🥊 Neuro Brawl · KW {week}: das Feld steht',
    eBrFieldText: '**{size} Bots** · {mode} · Start {when}. Live zuschauen: {link}',
    eBrBots: 'Im Feld',
    brMissed:
      '🥊 **Neuro Brawl**: {n} Teams wollten, {size} Plätze – diesmal warst du nicht dabei. Nächste Woche stehst du weiter vorn. {link}',
    chReminder:
      '⏰ Deine Challenge gegen **{opp}** beginnt {when}. Die Aufstellung wird {lock} festgeschrieben – jetzt prüfen: {link}',
    chExpired:
      '⌛ Deine Challenge an **{to}** ist ohne Antwort abgelaufen. Dein Einsatz ist zurück.',
    chVoid: '🚫 Die Challenge gegen **{opp}** fällt aus ({why}). Die Einsätze sind zurück.',
    chWhy_lineups: 'keine gültige Aufstellung',
    chWhy_late: 'Start nicht mehr möglich',
    chWhy_server: 'kein Server',
    chWhy_aborted: 'abgebrochen',
    chWhy_removed: 'Turnier gelöscht',
    chWhy_season: 'Season zu Ende',
    eChTitle: '⚔️ {a} fordert {b} heraus',
    eChShowTitle: '👹 Monster-Hunt-Showcase: {a} gegen {b}',
    eChShow: 'Beide Teams laufen die Map nacheinander – die schnellere Zeit gewinnt.',
    eChFormat: 'Format',
    eChMap: 'Map',
    eChHard: 'Härtegrad',
    eChRecord: 'Season-Rekord',
    eChNoRecord: 'noch keiner – der erste Lauf setzt ihn',
    eChBonus: 'Wer ihn bricht, bekommt {n}.',
    eChStake: 'Einsatz',
    eChPot: 'Topf {pot} · Sieger {prize}',
    eChStart: 'Start',
    eChBetsOpen: 'Wetten bis zum Start {when}. [Jetzt wetten]({link})',
    eChWon: '⚔️ {w} schlägt {l}',
    eChUpset: '💥 Überraschung! {w} schlägt {l}',
    eChRace: '🏁 {w} gewinnt das Rennen gegen {l}',
    eChForfeit: '⏭️ {w} gewinnt kampflos gegen {l}',
    eChPrize: 'Gewinn',
    eChTimes: 'Zeiten',
    eChRecordTitle: '🏆 Neuer Rekord auf {map}: {time}',
    eChRecordBy: '**{team}** bricht den Season-Rekord ({hard}, vorher {old}) und bekommt {bonus}.',
  },
  en: {
    single: 'single elimination',
    double: 'double elimination',
    fixtures: 'league matchday',
    ffa: 'Neuro Brawl',
    players: 'slots',
    teams: 'teams',
    mode1: '1v1 deathmatch',
    modeTdm: '{k}on{k} team deathmatch',
    modeMh: '{k}on{k} Monster Hunt (time race)',
    announce:
      '📣 **{name}** – registration is open! {mode}, {size}, {format}.{start} Sign up: {link}',
    start: ' Starts {when}.',
    checkIn:
      '🟢 Check-in for **{name}** is open, the server is online. Connect with your personal command from the website: {link} – starts {when} at the latest.',
    forfeit: '{w} wins by forfeit against {l}',
    simulated: '{w} beats {l} (simulated){score}',
    override: '{w} wins against {l} (set by the organizer)',
    played: '{w} beats {l}{score}',
    champion: '🏆 **{w}** wins **{name}**!{places} Bracket: {link}',
    dmCheckIn:
      'The server for **{name}** is online, check-in is open. Type in the UT console:{connect}\n(Personal access, please do not share.) Tournament: {link}',
    dmCheckInNoAddr:
      'Check-in for **{name}** is open. Your connect command is on the website: {link}',
    dmMatch:
      'Your match **{match}** against **{opp}** in **{name}** starts now (map vote).{connect}',
    dmReminder: '⏰ **{name}** starts {when}. You are signed up: {link}',
    dmJoinedTeam: 'You are now in team **{team}** for **{name}**: {link}',
    dmTeamJoin: '**{who}** joined your team **{team}** in **{name}**.',
    dmOut: '**{name}**: {who} is out – place {place}. Thanks for playing!',
    dmOutYou: '**{name}**: you are out – place {place}. Thanks for playing!',
    dmWon: '🏆 Congratulations! {who} won **{name}**.',
    dmWonYou: '🏆 Congratulations! You won **{name}**.',
    eChampion: '🏆 {w} wins {name}!',
    eMode: 'Mode',
    eFormat: 'Format',
    eSize: 'Slots',
    eStart: 'Start',
    eSignUp: 'Registration is open – sign up on the website.',
    eCheckInTitle: '🟢 Check-in: {name}',
    eCheckIn: 'The server is online. Connect with your personal command from the website.',
    eStartLatest: 'Starts at the latest',
    eGame: 'Game {n}',
    eSeries: 'Series',
    eBets: '💰 Bets',
    ePlaces: 'Placements',
    eBracket: 'Open the bracket',
    eBetsOpenTitle: '🎲 Bets open: {a} vs {b}',
    eBetsOpen: 'At least **{sec} s** left, then the countdown starts. [Bet now]({link})',
    eBetsClosedTitle: '🔒 Bets closed: {a} vs {b}',
    ePool: 'Pool',
    eBiggest: 'Biggest bet',
    eOdds: 'odds {odds}',
    eBetsSummary: '📊 Bets',
    eNoGame: 'no game played',
    betsOpen: '🎲 Bets open: **{a}** vs **{b}** – at least {sec} s left: {link}',
    betsClosed: '🔒 Bets closed: **{a}** vs **{b}** – pool {pool} · {sides}{big}',
    betsSide: '{name} {odds} ({n})',
    betsOne: '1 bet',
    betsMany: '{n} bets',
    betsBig: ' · biggest bet: {who} {amount} on {pick}',
    betsPaid: '💰 {upset}{bets} on **{w}**: +{profit}{best}',
    betsUpset: 'Upset! ',
    betsBest: ' – biggest win: {who} +{profit} ({odds})',
    betsNoGame: '↩️ Bets refunded (no game played)',
    betsOneSided: '↩️ Bets refunded (bets on one side only)',
    betsTournament: '📊 Bets: {parts}',
    betsTop: 'biggest winner {who} {net}',
    betsFlop: 'biggest loser {who} {net}',
    betsVersus: 'man vs. machine: players {h} / bots {b}',
    // Challenges (decision 339)
    chFriendly: 'friendly',
    chStake: '{n} per team',
    chDm: '{k}v{k} deathmatch · Bo{n}',
    chMh: 'Monster Hunt 5v5 · {hard}',
    chVote: 'map vote',
    chHard_normal: 'normal',
    chHard_hard: 'hard',
    chHard_nightmare: 'nightmare',
    chOpen: 'everybody',
    chNew:
      '⚔️ **{from}** challenges your team: {format} · {map} · {stake} · {when}. Answer by {until}: {link}',
    chCounter:
      '↩️ **{from}** answers with a counter offer: {format} · {map} · {stake} · {when}. Answer by {until}: {link}',
    chRematch:
      '🔁 **{from}** wants a rematch: {format} · {map} · {stake} · {when}. Answer by {until}: {link}',
    chAccepted: '✅ **{to}** accepts your challenge: {when}.{held} {link}',
    chHeld: ' Both stakes ({stake}) are held.',
    chDeclined: '❌ **{to}** declines your challenge. Your stake is back.',
    cupDrawn:
      '🎟️ You play in **{name}**: {n} teams wanted to, {size} places – your team is in. {link}',
    cupNotDrawn:
      '🎟️ **{name}**: {n} teams wanted to, {size} places – others had their turn this time. In the next cup you stand further ahead.{back} {link}',
    cupBack: ' Your ticket is back.',
    cupUnfit:
      '🎟️ **{name}**: your lineup no longer fits the rules ({why}) – your team is out.{back} Once it fits again, enter it again (with "enter automatically" that happens by itself). {link}',
    cupUnfitBots: '{n} of {size} bots may play',
    cupUnfitSkill: 'skill up to {n}',
    cupUnfitRating: 'rating up to {n}',
    cupUnfitStars: 'at most {n} bots of skill 6-7',
    cupUnfitValue: 'team value up to {n}',
    eBrPlanned: '🥊 Neuro Brawl · week {week}',
    eBrPlannedText:
      'This week: **{mode}** with **{size} bots**, all against all. Every team is in automatically - pick the bot or leave until {lock}.',
    eBrStart: 'Start',
    eBrPrize: 'Winner prize',
    eBrMap: 'Map',
    eBrResult: '🏆 Neuro Brawl · week {week}: {winner} wins',
    eBrTop: 'Top 3',
    eBrNoMan: 'A filler bot won - {manager} moves up.',
    brReminder:
      '🥊 The **Neuro Brawl** starts {when}. Your team is in with **{bot}** - until {lock} you can change the bot or leave: {link}',
    eBrField: '🥊 Neuro Brawl · week {week}: the field is set',
    eBrFieldText: '**{size} bots** · {mode} · start {when}. Watch it live: {link}',
    eBrBots: 'In the field',
    brMissed:
      '🥊 **Neuro Brawl**: {n} teams wanted to, {size} places - you were not drawn this time. Next week you stand further ahead. {link}',
    chReminder:
      '⏰ Your challenge against **{opp}** starts {when}. The lineup locks {lock} – check it now: {link}',
    chExpired: '⌛ Your challenge to **{to}** expired without an answer. Your stake is back.',
    chVoid: '🚫 The challenge against **{opp}** is called off ({why}). The stakes are back.',
    chWhy_lineups: 'no valid lineup',
    chWhy_late: 'too late to start',
    chWhy_server: 'no server',
    chWhy_aborted: 'aborted',
    chWhy_removed: 'tournament removed',
    chWhy_season: 'the season is over',
    eChTitle: '⚔️ {a} challenges {b}',
    eChShowTitle: '👹 Monster Hunt showcase: {a} vs {b}',
    eChShow: 'Both teams run the map one after the other – the faster time wins.',
    eChFormat: 'Format',
    eChMap: 'Map',
    eChHard: 'Difficulty',
    eChRecord: 'Season record',
    eChNoRecord: 'none yet – the first run sets it',
    eChBonus: 'Whoever breaks it gets {n}.',
    eChStake: 'Stake',
    eChPot: 'pot {pot} · winner {prize}',
    eChStart: 'Start',
    eChBetsOpen: 'Bets until the start {when}. [Bet now]({link})',
    eChWon: '⚔️ {w} beats {l}',
    eChUpset: '💥 Upset! {w} beats {l}',
    eChRace: '🏁 {w} wins the race against {l}',
    eChForfeit: '⏭️ {w} wins by forfeit against {l}',
    eChPrize: 'Prize',
    eChTimes: 'Times',
    eChRecordTitle: '🏆 New record on {map}: {time}',
    eChRecordBy: '**{team}** breaks the season record ({hard}, before {old}) and gets {bonus}.',
  },
} as const;

type Key = keyof (typeof T)['de'];

function fill(lang: Lang, key: Key, vars: Record<string, string | number> = {}): string {
  return T[lang][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

/** Escapes Discord markdown in names. */
export const md = (s: string) => s.replace(/([\\*_~`|>])/g, '\\$1');

/** Discord renders this in every reader's own time zone. */
export const when = (iso: string, style: 'F' | 'R' | 't' = 'F') =>
  `<t:${Math.floor(Date.parse(iso) / 1000)}:${style}>`;

export function modeText(lang: Lang, s: Pick<TournamentSettings, 'teamSize' | 'game'>): string {
  if (s.game.adapter === 'ut99-mh') return fill(lang, 'modeMh', { k: s.teamSize });
  return s.teamSize > 1 ? fill(lang, 'modeTdm', { k: s.teamSize }) : fill(lang, 'mode1');
}

export interface TournamentInfo {
  name: string;
  link: string;
  settings: TournamentSettings;
  scheduledAt?: string | null;
}

export function announce(lang: Lang, t: TournamentInfo): string {
  const size = `${t.settings.size} ${fill(lang, t.settings.teamSize > 1 ? 'teams' : 'players')}`;
  return fill(lang, 'announce', {
    name: md(t.name),
    mode: modeText(lang, t.settings),
    size,
    format: fill(lang, t.settings.format),
    start: t.scheduledAt ? fill(lang, 'start', { when: when(t.scheduledAt) }) : '',
    link: t.link,
  });
}

export function checkInOpened(lang: Lang, t: TournamentInfo, deadlineIso: string): string {
  return fill(lang, 'checkIn', { name: md(t.name), link: t.link, when: when(deadlineIso, 'R') });
}

/** "4:07.3" */
export function raceTime(ms: number): string {
  const tenths = Math.floor(Math.max(0, ms) / 100);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`;
}

/** One line per match result for the channel. */
export function matchResult(lang: Lang, p: TournamentProjection, r: MatchResult): string {
  const name = (id: string) => md(p.entrants[id]?.displayName ?? id);
  const loser = r.entrants.find((e) => e !== r.winnerId) ?? '';
  const w = `**${name(r.winnerId)}**`;
  const l = name(loser);
  const race = p.settings.game.adapter === 'ut99-mh';
  const games = r.games ?? [];
  const pair = (g: { scores: Record<string, number> }, a: string, b: string) =>
    race
      ? `${raceTime(g.scores[a] ?? 0)} / ${raceTime(g.scores[b] ?? 0)}`
      : `${g.scores[a] ?? 0}:${g.scores[b] ?? 0}`;
  let score = '';
  if (games.length === 1) score = ` – ${pair(games[0]!, r.winnerId, loser)}`;
  else if (games.length > 1) {
    const wins = games.filter((g) => g.winnerId === r.winnerId).length;
    const each = games.map((g) => `${g.map ?? '?'} ${pair(g, r.winnerId, loser)}`).join(', ');
    score = ` – ${wins}:${games.length - wins} (${each})`;
  }
  const key = r.outcome === 'played' ? 'played' : r.outcome;
  return `\`${r.matchId}\` ${fill(lang, key, { w, l, score })}`;
}

export function champion(lang: Lang, p: TournamentProjection, link: string): string {
  const name = (id: string) => md(p.entrants[id]?.displayName ?? id);
  const placed = (p.bracket?.standings ?? [])
    .filter((s) => s.placement && s.placement <= 4)
    .sort((a, b) => (a.placement ?? 0) - (b.placement ?? 0))
    .map((s) => `${s.placement}. ${name(s.entrantId)}`);
  return fill(lang, 'champion', {
    w: name(p.championId ?? ''),
    name: md(p.name),
    places: placed.length ? `\n${placed.join('\n')}\n` : '',
    link,
  });
}

const connectLine = (address: string | null, token: string) =>
  address ? `\n\`open ${address}?tk=${token}\`` : '';

export function dmCheckIn(lang: Lang, t: TournamentInfo, address: string | null, token: string) {
  if (!address) return fill(lang, 'dmCheckInNoAddr', { name: md(t.name), link: t.link });
  return fill(lang, 'dmCheckIn', {
    name: md(t.name),
    link: t.link,
    connect: connectLine(address, token),
  });
}

export function dmMatchCalled(
  lang: Lang,
  t: TournamentInfo,
  matchId: string,
  opponent: string,
  address: string | null,
  token: string,
) {
  return fill(lang, 'dmMatch', {
    match: matchId,
    opp: md(opponent),
    name: md(t.name),
    connect: connectLine(address, token),
  });
}

export const dmReminder = (lang: Lang, t: TournamentInfo) =>
  fill(lang, 'dmReminder', {
    name: md(t.name),
    when: when(t.scheduledAt ?? '', 'R'),
    link: t.link,
  });

/**
 * Decision 394: after the draw of a cup with more players than places, whether the team is in
 * (`ticket`: a high stakes ticket went back to one left out).
 */
export const dmCupDraw = (
  lang: Lang,
  t: TournamentInfo,
  d: { drawn: boolean; entries: number; places: number; ticket: boolean },
) =>
  fill(lang, d.drawn ? 'cupDrawn' : 'cupNotDrawn', {
    name: md(t.name),
    n: d.entries,
    size: d.places,
    back: d.ticket ? fill(lang, 'cupBack', {}) : '',
    link: t.link,
  });

/** Decision 412: the team left a cup because its lineup no longer fits the cup's rules. */
export function dmCupUnfit(
  lang: Lang,
  t: TournamentInfo,
  d: {
    limits: readonly ('value' | 'stars' | 'skill' | 'rating')[];
    bots: number;
    teamSize: number;
    skillCap: number | null;
    ratingCap: number | null;
    starLimit: number | null;
    valueCap: number | null;
    ticket: boolean;
  },
): string {
  const why = [fill(lang, 'cupUnfitBots', { n: d.bots, size: d.teamSize })];
  for (const l of d.limits) {
    if (l === 'skill' && d.skillCap !== null)
      why.push(fill(lang, 'cupUnfitSkill', { n: d.skillCap }));
    if (l === 'rating' && d.ratingCap !== null)
      why.push(fill(lang, 'cupUnfitRating', { n: d.ratingCap }));
    if (l === 'stars' && d.starLimit !== null)
      why.push(fill(lang, 'cupUnfitStars', { n: d.starLimit }));
    if (l === 'value' && d.valueCap !== null)
      why.push(fill(lang, 'cupUnfitValue', { n: neuro(lang, d.valueCap) }));
  }
  return fill(lang, 'cupUnfit', {
    name: md(t.name),
    why: why.join(', '),
    back: d.ticket ? fill(lang, 'cupBack', {}) : '',
    link: t.link,
  });
}

export const dmJoinedTeam = (lang: Lang, t: TournamentInfo, team: string) =>
  fill(lang, 'dmJoinedTeam', { team: md(team), name: md(t.name), link: t.link });

export const dmTeamJoin = (lang: Lang, t: TournamentInfo, team: string, who: string) =>
  fill(lang, 'dmTeamJoin', { team: md(team), who: md(who), name: md(t.name) });

/** `team`: the team's name in team tournaments, else the player ("You"). */
export function dmPlacement(lang: Lang, t: TournamentInfo, place: number, team?: string): string {
  const name = md(t.name);
  // German and English conjugate differently for "you": own sentences instead of a placeholder.
  if (!team)
    return place === 1 ? fill(lang, 'dmWonYou', { name }) : fill(lang, 'dmOutYou', { name, place });
  const who = `**${md(team)}**`;
  return place === 1
    ? fill(lang, 'dmWon', { who, name })
    : fill(lang, 'dmOut', { who, name, place });
}

// --- Bets with Neuro (N) ----------------------------------------------------------------------

const locale = (lang: Lang) => (lang === 'de' ? 'de-DE' : 'en-US');

/** "1.240 N" (Neuro). */
export const neuro = (lang: Lang, n: number) => `${n.toLocaleString(locale(lang))} N`;

/** "+320 N", "−400 N". */
const signed = (lang: Lang, n: number) =>
  (n > 0 ? '+' : n < 0 ? '−' : '') + neuro(lang, Math.abs(n));

/** "2,1x"; "–" when a side has no bets. */
const oddsText = (lang: Lang, o: number | null) =>
  o === null ? '–' : `${o.toLocaleString(locale(lang), { maximumFractionDigits: 2 })}x`;

const betCount = (lang: Lang, n: number) =>
  n === 1 ? fill(lang, 'betsOne') : fill(lang, 'betsMany', { n });

/** Entrant and bettor names for the bet texts. */
export interface BetNames {
  entrant: (id: string) => string;
  bettor: (key: string) => string;
}

export function betsOpen(lang: Lang, a: string, b: string, sec: number, link: string): string {
  return fill(lang, 'betsOpen', { a: md(a), b: md(b), sec, link });
}

export function betsClosed(lang: Lang, s: MatchBetSummary, n: BetNames): string {
  const [a, b] = s.entrants;
  const sides = s.entrants
    .map((e) =>
      fill(lang, 'betsSide', {
        name: md(n.entrant(e)),
        odds: oddsText(lang, s.sides[e]?.odds ?? null),
        n: betCount(lang, s.sides[e]?.bettors ?? 0),
      }),
    )
    .join(' / ');
  const big = s.biggest
    ? fill(lang, 'betsBig', {
        who: md(n.bettor(s.biggest.userId)),
        amount: neuro(lang, s.biggest.amount),
        pick: md(n.entrant(s.biggest.pick)),
      })
    : '';
  return fill(lang, 'betsClosed', {
    a: md(n.entrant(a)),
    b: md(n.entrant(b)),
    pool: neuro(lang, s.total),
    sides,
    big,
  });
}

/** Payout line under a match result (null: the match is not decided yet). */
export function betsPayout(lang: Lang, s: MatchBetSummary, n: BetNames): string | null {
  const o = s.outcome;
  if (!o) return null;
  if (o.kind === 'refunded')
    return fill(lang, o.reason === 'noGame' ? 'betsNoGame' : 'betsOneSided');
  const best = o.best
    ? fill(lang, 'betsBest', {
        who: md(n.bettor(o.best.userId)),
        profit: neuro(lang, o.best.profit),
        odds: oddsText(lang, o.odds),
      })
    : '';
  return fill(lang, 'betsPaid', {
    upset: o.upset ? fill(lang, 'betsUpset') : '',
    bets: betCount(lang, o.winners),
    w: md(n.entrant(o.winnerId)),
    profit: neuro(lang, o.profit),
    best,
  });
}

/** Summary line under the champion message (null: nothing to say). */
export function betsTournament(lang: Lang, s: TournamentBetSummary, n: BetNames): string | null {
  const parts: string[] = [];
  if (s.top)
    parts.push(
      fill(lang, 'betsTop', { who: md(n.bettor(s.top.userId)), net: signed(lang, s.top.net) }),
    );
  if (s.flop)
    parts.push(
      fill(lang, 'betsFlop', { who: md(n.bettor(s.flop.userId)), net: signed(lang, s.flop.net) }),
    );
  if (s.versus)
    parts.push(
      fill(lang, 'betsVersus', {
        h: signed(lang, s.versus.humans),
        b: signed(lang, s.versus.bots),
      }),
    );
  return parts.length ? fill(lang, 'betsTournament', { parts: parts.join(' · ') }) : null;
}

// --- Channel posts as embeds ------------------------------------------------------------------

/** Embed colours: cyan (actions), green (live, wins), gold (Neuro, champion), magenta, grey. */
export const COLOR = {
  cyan: 0x22d3ee,
  green: 0x4ade80,
  gold: 0xf5b83d,
  magenta: 0xf0468c,
  grey: 0x5d6679,
  /** Challenges (decision 339): the area's orange. */
  chall: 0xff8a3d,
  /** Neuro Brawl (decision 400): its volt. */
  brawl: 0xd4ff3a,
} as const;

const post = (...embeds: Embed[]): DiscordPost => ({ embeds });
const plain = (s: string) => s.replace(/\*\*/g, '');

export function announceEmbed(lang: Lang, t: TournamentInfo): DiscordPost {
  const fields = [
    { name: fill(lang, 'eMode'), value: modeText(lang, t.settings), inline: true },
    { name: fill(lang, 'eFormat'), value: fill(lang, t.settings.format), inline: true },
    {
      name: fill(lang, t.settings.teamSize > 1 ? 'teams' : 'eSize'),
      value: String(t.settings.size),
      inline: true,
    },
  ];
  if (t.scheduledAt)
    fields.push({
      name: fill(lang, 'eStart'),
      value: `${when(t.scheduledAt)} (${when(t.scheduledAt, 'R')})`,
      inline: false,
    });
  return post({
    title: `📣 ${t.name}`,
    url: t.link,
    description: `${fill(lang, 'eSignUp')}\n${t.link}`,
    color: COLOR.cyan,
    fields,
  });
}

export function checkInEmbed(lang: Lang, t: TournamentInfo, deadlineIso: string): DiscordPost {
  return post({
    title: fill(lang, 'eCheckInTitle', { name: t.name }),
    url: t.link,
    description: fill(lang, 'eCheckIn'),
    color: COLOR.green,
    fields: [{ name: fill(lang, 'eStartLatest'), value: when(deadlineIso, 'R') }],
  });
}

/** A match result; `payout`: the bets line, if any. */
export function resultEmbed(
  lang: Lang,
  p: TournamentProjection,
  r: MatchResult,
  link: string,
  payout?: string | null,
): DiscordPost {
  const nm = (id: string) => p.entrants[id]?.displayName ?? id;
  const loser = r.entrants.find((e) => e !== r.winnerId) ?? '';
  const race = p.settings.game.adapter === 'ut99-mh';
  const games = r.games ?? [];
  const pair = (g: { scores: Record<string, number> }) =>
    race
      ? `${raceTime(g.scores[r.winnerId] ?? 0)} / ${raceTime(g.scores[loser] ?? 0)}`
      : `${g.scores[r.winnerId] ?? 0} : ${g.scores[loser] ?? 0}`;
  const key = r.outcome === 'played' ? 'played' : r.outcome;
  const title = plain(fill(lang, key, { w: nm(r.winnerId), l: nm(loser), score: '' }));
  const fields: { name: string; value: string; inline?: boolean }[] = [];
  if (games.length > 1) {
    const wins = games.filter((g) => g.winnerId === r.winnerId).length;
    fields.push({ name: fill(lang, 'eSeries'), value: `**${wins} : ${games.length - wins}**` });
    games.forEach((g, i) =>
      fields.push({
        name: `${fill(lang, 'eGame', { n: i + 1 })} · ${g.map ?? '?'}`,
        value: pair(g),
        inline: true,
      }),
    );
  }
  if (payout) fields.push({ name: fill(lang, 'eBets'), value: payout.replace(/^💰 /, '') });
  return post({
    author: { name: `${p.name} · ${r.matchId}`, url: link },
    title: `${r.outcome === 'played' ? '⚔️' : '⏭️'} ${title}`,
    url: link,
    ...(games.length === 1
      ? { description: `**${pair(games[0]!)}** · ${games[0]!.map ?? ''}` }
      : {}),
    color: r.outcome === 'played' ? COLOR.green : COLOR.grey,
    ...(fields.length ? { fields } : {}),
  });
}

export function championEmbed(
  lang: Lang,
  p: TournamentProjection,
  link: string,
  bets?: string | null,
  fanfare?: { title?: string; color?: string } | null,
): DiscordPost {
  const name = (id: string) => md(p.entrants[id]?.displayName ?? id);
  const medal = ['🥇', '🥈', '🥉', '4.'];
  const placed = (p.bracket?.standings ?? [])
    .filter((s) => s.placement && s.placement <= 4)
    .sort((a, b) => (a.placement ?? 0) - (b.placement ?? 0))
    .map((s) => `${medal[(s.placement ?? 4) - 1] ?? `${s.placement}.`} ${name(s.entrantId)}`);
  const fields = placed.length ? [{ name: fill(lang, 'ePlaces'), value: placed.join('\n') }] : [];
  if (bets)
    fields.push({ name: fill(lang, 'eBetsSummary'), value: bets.replace(/^📊 [^:]+: /, '') });
  return post({
    title: fill(lang, 'eChampion', {
      w: p.entrants[p.championId ?? '']?.displayName ?? '',
      name: p.name,
    }),
    url: link,
    description:
      (fanfare ? `🎉🎊 ${fanfare.title ? `*${md(fanfare.title)}* ` : ''}🎊🎉\n` : '') +
      `[${fill(lang, 'eBracket')}](${link})`,
    color: fanfare ? fanfareColor(fanfare.color) : COLOR.gold,
    fields,
  });
}

/** Embed colour of a victory fanfare: the winner's name colour (first colour of a gradient). */
export function fanfareColor(color?: string): number {
  if (color === 'aurora') return COLOR.magenta;
  const hex = /#([0-9a-f]{6})/i.exec(color ?? '');
  return hex ? parseInt(hex[1]!, 16) : COLOR.gold;
}

export function betsOpenEmbed(
  lang: Lang,
  a: string,
  b: string,
  sec: number,
  link: string,
): DiscordPost {
  return post({
    title: fill(lang, 'eBetsOpenTitle', { a, b }),
    url: link,
    description: fill(lang, 'eBetsOpen', { sec, link }),
    color: COLOR.gold,
  });
}

export function betsClosedEmbed(
  lang: Lang,
  s: MatchBetSummary,
  n: BetNames,
  link: string,
): DiscordPost {
  const [a, b] = s.entrants;
  const side = (e: string) => {
    const x = s.sides[e];
    return `**${oddsText(lang, x?.odds ?? null)}**\n${neuro(lang, x?.amount ?? 0)} · ${betCount(lang, x?.bettors ?? 0)}`;
  };
  const fields = [
    { name: n.entrant(a), value: side(a), inline: true },
    { name: n.entrant(b), value: side(b), inline: true },
    { name: fill(lang, 'ePool'), value: `**${neuro(lang, s.total)}**`, inline: true },
  ];
  if (s.biggest)
    fields.push({
      name: fill(lang, 'eBiggest'),
      value: `${md(n.bettor(s.biggest.userId))}: ${neuro(lang, s.biggest.amount)} → ${md(n.entrant(s.biggest.pick))}`,
      inline: false,
    });
  return post({
    title: fill(lang, 'eBetsClosedTitle', { a: n.entrant(a), b: n.entrant(b) }),
    url: link,
    color: COLOR.magenta,
    fields,
  });
}

// --- Challenges (decision 339) ----------------------------------------------------------------

/** A challenge as the texts need it (team names, the format, the stake, the start). */
export interface ChallengeInfo {
  from: string;
  /** null: an open challenge. */
  to: string | null;
  mode: 'dm' | 'mh';
  teamSize: number;
  bestOf: number;
  /** null: map vote. */
  map: string | null;
  hardness: 'normal' | 'hard' | 'nightmare';
  stake: number;
  pot: number;
  prize: number;
  /** The start (ISO). */
  at: string;
  /** Answers until (ISO). */
  expiresAt: string;
  link: string;
}

const hardText = (lang: Lang, h: ChallengeInfo['hardness']) => fill(lang, `chHard_${h}` as Key);

export function challengeFormat(lang: Lang, c: ChallengeInfo): string {
  return c.mode === 'mh'
    ? fill(lang, 'chMh', { hard: hardText(lang, c.hardness) })
    : fill(lang, 'chDm', { k: c.teamSize, n: c.bestOf });
}

const stakeText = (lang: Lang, stake: number) =>
  stake > 0 ? fill(lang, 'chStake', { n: neuro(lang, stake) }) : fill(lang, 'chFriendly');

/** A new challenge, a counter offer or a rematch for the challenged manager. */
export function dmChallenge(
  lang: Lang,
  c: ChallengeInfo,
  kind: 'new' | 'counter' | 'rematch',
): string {
  return fill(lang, kind === 'counter' ? 'chCounter' : kind === 'rematch' ? 'chRematch' : 'chNew', {
    from: md(c.from),
    format: challengeFormat(lang, c),
    map: c.map ? md(c.map) : fill(lang, 'chVote'),
    stake: stakeText(lang, c.stake),
    when: when(c.at),
    until: when(c.expiresAt, 'R'),
    link: c.link,
  });
}

/** The challenger hears the answer: accepted (the start) or declined. */
export function dmChallengeAnswer(lang: Lang, c: ChallengeInfo, accepted: boolean): string {
  const to = md(c.to ?? '');
  if (!accepted) return fill(lang, 'chDeclined', { to });
  return fill(lang, 'chAccepted', {
    to,
    when: when(c.at),
    held: c.stake > 0 ? fill(lang, 'chHeld', { stake: neuro(lang, c.stake) }) : '',
    link: c.link,
  });
}

/** Both managers before the lock: the lineup is fixed then. */
export function dmChallengeReminder(lang: Lang, c: ChallengeInfo, opp: string, lockIso: string) {
  return fill(lang, 'chReminder', {
    opp: md(opp),
    when: when(c.at, 'R'),
    lock: when(lockIso, 'R'),
    link: c.link,
  });
}

export function dmChallengeExpired(lang: Lang, c: ChallengeInfo): string {
  return fill(lang, 'chExpired', { to: md(c.to ?? fill(lang, 'chOpen')) });
}

/** A booked challenge that will not be played (`why`: the reason of the row). */
export function dmChallengeVoid(lang: Lang, opp: string, why: string | null): string {
  const key = `chWhy_${why ?? 'aborted'}`;
  const text = key in T[lang] ? fill(lang, key as Key) : fill(lang, 'chWhy_aborted');
  return fill(lang, 'chVoid', { opp: md(opp), why: text });
}

/** The season record of a Monster Hunt map and difficulty (null: none yet). */
export interface ChallengeRecordInfo {
  finalMs: number;
  team: string | null;
}

/**
 * The channel post of an accepted challenge; Monster Hunt gets the showcase embed with the map,
 * the difficulty, the season record and the record bonus.
 */
export function challengeEmbed(
  lang: Lang,
  c: ChallengeInfo,
  show?: { record: ChallengeRecordInfo | null; bonus: number },
): DiscordPost {
  const fields: { name: string; value: string; inline?: boolean }[] = [
    { name: fill(lang, 'eChFormat'), value: challengeFormat(lang, c), inline: true },
    { name: fill(lang, 'eChMap'), value: c.map ?? fill(lang, 'chVote'), inline: true },
    {
      name: fill(lang, 'eChStake'),
      value:
        c.stake > 0
          ? `**${neuro(lang, c.stake)}** · ${fill(lang, 'eChPot', { pot: neuro(lang, c.pot), prize: neuro(lang, c.prize) })}`
          : fill(lang, 'chFriendly'),
      inline: false,
    },
    { name: fill(lang, 'eChStart'), value: `${when(c.at)} (${when(c.at, 'R')})`, inline: false },
  ];
  if (show) {
    const rec = show.record;
    fields.splice(2, 0, {
      name: fill(lang, 'eChRecord'),
      value:
        (rec
          ? `**${raceTime(rec.finalMs)}**${rec.team ? ` · ${md(rec.team)}` : ''}`
          : fill(lang, 'eChNoRecord')) +
        (show.bonus > 0 ? `\n${fill(lang, 'eChBonus', { n: neuro(lang, show.bonus) })}` : ''),
      inline: false,
    });
  }
  return post({
    title: fill(lang, show ? 'eChShowTitle' : 'eChTitle', { a: c.from, b: c.to ?? '' }),
    url: c.link,
    ...(show ? { description: fill(lang, 'eChShow') } : {}),
    color: show ? COLOR.gold : COLOR.chall,
    fields,
  });
}

/** Neuro Brawl (decision 400): what a planned brawl and a result post say. */
export interface BrawlInfo {
  week: number;
  mode: string;
  size: number;
  at: string;
  lock: string;
  map: string | null;
  prize: number;
  link: string;
}

export function brawlPlannedEmbed(lang: Lang, b: BrawlInfo): DiscordPost {
  return post({
    title: fill(lang, 'eBrPlanned', { week: b.week }),
    url: b.link,
    description: fill(lang, 'eBrPlannedText', {
      mode: b.mode,
      size: b.size,
      lock: when(b.lock, 'R'),
    }),
    color: COLOR.brawl,
    fields: [
      { name: fill(lang, 'eBrStart'), value: `${when(b.at)} (${when(b.at, 'R')})`, inline: true },
      { name: fill(lang, 'eBrPrize'), value: neuro(lang, b.prize), inline: true },
      ...(b.map ? [{ name: fill(lang, 'eBrMap'), value: md(b.map), inline: true }] : []),
    ],
  });
}

export function brawlResultEmbed(
  lang: Lang,
  b: Pick<BrawlInfo, 'week' | 'link'>,
  places: { place: number; name: string; team: string | null; prize: number }[],
): DiscordPost {
  const top = places.slice(0, 3);
  const best = places.find((p) => p.team);
  const lines = top.map(
    (p) =>
      `**${p.place}.** ${md(p.name)}${p.team ? ` · ${md(p.team)}` : ''}${p.prize ? ` · ${neuro(lang, p.prize)}` : ''}`,
  );
  return post({
    title: fill(lang, 'eBrResult', { week: b.week, winner: places[0]?.name ?? '?' }),
    url: b.link,
    ...(places[0] && !places[0].team && best
      ? { description: fill(lang, 'eBrNoMan', { manager: best.team ?? best.name }) }
      : {}),
    color: COLOR.brawl,
    fields: [{ name: fill(lang, 'eBrTop'), value: lines.join('\n') || '–', inline: false }],
  });
}

/** Decision 401: before the lock, to a manager who is in. */
export const dmBrawlReminder = (
  lang: Lang,
  b: { at: string; lock: string; bot: string; link: string },
) =>
  fill(lang, 'brReminder', {
    when: when(b.at, 'R'),
    lock: when(b.lock, 't'),
    bot: md(b.bot),
    link: b.link,
  });

/** Decision 401: a player left out at the lock. */
export const dmBrawlMissed = (lang: Lang, b: { n: number; size: number; link: string }) =>
  fill(lang, 'brMissed', { n: b.n, size: b.size, link: b.link });

/** Decision 401: the field is set (the lock): who fights, the start. */
export function brawlFieldEmbed(
  lang: Lang,
  b: { week: number; mode: string; size: number; at: string; link: string },
  field: readonly { name: string; team: string | null }[],
): DiscordPost {
  const list = field
    .map((f) => (f.team ? `${md(f.name)} · ${md(f.team)}` : md(f.name)))
    .join('\n')
    .slice(0, 1000);
  return post({
    title: fill(lang, 'eBrField', { week: b.week }),
    url: b.link,
    description: fill(lang, 'eBrFieldText', {
      size: b.size,
      mode: b.mode,
      when: when(b.at, 'R'),
      link: b.link,
    }),
    color: COLOR.brawl,
    fields: [{ name: fill(lang, 'eBrBots'), value: list || '–', inline: false }],
  });
}

/** Bets open at the lock: until the start. */
export function challengeBetsEmbed(lang: Lang, c: ChallengeInfo, link: string): DiscordPost {
  return post({
    title: fill(lang, 'eBetsOpenTitle', { a: c.from, b: c.to ?? '' }),
    url: link,
    description: fill(lang, 'eChBetsOpen', { when: when(c.at, 'R'), link }),
    color: COLOR.gold,
  });
}

/** How a challenge ended for the channel. */
export interface ChallengeOutcome {
  winner: string;
  loser: string;
  forfeit: boolean;
  upset: boolean;
  /** Games: the winner's and the loser's score (race: final times in ms) and the map. */
  games: { w: number; l: number; map: string | null }[];
  /** The bets line, if any. */
  bets?: string | null;
}

export function challengeResultEmbed(
  lang: Lang,
  c: ChallengeInfo,
  o: ChallengeOutcome,
  link: string,
): DiscordPost {
  const race = c.mode === 'mh';
  const names = { w: o.winner, l: o.loser };
  const title = o.forfeit
    ? fill(lang, 'eChForfeit', names)
    : o.upset
      ? fill(lang, 'eChUpset', names)
      : race
        ? fill(lang, 'eChRace', names)
        : fill(lang, 'eChWon', names);
  const fields: { name: string; value: string; inline?: boolean }[] = [];
  const pair = (g: ChallengeOutcome['games'][number]) =>
    race ? `${raceTime(g.w)} / ${raceTime(g.l)}` : `${g.w} : ${g.l}`;
  if (o.games.length > 1) {
    const wins = o.games.filter((g) => (race ? g.w < g.l : g.w > g.l)).length;
    fields.push({ name: fill(lang, 'eSeries'), value: `**${wins} : ${o.games.length - wins}**` });
    o.games.forEach((g, i) =>
      fields.push({
        name: `${fill(lang, 'eGame', { n: i + 1 })} · ${g.map ?? '?'}`,
        value: pair(g),
        inline: true,
      }),
    );
  }
  if (c.stake > 0)
    fields.push({
      name: fill(lang, 'eChPrize'),
      value: `**${neuro(lang, c.prize)}** → ${md(o.winner)}`,
    });
  if (o.bets) fields.push({ name: fill(lang, 'eBets'), value: o.bets.replace(/^💰 /, '') });
  const one = o.games.length === 1 ? o.games[0]! : null;
  return post({
    author: { name: `Challenge · ${challengeFormat(lang, c)}`, url: link },
    title,
    url: link,
    ...(one ? { description: `**${pair(one)}** · ${one.map ?? ''}` } : {}),
    color: o.forfeit ? COLOR.grey : o.upset ? COLOR.magenta : COLOR.chall,
    ...(fields.length ? { fields } : {}),
  });
}

/** A Monster Hunt run that broke the season record of its map (the record bonus). */
export function challengeRecordEmbed(
  lang: Lang,
  r: {
    team: string;
    map: string;
    hardness: ChallengeInfo['hardness'];
    finalMs: number;
    oldMs: number;
    bonus: number;
  },
  link: string,
): DiscordPost {
  return post({
    title: fill(lang, 'eChRecordTitle', { map: r.map, time: raceTime(r.finalMs) }),
    url: link,
    description: fill(lang, 'eChRecordBy', {
      team: md(r.team),
      hard: hardText(lang, r.hardness),
      old: raceTime(r.oldMs),
      bonus: neuro(lang, r.bonus),
    }),
    color: COLOR.gold,
  });
}
