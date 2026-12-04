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
      '🟢 **{name}**\nDer Check-in läuft, der Server ist online.\n\nIn der UT-Konsole eingeben:{connect}\n-# Persönlicher Zugang, bitte nicht weitergeben.\n\n{link}',
    dmCheckInNoAddr: '🟢 **{name}**\nDer Check-in läuft.\n\nDein Verbindungsbefehl: {link}',
    dmMatch: '⚔️ **Dein Match beginnt jetzt**\n> {match}\n> gegen **{opp}**\n-# {name}{connect}',
    dmReminder: '⏰ **{name}**\nStart {when}\n-# Du bist angemeldet.\n\n{link}',
    dmJoinedTeam: '👥 **{name}**\nDu bist jetzt im Team **{team}**.\n\n{link}',
    dmTeamJoin: '👥 **{name}**\n**{who}** ist deinem Team **{team}** beigetreten.',
    dmOut: '🏁 **{name}**\n{who} ist ausgeschieden.\n> Platz {place}\n-# Danke fürs Mitspielen!',
    dmOutYou: '🏁 **{name}**\nDu bist ausgeschieden.\n> Platz {place}\n-# Danke fürs Mitspielen!',
    dmWon: '🏆 **{name}**\nGlückwunsch! {who} hat gewonnen.',
    dmWonYou: '🏆 **{name}**\nGlückwunsch! Du hast gewonnen.',
    eChampion: '🏆 {w} gewinnt {name}!',
    eStart: 'Start',
    eCheckInTitle: '🟢 Check-in läuft',
    eCheckIn: 'Der Server ist online.\nVerbinde dich mit deinem persönlichen Befehl.',
    eStartLatest: 'Start spätestens',
    eBets: '💰 Wetten',
    eBracket: 'Zum Turnierbaum',
    eBetsOpenTitle: '🎲 Wetten offen: {a} vs {b}',
    eBetsOpen: 'Noch mindestens **{sec} s**\n\n{go}',
    eBetsClosedTitle: '🔒 Wetten geschlossen: {a} vs {b}',
    ePool: 'Pool',
    eBiggest: 'Größte Wette',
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
    chDm: '{k}v{k} Deathmatch · Bo{n}',
    chMh: 'Monster Hunt 5v5 · {hard}',
    chVote: 'Map-Abstimmung',
    chHard_normal: 'Normal',
    chHard_hard: 'Hart',
    chHard_nightmare: 'Albtraum',
    chOpen: 'alle',
    chNew: '⚔️ **{from}** fordert dein Team heraus\n{facts}\n\nAntworten bis {until}\n{link}',
    chCounter: '↩️ **{from}** macht einen Gegenvorschlag\n{facts}\n\nAntworten bis {until}\n{link}',
    chRematch: '🔁 **{from}** will eine Revanche\n{facts}\n\nAntworten bis {until}\n{link}',
    chAccepted: '✅ **{to}** nimmt deine Challenge an\n> Start {when}{held}\n\n{link}',
    chHeld: '\n> Beide Einsätze ({stake}) liegen in Treuhand.',
    chDeclined: '❌ **{to}** lehnt deine Challenge ab\n-# Dein Einsatz ist zurück.',
    cupDrawn: '🎟️ **{name}**\nDein Team ist dabei.\n> {n} Teams wollten\n> {size} Plätze\n\n{link}',
    cupNotDrawn:
      '🎟️ **{name}**\nDiesmal waren andere an der Reihe.\n> {n} Teams wollten\n> {size} Plätze\nBeim nächsten Cup stehst du weiter vorn.{back}\n\n{link}',
    cupBack: '\nDein Ticket ist zurück.',
    cupUnfit:
      '🎟️ **{name}**\nDein Team ist abgemeldet.\nDie Aufstellung passt nicht mehr zu den Regeln:\n{why}{back}\n\nPasst sie wieder, melde es neu an.\n-# Mit „Automatisch anmelden“ geschieht das von selbst.\n\n{link}',
    cupUnfitBots: '{n} von {size} Bots dürfen spielen',
    cupUnfitSkill: 'Skill bis {n}',
    cupUnfitRating: 'Wertung bis {n}',
    cupUnfitStars: 'höchstens {n} Bots mit Skill 6–7',
    cupUnfitValue: 'Teamwert bis {n}',
    eBrPlanned: '🥊 Neuro Brawl in KW {week}',
    eBrPlannedText: 'Alle gegen alle.\nJedes Team ist automatisch dabei.',
    eBrStart: 'Start',
    eBrPrize: 'Sieger-Prämie',
    eBrMap: 'Map',
    eBrResult: '🏆 {winner} gewinnt den Neuro Brawl',
    eBrNoMan: 'Ein Füllbot hat gewonnen.\n**{manager}** rückt auf.',
    brReminder:
      '🥊 **Neuro Brawl** beginnt {when}\n> Dein Bot: **{bot}**\n> Bot wechseln oder abmelden bis {lock}\n\n{link}',
    eBrField: '🥊 Neuro Brawl: das Feld steht',
    eBrBots: 'Im Feld',
    brMissed:
      '🥊 **Neuro Brawl**\nDiesmal warst du nicht dabei.\n> {n} Teams wollten\n> {size} Plätze\nNächste Woche stehst du weiter vorn.\n\n{link}',
    chReminder:
      '⏰ Deine Challenge gegen **{opp}**\n> Start {when}\n> Aufstellung fest {lock}\n\n{link}',
    chExpired:
      '⌛ Deine Challenge an **{to}** ist abgelaufen\n-# Keine Antwort. Dein Einsatz ist zurück.',
    chVoid:
      '🚫 Die Challenge gegen **{opp}** fällt aus\n> Grund: {why}\n-# Die Einsätze sind zurück.',
    chWhy_lineups: 'keine gültige Aufstellung',
    chWhy_late: 'Start nicht mehr möglich',
    chWhy_server: 'kein Server',
    chWhy_aborted: 'abgebrochen',
    chWhy_removed: 'Turnier gelöscht',
    chWhy_season: 'Season zu Ende',
    eChTitle: '⚔️ {a} fordert {b} heraus',
    eChShowTitle: '👹 Monster-Hunt-Showcase: {a} gegen {b}',
    eChMap: 'Map',
    eChHard: 'Härtegrad',
    eChRecord: 'Season-Rekord',
    eChNoRecord: 'noch keiner\n-# der erste Lauf setzt ihn',
    eChStake: 'Einsatz',
    eChStart: 'Start',
    eChBetsOpen: 'Wetten bis zum Start\n{when}\n\n{go}',
    eChWon: '⚔️ {w} schlägt {l}',
    eChUpset: '💥 Überraschung! {w} schlägt {l}',
    eChRace: '🏁 {w} gewinnt das Rennen gegen {l}',
    eChForfeit: '⏭️ {w} gewinnt kampflos gegen {l}',
    eChPrize: 'Gewinn',
    eChRecordTitle: '🏆 Neuer Rekord auf {map}: {time}',
    eChRecordBy: '**{team}**\n-# vorher {old}',
    // The cards of decision 445: context lines, link texts, round names, bets as lines
    eKickNew: 'Anmeldung offen',
    eSignUpGo: 'Jetzt anmelden',
    eConnectGo: 'Befehl holen',
    eBetNow: 'Jetzt wetten',
    eChKick: 'Dream Team › Challenge',
    eChStakeV: '**{n}**\n-# je Team',
    eBrKick: 'Dream Team › Neuro Brawl › KW {week}',
    lTournament: 'Zum Turnier',
    lChallenge: 'Zur Challenge',
    lCup: 'Zum Cup',
    lBrawl: 'Zum Brawl',
    lLineup: 'Aufstellung prüfen',
    rFinal: 'Finale',
    rWbFinal: 'Winners-Finale',
    rSemi: 'Halbfinale',
    rQuarter: 'Viertelfinale',
    r16: 'Achtelfinale',
    rRound: 'Runde {n}',
    rLbRound: 'Losers-Runde {n}',
    rLbFinal: 'Losers-Finale',
    rGrand: 'Grand Final',
    rGrandReset: 'Grand Final, Entscheidung',
    rNth: '{round} {n}',
    rNthMatch: '{round}, Match {n}',
    betsPaidL: '{upset}**+{profit}**\n{bets} auf {w}{best}',
    betsUpsetL: '**Überraschung!**\n',
    betsBestL: '-# Größter Gewinn: {who} +{profit} ({odds})',
    eBrLock: 'Bot wählen bis',
    eBrBotsN: 'Bots',
    eMode: 'Modus',
    eFormat: 'Format',
    eSize: 'Plätze',
    eTeams: 'Teams',
    eBiggestV: '**{amount}** auf {pick}\n-# {who}',
    eNextV: 'weiter\n**{round}**',
    eOutV: 'ausgeschieden\n**Platz {n}**',
    eTop: 'Größter Gewinner',
    eFlop: 'Größter Verlierer',
    eVersus: 'Mensch vs. Maschine',
    eVersusV: 'Menschen **{h}**\nBots **{b}**',
    eChSeries: 'Serie',
    chModeDm: '{k}v{k} Deathmatch',
    chModeMh: 'Monster Hunt 5v5',
    chBo: 'Best of {n}',
    eChPrizeName: 'Sieger bekommt',
    eChPrizeV: '**{prize}**\n-# Topf {pot}',
    eChBonusName: 'Rekordprämie',
    chStakeL: 'Einsatz **{n}** je Team',
    chStartL: 'Start {when}',
    chHardL: 'Härtegrad {hard}',
    eSignUpName: 'Anmeldung',
    eConnect: 'Verbinden',
    eWatch: 'Live zuschauen',
    eChShow: 'Zwei Läufe nacheinander.\nDie schnellere Zeit gewinnt.',
    eVs: 'gegen {l}',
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
      '🟢 **{name}**\nCheck-in is open, the server is online.\n\nType in the UT console:{connect}\n-# Personal access, please do not share.\n\n{link}',
    dmCheckInNoAddr: '🟢 **{name}**\nCheck-in is open.\n\nYour connect command: {link}',
    dmMatch: '⚔️ **Your match starts now**\n> {match}\n> against **{opp}**\n-# {name}{connect}',
    dmReminder: '⏰ **{name}**\nStarts {when}\n-# You are signed up.\n\n{link}',
    dmJoinedTeam: '👥 **{name}**\nYou are now in team **{team}**.\n\n{link}',
    dmTeamJoin: '👥 **{name}**\n**{who}** joined your team **{team}**.',
    dmOut: '🏁 **{name}**\n{who} is out.\n> Place {place}\n-# Thanks for playing!',
    dmOutYou: '🏁 **{name}**\nYou are out.\n> Place {place}\n-# Thanks for playing!',
    dmWon: '🏆 **{name}**\nCongratulations! {who} won.',
    dmWonYou: '🏆 **{name}**\nCongratulations! You won.',
    eChampion: '🏆 {w} wins {name}!',
    eStart: 'Start',
    eCheckInTitle: '🟢 Check-in is open',
    eCheckIn: 'The server is online.\nConnect with your personal command.',
    eStartLatest: 'Starts at the latest',
    eBets: '💰 Bets',
    eBracket: 'Open the bracket',
    eBetsOpenTitle: '🎲 Bets open: {a} vs {b}',
    eBetsOpen: 'At least **{sec} s** left\n\n{go}',
    eBetsClosedTitle: '🔒 Bets closed: {a} vs {b}',
    ePool: 'Pool',
    eBiggest: 'Biggest bet',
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
    chDm: '{k}v{k} deathmatch · Bo{n}',
    chMh: 'Monster Hunt 5v5 · {hard}',
    chVote: 'map vote',
    chHard_normal: 'normal',
    chHard_hard: 'hard',
    chHard_nightmare: 'nightmare',
    chOpen: 'everybody',
    chNew: '⚔️ **{from}** challenges your team\n{facts}\n\nAnswer by {until}\n{link}',
    chCounter: '↩️ **{from}** makes a counter offer\n{facts}\n\nAnswer by {until}\n{link}',
    chRematch: '🔁 **{from}** wants a rematch\n{facts}\n\nAnswer by {until}\n{link}',
    chAccepted: '✅ **{to}** accepts your challenge\n> Start {when}{held}\n\n{link}',
    chHeld: '\n> Both stakes ({stake}) are held.',
    chDeclined: '❌ **{to}** declines your challenge\n-# Your stake is back.',
    cupDrawn: '🎟️ **{name}**\nYour team is in.\n> {n} teams wanted to\n> {size} places\n\n{link}',
    cupNotDrawn:
      '🎟️ **{name}**\nOthers had their turn this time.\n> {n} teams wanted to\n> {size} places\nIn the next cup you stand further ahead.{back}\n\n{link}',
    cupBack: '\nYour ticket is back.',
    cupUnfit:
      '🎟️ **{name}**\nYour team is out.\nThe lineup no longer fits the rules:\n{why}{back}\n\nOnce it fits again, enter it again.\n-# With "enter automatically" that happens by itself.\n\n{link}',
    cupUnfitBots: '{n} of {size} bots may play',
    cupUnfitSkill: 'skill up to {n}',
    cupUnfitRating: 'rating up to {n}',
    cupUnfitStars: 'at most {n} bots of skill 6-7',
    cupUnfitValue: 'team value up to {n}',
    eBrPlanned: '🥊 Neuro Brawl in week {week}',
    eBrPlannedText: 'All against all.\nEvery team is in automatically.',
    eBrStart: 'Start',
    eBrPrize: 'Winner prize',
    eBrMap: 'Map',
    eBrResult: '🏆 {winner} wins the Neuro Brawl',
    eBrNoMan: 'A filler bot won.\n**{manager}** moves up.',
    brReminder:
      '🥊 **Neuro Brawl** starts {when}\n> Your bot: **{bot}**\n> Change the bot or leave until {lock}\n\n{link}',
    eBrField: '🥊 Neuro Brawl: the field is set',
    eBrBots: 'In the field',
    brMissed:
      '🥊 **Neuro Brawl**\nYou were not drawn this time.\n> {n} teams wanted to\n> {size} places\nNext week you stand further ahead.\n\n{link}',
    chReminder:
      '⏰ Your challenge against **{opp}**\n> Start {when}\n> Lineup locks {lock}\n\n{link}',
    chExpired: '⌛ Your challenge to **{to}** expired\n-# No answer. Your stake is back.',
    chVoid:
      '🚫 The challenge against **{opp}** is called off\n> Reason: {why}\n-# The stakes are back.',
    chWhy_lineups: 'no valid lineup',
    chWhy_late: 'too late to start',
    chWhy_server: 'no server',
    chWhy_aborted: 'aborted',
    chWhy_removed: 'tournament removed',
    chWhy_season: 'the season is over',
    eChTitle: '⚔️ {a} challenges {b}',
    eChShowTitle: '👹 Monster Hunt showcase: {a} vs {b}',
    eChMap: 'Map',
    eChHard: 'Difficulty',
    eChRecord: 'Season record',
    eChNoRecord: 'none yet\n-# the first run sets it',
    eChStake: 'Stake',
    eChStart: 'Start',
    eChBetsOpen: 'Bets until the start\n{when}\n\n{go}',
    eChWon: '⚔️ {w} beats {l}',
    eChUpset: '💥 Upset! {w} beats {l}',
    eChRace: '🏁 {w} wins the race against {l}',
    eChForfeit: '⏭️ {w} wins by forfeit against {l}',
    eChPrize: 'Prize',
    eChRecordTitle: '🏆 New record on {map}: {time}',
    eChRecordBy: '**{team}**\n-# before {old}',
    // The cards of decision 445: context lines, link texts, round names, bets as lines
    eKickNew: 'Registration open',
    eSignUpGo: 'Sign up now',
    eConnectGo: 'Get the command',
    eBetNow: 'Bet now',
    eChKick: 'Dream Team › Challenge',
    eChStakeV: '**{n}**\n-# per team',
    eBrKick: 'Dream Team › Neuro Brawl › week {week}',
    lTournament: 'Open the tournament',
    lChallenge: 'Open the challenge',
    lCup: 'Open the cup',
    lBrawl: 'Open the brawl',
    lLineup: 'Check the lineup',
    rFinal: 'Final',
    rWbFinal: 'Winners final',
    rSemi: 'Semi final',
    rQuarter: 'Quarter final',
    r16: 'Round of 16',
    rRound: 'Round {n}',
    rLbRound: 'Losers round {n}',
    rLbFinal: 'Losers final',
    rGrand: 'Grand final',
    rGrandReset: 'Grand final, decider',
    rNth: '{round} {n}',
    rNthMatch: '{round}, match {n}',
    betsPaidL: '{upset}**+{profit}**\n{bets} on {w}{best}',
    betsUpsetL: '**Upset!**\n',
    betsBestL: '-# Biggest win: {who} +{profit} ({odds})',
    eBrLock: 'Pick the bot until',
    eBrBotsN: 'Bots',
    eMode: 'Mode',
    eFormat: 'Format',
    eSize: 'Slots',
    eTeams: 'Teams',
    eBiggestV: '**{amount}** on {pick}\n-# {who}',
    eNextV: 'plays on\n**{round}**',
    eOutV: 'is out\n**place {n}**',
    eTop: 'Biggest winner',
    eFlop: 'Biggest loser',
    eVersus: 'Man vs. machine',
    eVersusV: 'Players **{h}**\nBots **{b}**',
    eChSeries: 'Series',
    chModeDm: '{k}v{k} deathmatch',
    chModeMh: 'Monster Hunt 5v5',
    chBo: 'Best of {n}',
    eChPrizeName: 'Winner gets',
    eChPrizeV: '**{prize}**\n-# pot {pot}',
    eChBonusName: 'Record bonus',
    chStakeL: 'Stake **{n}** per team',
    chStartL: 'Start {when}',
    chHardL: 'Difficulty {hard}',
    eSignUpName: 'Registration',
    eConnect: 'Connect',
    eWatch: 'Watch it live',
    eChShow: 'Two runs, one after the other.\nThe faster time wins.',
    eVs: 'against {l}',
  },
} as const;

type Key = keyof (typeof T)['de'];

function fill(lang: Lang, key: Key, vars: Record<string, string | number> = {}): string {
  return T[lang][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}

/** Escapes Discord markdown in names. */
export const md = (s: string) => s.replace(/([\\*_~`|>])/g, '\\$1');

/** Discord renders this in every reader's own time zone. */
export const when = (iso: string, style: 'F' | 'f' | 'R' | 't' = 'F') =>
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

/** The connect command as a block of its own: one tap copies it. */
const connectLine = (address: string | null, token: string) =>
  address ? `\n\`\`\`\nopen ${address}?tk=${token}\n\`\`\`` : '';

/**
 * A named link of a direct message; the angle brackets keep Discord from adding a preview card
 * of the website under the message.
 */
const dmGo = (lang: Lang, key: Key, link: string) => `[${fill(lang, key)}](<${link}>)`;

export function dmCheckIn(lang: Lang, t: TournamentInfo, address: string | null, token: string) {
  const link = dmGo(lang, 'lTournament', t.link);
  if (!address) return fill(lang, 'dmCheckInNoAddr', { name: md(t.name), link });
  return fill(lang, 'dmCheckIn', {
    name: md(t.name),
    link,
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
    link: dmGo(lang, 'lTournament', t.link),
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
    link: dmGo(lang, 'lCup', t.link),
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
    why: why.map((w) => `> ${w}`).join('\n'),
    back: d.ticket ? fill(lang, 'cupBack', {}) : '',
    link: dmGo(lang, 'lCup', t.link),
  });
}

export const dmJoinedTeam = (lang: Lang, t: TournamentInfo, team: string) =>
  fill(lang, 'dmJoinedTeam', {
    team: md(team),
    name: md(t.name),
    link: dmGo(lang, 'lTournament', t.link),
  });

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

/**
 * Payout line under a match result (null: the match is not decided yet). `lines`: for a card,
 * the best win on a line of its own.
 */
export function betsPayout(
  lang: Lang,
  s: MatchBetSummary,
  n: BetNames,
  lines = false,
): string | null {
  const o = s.outcome;
  if (!o) return null;
  if (o.kind === 'refunded')
    return fill(lang, o.reason === 'noGame' ? 'betsNoGame' : 'betsOneSided');
  const best = o.best
    ? (lines ? '\n' : '') +
      fill(lang, lines ? 'betsBestL' : 'betsBest', {
        who: md(n.bettor(o.best.userId)),
        profit: neuro(lang, o.best.profit),
        odds: oddsText(lang, o.odds),
      })
    : '';
  return fill(lang, lines ? 'betsPaidL' : 'betsPaid', {
    upset: o.upset ? fill(lang, lines ? 'betsUpsetL' : 'betsUpset') : '',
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

/** The same for the champion card: one field per fact, the name over the amount. */
export function betsTournamentFields(
  lang: Lang,
  s: TournamentBetSummary,
  n: BetNames,
): { name: string; value: string; inline: boolean }[] {
  const who = (x: { userId: string; net: number }) =>
    `${md(n.bettor(x.userId))}\n**${signed(lang, x.net)}**`;
  return [
    ...(s.top ? [{ name: fill(lang, 'eTop'), value: who(s.top), inline: true }] : []),
    ...(s.flop ? [{ name: fill(lang, 'eFlop'), value: who(s.flop), inline: true }] : []),
    ...(s.versus
      ? [
          {
            name: fill(lang, 'eVersus'),
            value: fill(lang, 'eVersusV', {
              h: signed(lang, s.versus.humans),
              b: signed(lang, s.versus.bots),
            }),
            inline: true,
          },
        ]
      : []),
  ];
}

// --- Channel posts as embeds ------------------------------------------------------------------
//
// Every post is built the same way (decision 445): the author line says where it happens (the
// tournament and the round, or the area, as a path with "›"), the title is the one statement, the
// description holds the number that matters as a heading with its map small under it, and every
// other fact is a field: a label over a short value, at most three in a row. No fact shares a
// line with another one (no chains with "·"), sentences are one short line each, secondary text
// is small ("-# "). Links are named ("Zum Turnierbaum →"), never bare. Titles and field names
// render markdown, so names are escaped there; the author line is plain text.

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

type Field = { name: string; value: string; inline?: boolean };

const post = (...embeds: Embed[]): DiscordPost => ({ embeds });

/** A named link of an embed: "[Zum Turnier →](url)". */
const go = (lang: Lang, key: Key, link: string) => `[${fill(lang, key)} →](${link})`;

/** A start as two lines: the day and the time, small under it how far away it is. */
const startLines = (iso: string) => `${when(iso, 'f')}\n-# ${when(iso, 'R')}`;

/** The number that matters as a heading, small under it what it belongs to (the map). */
const big = (score: string, under?: string | null) =>
  `## ${score}${under ? `\n-# ${md(under)}` : ''}`;

const MEDAL = ['🥇', '🥈', '🥉'];

/**
 * The round of a match as players read it ("Halbfinale 2", "Losers-Runde 1, Match 2"), like the
 * website since decision 432; null for league games, challenges and free for alls.
 */
export function roundText(lang: Lang, p: TournamentProjection, matchId: string): string | null {
  const b = p.bracket;
  const m = b?.byId[matchId];
  const format = b?.definition.format;
  if (!b || !m || format === 'fixtures' || format === 'ffa') return null;
  const of = b.matches.filter((x) => x.side === m.side && x.round === m.round).length;
  let round: string;
  let byNumber = false;
  if (m.side === 'GF') round = fill(lang, m.stage === 'grandFinalReset' ? 'rGrandReset' : 'rGrand');
  else if (m.side === 'L') {
    byNumber = m.stage !== 'lbFinal';
    round = byNumber ? fill(lang, 'rLbRound', { n: m.round }) : fill(lang, 'rLbFinal');
  } else if (of === 1) round = fill(lang, format === 'double' ? 'rWbFinal' : 'rFinal');
  else if (of === 2) round = fill(lang, 'rSemi');
  else if (of === 4) round = fill(lang, 'rQuarter');
  else if (of === 8) round = fill(lang, 'r16');
  else {
    byNumber = true;
    round = fill(lang, 'rRound', { n: m.round });
  }
  if (of < 2) return round;
  return fill(lang, byNumber ? 'rNthMatch' : 'rNth', { round, n: m.index });
}

/** The author line of a match's posts: "Friday Night Cup › Halbfinale 2". */
export function matchContext(lang: Lang, p: TournamentProjection, matchId: string): string {
  const round = roundText(lang, p, matchId);
  return round ? `${p.name} › ${round}` : p.name;
}

/**
 * What a result means for the two, a field each: where the winner plays next, and where the loser
 * goes or in which place it is out. Nothing after a final (the champion post says it).
 */
function nextFields(lang: Lang, p: TournamentProjection, r: MatchResult): Field[] {
  const b = p.bracket;
  if (!b) return [];
  const name = (id: string) => md(p.entrants[id]?.displayName ?? id);
  const loser = r.entrants.find((e) => e !== r.winnerId) ?? '';
  const takes = (kind: 'winner' | 'loser') =>
    b.matches.find(
      (x) =>
        x.status !== 'void' &&
        x.sources.some((s) => s.kind !== 'slot' && s.kind === kind && s.matchId === r.matchId),
    );
  const forWinner = takes('winner');
  const round = forWinner && roundText(lang, p, forWinner.id);
  if (!round) return [];
  const fields = [{ name: name(r.winnerId), value: fill(lang, 'eNextV', { round }), inline: true }];
  const forLoser = takes('loser');
  const second = forLoser && roundText(lang, p, forLoser.id);
  const place = b.standings.find((s) => s.entrantId === loser)?.placement;
  if (second)
    fields.push({
      name: name(loser),
      value: fill(lang, 'eNextV', { round: second }),
      inline: true,
    });
  else if (place)
    fields.push({ name: name(loser), value: fill(lang, 'eOutV', { n: place }), inline: true });
  return fields;
}

/** A game of a series for `gameLines`: both scores as text, the first is the series winner's. */
interface GameLine {
  map?: string | null;
  w: string;
  l: string;
  /** The winner of the series won this game. */
  won: boolean;
}

/** The games of a series, one line each: the score with the game's winner bold, then the map. */
function gameLines(games: readonly GameLine[], sep: string): string {
  return games
    .map((g, i) => {
      const w = g.won ? `**${g.w}**` : g.w;
      const l = g.won ? g.l : `**${g.l}**`;
      return `\`${i + 1}\` ${w} ${sep} ${l}  *${md(g.map ?? '?')}*`;
    })
    .join('\n');
}

/** Two shares of a pool as a bar of twelve: "▰▰▰▰▰▰▰▰▱▱▱▱" (a side with bets keeps one piece). */
export function shareBar(a: number, b: number): string {
  if (a + b <= 0) return '';
  let n = Math.round((12 * a) / (a + b));
  if (a > 0) n = Math.max(1, n);
  if (b > 0) n = Math.min(11, n);
  return '▰'.repeat(n) + '▱'.repeat(12 - n);
}

export function announceEmbed(lang: Lang, t: TournamentInfo): DiscordPost {
  const teams = t.settings.teamSize > 1;
  const fields: Field[] = [
    { name: fill(lang, 'eMode'), value: modeText(lang, t.settings), inline: true },
    { name: fill(lang, 'eFormat'), value: fill(lang, t.settings.format), inline: true },
    { name: fill(lang, teams ? 'eTeams' : 'eSize'), value: String(t.settings.size), inline: true },
  ];
  if (t.scheduledAt)
    fields.push({ name: fill(lang, 'eStart'), value: startLines(t.scheduledAt), inline: true });
  fields.push({
    name: fill(lang, 'eSignUpName'),
    value: go(lang, 'eSignUpGo', t.link),
    inline: true,
  });
  return post({
    author: { name: fill(lang, 'eKickNew'), url: t.link },
    title: `📣 ${md(t.name)}`,
    url: t.link,
    color: COLOR.cyan,
    fields,
  });
}

export function checkInEmbed(lang: Lang, t: TournamentInfo, deadlineIso: string): DiscordPost {
  return post({
    author: { name: t.name, url: t.link },
    title: fill(lang, 'eCheckInTitle'),
    url: t.link,
    description: fill(lang, 'eCheckIn'),
    color: COLOR.green,
    fields: [
      { name: fill(lang, 'eStartLatest'), value: when(deadlineIso, 'R'), inline: true },
      { name: fill(lang, 'eConnect'), value: go(lang, 'eConnectGo', t.link), inline: true },
    ],
  });
}

/** A match result; `payout`: the bets lines, if any. */
export function resultEmbed(
  lang: Lang,
  p: TournamentProjection,
  r: MatchResult,
  link: string,
  payout?: string | null,
): DiscordPost {
  const nm = (id: string) => md(p.entrants[id]?.displayName ?? id);
  const loser = r.entrants.find((e) => e !== r.winnerId) ?? '';
  const race = p.settings.game.adapter === 'ut99-mh';
  const games = r.games ?? [];
  const text = (n: number | undefined) => (race ? raceTime(n ?? 0) : String(n ?? 0));
  const sep = race ? '/' : ':';
  const key = r.outcome === 'played' ? 'played' : r.outcome;
  const title = fill(lang, key, { w: nm(r.winnerId), l: nm(loser), score: '' });
  let description = '';
  if (games.length === 1) {
    const g = games[0]!;
    description = big(`${text(g.scores[r.winnerId])} ${sep} ${text(g.scores[loser])}`, g.map);
  } else if (games.length > 1) {
    const wins = games.filter((g) => g.winnerId === r.winnerId).length;
    description = `${big(`${wins} : ${games.length - wins}`)}\n${gameLines(
      games.map((g) => ({
        map: g.map,
        w: text(g.scores[r.winnerId]),
        l: text(g.scores[loser]),
        won: g.winnerId === r.winnerId,
      })),
      sep,
    )}`;
  }
  const fields = nextFields(lang, p, r);
  if (payout) fields.push({ name: fill(lang, 'eBets'), value: payout.replace(/^💰 /, '') });
  return post({
    author: { name: matchContext(lang, p, r.matchId), url: link },
    title: `${r.outcome === 'played' ? '⚔️' : '⏭️'} ${title}`,
    url: link,
    ...(description ? { description } : {}),
    color: r.outcome === 'played' ? COLOR.green : COLOR.grey,
    ...(fields.length ? { fields } : {}),
  });
}

/** The champion's last win for the champion post: the round, the score and the opponent. */
function finalField(lang: Lang, p: TournamentProjection): Field | null {
  const last = (p.bracket?.matches ?? [])
    .filter((m) => m.result && m.winnerId === p.championId)
    .at(-1);
  const r = last?.result;
  const games = r?.games ?? [];
  if (!last || !r || !games.length) return null;
  const loser = r.entrants.find((e) => e !== r.winnerId) ?? '';
  const race = p.settings.game.adapter === 'ut99-mh';
  const one = games[0]!;
  const score =
    games.length > 1
      ? `${games.filter((g) => g.winnerId === r.winnerId).length} : ${games.filter((g) => g.winnerId !== r.winnerId).length}`
      : race
        ? `${raceTime(one.scores[r.winnerId] ?? 0)} / ${raceTime(one.scores[loser] ?? 0)}`
        : `${one.scores[r.winnerId] ?? 0} : ${one.scores[loser] ?? 0}`;
  return {
    name: roundText(lang, p, last.id) ?? fill(lang, 'rFinal'),
    value: `**${score}**\n-# ${fill(lang, 'eVs', { l: md(p.entrants[loser]?.displayName ?? loser) })}`,
    inline: true,
  };
}

/** `bets`: the bets of the tournament as fields (`betsTournamentFields`), if any. */
export function championEmbed(
  lang: Lang,
  p: TournamentProjection,
  link: string,
  bets?: readonly Field[] | null,
  fanfare?: { title?: string; color?: string } | null,
): DiscordPost {
  const name = (id: string) => md(p.entrants[id]?.displayName ?? id);
  const placed = (p.bracket?.standings ?? [])
    .filter((s) => s.placement && s.placement <= 4)
    .sort((a, b) => (a.placement ?? 0) - (b.placement ?? 0))
    .map((s) => {
      const n = s.placement ?? 4;
      const who = n === 1 ? `**${name(s.entrantId)}**` : name(s.entrantId);
      return `${MEDAL[n - 1] ?? `\`${n}.\``} ${who}`;
    });
  const fields: Field[] = [];
  const final = finalField(lang, p);
  if (final) fields.push(final);
  if (bets?.length) fields.push(...bets);
  return post({
    author: { name: p.name, url: link },
    title: fill(lang, 'eChampion', { w: name(p.championId ?? ''), name: md(p.name) }),
    url: link,
    description: [
      ...(fanfare ? [`🎉🎊 ${fanfare.title ? `*${md(fanfare.title)}* ` : ''}🎊🎉`] : []),
      ...placed,
      (placed.length ? '\n' : '') + go(lang, 'eBracket', link),
    ].join('\n'),
    color: fanfare ? fanfareColor(fanfare.color) : COLOR.gold,
    ...(fields.length ? { fields } : {}),
  });
}

/** Embed colour of a victory fanfare: the winner's name colour (first colour of a gradient). */
export function fanfareColor(color?: string): number {
  if (color === 'aurora') return COLOR.magenta;
  const hex = /#([0-9a-f]{6})/i.exec(color ?? '');
  return hex ? parseInt(hex[1]!, 16) : COLOR.gold;
}

/** `context`: the author line (the tournament and the round, see `matchContext`). */
export function betsOpenEmbed(
  lang: Lang,
  a: string,
  b: string,
  sec: number,
  link: string,
  context?: string,
): DiscordPost {
  return post({
    ...(context ? { author: { name: context, url: link } } : {}),
    title: fill(lang, 'eBetsOpenTitle', { a: md(a), b: md(b) }),
    url: link,
    description: fill(lang, 'eBetsOpen', { sec, go: go(lang, 'eBetNow', link) }),
    color: COLOR.gold,
  });
}

export function betsClosedEmbed(
  lang: Lang,
  s: MatchBetSummary,
  n: BetNames,
  link: string,
  context?: string,
): DiscordPost {
  const [a, b] = s.entrants;
  const side = (e: string) => {
    const x = s.sides[e];
    return `**${oddsText(lang, x?.odds ?? null)}**\n${neuro(lang, x?.amount ?? 0)}\n-# ${betCount(lang, x?.bettors ?? 0)}`;
  };
  const fields: Field[] = [
    { name: md(n.entrant(a)), value: side(a), inline: true },
    { name: md(n.entrant(b)), value: side(b), inline: true },
    { name: fill(lang, 'ePool'), value: `**${neuro(lang, s.total)}**`, inline: true },
  ];
  if (s.biggest)
    fields.push({
      name: fill(lang, 'eBiggest'),
      value: fill(lang, 'eBiggestV', {
        who: md(n.bettor(s.biggest.userId)),
        amount: neuro(lang, s.biggest.amount),
        pick: md(n.entrant(s.biggest.pick)),
      }),
      inline: false,
    });
  const [inA, inB] = [s.sides[a]?.amount ?? 0, s.sides[b]?.amount ?? 0];
  const pct = (x: number) => `${Math.round((100 * x) / (inA + inB))} %`;
  return post({
    ...(context ? { author: { name: context, url: link } } : {}),
    title: fill(lang, 'eBetsClosedTitle', { a: md(n.entrant(a)), b: md(n.entrant(b)) }),
    url: link,
    ...(inA + inB > 0 ? { description: `${pct(inA)} ${shareBar(inA, inB)} ${pct(inB)}` } : {}),
    color: COLOR.grey,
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

/** The author line of a challenge's posts. */
export const challengeContext = (lang: Lang) => fill(lang, 'eChKick');

const hardText = (lang: Lang, h: ChallengeInfo['hardness']) => fill(lang, `chHard_${h}` as Key);

export function challengeFormat(lang: Lang, c: ChallengeInfo): string {
  return c.mode === 'mh'
    ? fill(lang, 'chMh', { hard: hardText(lang, c.hardness) })
    : fill(lang, 'chDm', { k: c.teamSize, n: c.bestOf });
}

/** The mode of a challenge alone: "3v3 Deathmatch", "Monster Hunt 5v5". */
const challengeMode = (lang: Lang, c: ChallengeInfo) =>
  c.mode === 'mh' ? fill(lang, 'chModeMh') : fill(lang, 'chModeDm', { k: c.teamSize });

/** The facts of a challenge for a direct message: a quote block, one fact per line. */
function challengeFacts(lang: Lang, c: ChallengeInfo): string {
  return [
    `**${challengeMode(lang, c)}**`,
    c.mode === 'mh'
      ? fill(lang, 'chHardL', { hard: hardText(lang, c.hardness) })
      : fill(lang, 'chBo', { n: c.bestOf }),
    c.map ? md(c.map) : fill(lang, 'chVote'),
    c.stake > 0 ? fill(lang, 'chStakeL', { n: neuro(lang, c.stake) }) : fill(lang, 'chFriendly'),
    fill(lang, 'chStartL', { when: when(c.at, 'f') }),
  ]
    .map((l) => `> ${l}`)
    .join('\n');
}

/** A new challenge, a counter offer or a rematch for the challenged manager. */
export function dmChallenge(
  lang: Lang,
  c: ChallengeInfo,
  kind: 'new' | 'counter' | 'rematch',
): string {
  return fill(lang, kind === 'counter' ? 'chCounter' : kind === 'rematch' ? 'chRematch' : 'chNew', {
    from: md(c.from),
    facts: challengeFacts(lang, c),
    until: when(c.expiresAt, 'R'),
    link: dmGo(lang, 'lChallenge', c.link),
  });
}

/** The challenger hears the answer: accepted (the start) or declined. */
export function dmChallengeAnswer(lang: Lang, c: ChallengeInfo, accepted: boolean): string {
  const to = md(c.to ?? '');
  if (!accepted) return fill(lang, 'chDeclined', { to });
  return fill(lang, 'chAccepted', {
    to,
    when: when(c.at, 'f'),
    held: c.stake > 0 ? fill(lang, 'chHeld', { stake: neuro(lang, c.stake) }) : '',
    link: dmGo(lang, 'lChallenge', c.link),
  });
}

/** Both managers before the lock: the lineup is fixed then. */
export function dmChallengeReminder(lang: Lang, c: ChallengeInfo, opp: string, lockIso: string) {
  return fill(lang, 'chReminder', {
    opp: md(opp),
    when: when(c.at, 'R'),
    lock: when(lockIso, 'R'),
    link: dmGo(lang, 'lLineup', c.link),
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

/** The stake and what the winner gets as fields (a friendly: one field). */
function stakeFields(lang: Lang, c: ChallengeInfo): Field[] {
  if (c.stake <= 0)
    return [{ name: fill(lang, 'eChStake'), value: fill(lang, 'chFriendly'), inline: true }];
  return [
    {
      name: fill(lang, 'eChStake'),
      value: fill(lang, 'eChStakeV', { n: neuro(lang, c.stake) }),
      inline: true,
    },
    {
      name: fill(lang, 'eChPrizeName'),
      value: fill(lang, 'eChPrizeV', { pot: neuro(lang, c.pot), prize: neuro(lang, c.prize) }),
      inline: true,
    },
  ];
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
  const start: Field = { name: fill(lang, 'eChStart'), value: startLines(c.at), inline: true };
  const map: Field = {
    name: fill(lang, 'eChMap'),
    value: c.map ? md(c.map) : fill(lang, 'chVote'),
    inline: true,
  };
  const names = { a: md(c.from), b: md(c.to ?? '') };
  const author = { name: fill(lang, 'eChKick'), url: c.link };
  if (!show)
    return post({
      author,
      title: fill(lang, 'eChTitle', names),
      url: c.link,
      color: COLOR.chall,
      fields: [
        { name: fill(lang, 'eMode'), value: challengeMode(lang, c), inline: true },
        { name: fill(lang, 'eChSeries'), value: fill(lang, 'chBo', { n: c.bestOf }), inline: true },
        map,
        start,
        ...stakeFields(lang, c),
      ],
    });
  const rec = show.record;
  return post({
    author,
    title: fill(lang, 'eChShowTitle', names),
    url: c.link,
    description: fill(lang, 'eChShow'),
    color: COLOR.gold,
    fields: [
      map,
      { name: fill(lang, 'eChHard'), value: hardText(lang, c.hardness), inline: true },
      start,
      ...stakeFields(lang, c),
      ...(show.bonus > 0
        ? [{ name: fill(lang, 'eChBonusName'), value: neuro(lang, show.bonus), inline: true }]
        : []),
      {
        name: fill(lang, 'eChRecord'),
        value: rec
          ? `**${raceTime(rec.finalMs)}**${rec.team ? `\n-# ${md(rec.team)}` : ''}`
          : fill(lang, 'eChNoRecord'),
        inline: false,
      },
    ],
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

const brawlAuthor = (lang: Lang, b: { week: number; link: string }) => ({
  name: fill(lang, 'eBrKick', { week: b.week }),
  url: b.link,
});

export function brawlPlannedEmbed(lang: Lang, b: BrawlInfo): DiscordPost {
  return post({
    author: brawlAuthor(lang, b),
    title: fill(lang, 'eBrPlanned', { week: b.week }),
    url: b.link,
    description: fill(lang, 'eBrPlannedText'),
    color: COLOR.brawl,
    fields: [
      { name: fill(lang, 'eMode'), value: b.mode, inline: true },
      { name: fill(lang, 'eBrBotsN'), value: String(b.size), inline: true },
      ...(b.map ? [{ name: fill(lang, 'eBrMap'), value: md(b.map), inline: true }] : []),
      { name: fill(lang, 'eBrStart'), value: startLines(b.at), inline: true },
      { name: fill(lang, 'eBrLock'), value: when(b.lock, 'R'), inline: true },
      { name: fill(lang, 'eBrPrize'), value: `**${neuro(lang, b.prize)}**`, inline: true },
    ],
  });
}

export function brawlResultEmbed(
  lang: Lang,
  b: Pick<BrawlInfo, 'week' | 'link'>,
  places: { place: number; name: string; team: string | null; prize: number }[],
): DiscordPost {
  const best = places.find((p) => p.team);
  // The podium as three fields: the bot, small under it its team, then the prize.
  const fields = places.slice(0, 3).map((p) => ({
    name: `${MEDAL[p.place - 1] ?? `${p.place}.`} ${md(p.name)}`,
    value:
      [p.team ? `-# ${md(p.team)}` : '', p.prize ? `**${neuro(lang, p.prize)}**` : '']
        .filter(Boolean)
        .join('\n') || '–',
    inline: true,
  }));
  return post({
    author: brawlAuthor(lang, b),
    title: fill(lang, 'eBrResult', { winner: md(places[0]?.name ?? '?') }),
    url: b.link,
    ...(places[0] && !places[0].team && best
      ? { description: fill(lang, 'eBrNoMan', { manager: md(best.team ?? best.name) }) }
      : {}),
    color: COLOR.brawl,
    ...(fields.length ? { fields } : {}),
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
    link: dmGo(lang, 'lBrawl', b.link),
  });

/** Decision 401: a player left out at the lock. */
export const dmBrawlMissed = (lang: Lang, b: { n: number; size: number; link: string }) =>
  fill(lang, 'brMissed', { n: b.n, size: b.size, link: dmGo(lang, 'lBrawl', b.link) });

/** Decision 401: the field is set (the lock): who fights, the start. */
export function brawlFieldEmbed(
  lang: Lang,
  b: { week: number; mode: string; size: number; at: string; link: string },
  field: readonly { name: string; team: string | null }[],
): DiscordPost {
  const list = field
    .map((f) => (f.team ? `**${md(f.name)}**  *${md(f.team)}*` : `**${md(f.name)}**`))
    .join('\n')
    .slice(0, 1000);
  return post({
    author: brawlAuthor(lang, b),
    title: fill(lang, 'eBrField'),
    url: b.link,
    description: go(lang, 'eWatch', b.link),
    color: COLOR.brawl,
    fields: [
      { name: fill(lang, 'eBrStart'), value: when(b.at, 'R'), inline: true },
      { name: fill(lang, 'eMode'), value: b.mode, inline: true },
      { name: fill(lang, 'eBrBotsN'), value: String(b.size), inline: true },
      { name: fill(lang, 'eBrBots'), value: list || '–', inline: false },
    ],
  });
}

/** Bets open at the lock: until the start. */
export function challengeBetsEmbed(lang: Lang, c: ChallengeInfo, link: string): DiscordPost {
  return post({
    author: { name: fill(lang, 'eChKick'), url: link },
    title: fill(lang, 'eBetsOpenTitle', { a: md(c.from), b: md(c.to ?? '') }),
    url: link,
    description: fill(lang, 'eChBetsOpen', {
      when: when(c.at, 'R'),
      go: go(lang, 'eBetNow', link),
    }),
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
  /** The bets lines, if any. */
  bets?: string | null;
}

export function challengeResultEmbed(
  lang: Lang,
  c: ChallengeInfo,
  o: ChallengeOutcome,
  link: string,
): DiscordPost {
  const race = c.mode === 'mh';
  const names = { w: md(o.winner), l: md(o.loser) };
  const title = o.forfeit
    ? fill(lang, 'eChForfeit', names)
    : o.upset
      ? fill(lang, 'eChUpset', names)
      : race
        ? fill(lang, 'eChRace', names)
        : fill(lang, 'eChWon', names);
  const text = (n: number) => (race ? raceTime(n) : String(n));
  const sep = race ? '/' : ':';
  const won = (g: ChallengeOutcome['games'][number]) => (race ? g.w < g.l : g.w > g.l);
  let description = '';
  if (o.games.length === 1) {
    const one = o.games[0]!;
    description = big(`${text(one.w)} ${sep} ${text(one.l)}`, one.map);
  } else if (o.games.length > 1) {
    const wins = o.games.filter(won).length;
    description = `${big(`${wins} : ${o.games.length - wins}`)}\n${gameLines(
      o.games.map((g) => ({ map: g.map, w: text(g.w), l: text(g.l), won: won(g) })),
      sep,
    )}`;
  }
  const fields: Field[] = [];
  if (c.stake > 0)
    fields.push({
      name: fill(lang, 'eChPrize'),
      value: `**${neuro(lang, c.prize)}** → ${md(o.winner)}`,
      inline: true,
    });
  if (o.bets) fields.push({ name: fill(lang, 'eBets'), value: o.bets.replace(/^💰 /, '') });
  return post({
    author: { name: fill(lang, 'eChKick'), url: link },
    title,
    url: link,
    ...(description ? { description } : {}),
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
    author: { name: fill(lang, 'eChKick'), url: link },
    title: fill(lang, 'eChRecordTitle', { map: md(r.map), time: raceTime(r.finalMs) }),
    url: link,
    description: fill(lang, 'eChRecordBy', { team: md(r.team), old: raceTime(r.oldMs) }),
    color: COLOR.gold,
    fields: [
      { name: fill(lang, 'eChHard'), value: hardText(lang, r.hardness), inline: true },
      { name: fill(lang, 'eChBonusName'), value: `**${neuro(lang, r.bonus)}**`, inline: true },
    ],
  });
}
