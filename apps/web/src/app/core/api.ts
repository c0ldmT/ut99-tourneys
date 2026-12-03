import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { I18n } from './i18n';
import { errorMessage, type ErrorBody } from './i18n-errors';
import { ServerActivity } from './activity';
import { Loading } from './loading';
import type { NeuroWallet } from './neuro';
import { Toasts } from './toast';
import type { UdtLooks } from '../components/udt-bot-look';
import type { LevelPreview } from '@tourney/protocol';
import type { StoredTrack } from './live-map';
import type { LiveDiagReport } from './live-clock';
import type { MonsterLook } from './live-map';
import type {
  AdminOverview,
  UdtChallengeBody,
  UdtChallengeEvenings,
  UdtChallengeOpponents,
  UdtChallengeRecord,
  UdtRivalry,
  UdtChallenges,
  UdtBrawlView,
  BrawlAdmin,
  UdtChallengeSlots,
  TraitReport,
  UdtComp,
  UdtStats,
  UdtBotLookBody,
  UdtTeam,
  UdtSquad,
  UdtBotPage,
  UdtSquadRow,
  UdtEvent,
  UdtLedgerEntry,
  UdtMarket,
  UdtRosterBot,
  UdtBox,
  UdtPacks,
  UdtPull,
  UdtTableRow,
  UdtCareer,
  UdtHall,
  UdtHallEntry,
  UdtAcademy,
  UdtBreeder,
  UdtGraduation,
  UdtKeepers,
  CalendarView,
  LeagueAdmin,
  ChallengeAdmin,
  LeaguePlanSummary,
  LeagueEstimate,
  LeagueHistorySeason,
  LeagueView,
  UdtYearbook,
  UdtYearbookEntry,
  UdtPartner,
  UdtTradeOffer,
  UdtTradePreview,
  UdtTrades,
  UdtTestState,
  UdtView,
  UdtStaminaView,
  AutoRest,
  UdtCrest,
  UdtTrophies,
  UdtAnalysis,
  UdtCupAnalysis,
  UdtWorkshopResult,
  AgentView,
  ModItem,
  ModKind,
  ModLogEntry,
  ModSettings,
  BetBoard,
  BetRecordView,
  BotAssets,
  LookPreview,
  MeshPreview,
  BotClan,
  BotProfile,
  InvitePreview,
  LibraryBot,
  MatchDetailView,
  MatchPreview,
  Me,
  PatchNote,
  FeedbackAdmin,
  FeedbackExport,
  SurveyView,
  MapRecord,
  PlayerRatings,
  PublicUser,
  RatedGame,
  RatingRow,
  Season,
  SeasonsOverview,
  SeriesFields,
  SeriesPreview,
  TournamentPreset,
  TournamentPresetBody,
  SeriesView,
  PlanDurations,
  PlanFit,
  PlanPace,
  PlanView,
  LookView,
  SearchResult,
  ShopView,
  ShopItem,
  ShopPurchaseView,
  ShopSettings,
  ShopDedication,
  KillFeedEntry,
  LiveSnapshot,
  ReplayView,
  SiteConfig,
  StatMode,
  StatScope,
  StatsPlayerDetail,
  StatsPlayerRow,
  StatsRecord,
  TournamentDetail,
  TournamentEventView,
  TournamentBets,
  TournamentSummary,
  TournamentArchive,
  TournamentFilter,
  SeriesOverview,
  UserBets,
  WebsiteSettings,
  UdtHub,
} from './types';

/**
 * Error of an API call: `message` in English (as the server sent it), `text` translated into
 * the language of the page (see `errorMessage`), `key`/`params` the server's template.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly text: string = message,
    readonly key?: string,
    readonly params?: Record<string, string | number>,
  ) {
    super(message);
  }
}

/** The translated text of an error (the toast shows it already for every failed call). */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.text;
  if (e instanceof Error) return e.message;
  return String(e);
}

export interface CallOptions<T> {
  /** i18n key of the success toast (actions). */
  ok?: string;
  /** Parameters of the success text (also from the answer). */
  okParams?: Record<string, string | number> | ((res: T) => Record<string, string | number>);
  /** No error toast (background loads, previews with their own display). */
  quiet?: boolean;
  /** A POST that changes nothing (previews): no Neuro reload. */
  read?: boolean;
  /** Decoration or a refresh the page does not wait for: no loading display. */
  background?: boolean;
}

/** `?match=…` for the live endpoints (empty without a match). */
const matchQuery = (matchId?: string) => (matchId ? `?match=${encodeURIComponent(matchId)}` : '');

@Injectable({ providedIn: 'root' })
export class Api {
  private http = inject(HttpClient);
  private i18n = inject(I18n);
  private toasts = inject(Toasts);
  private loading = inject(Loading);
  private activity = inject(ServerActivity);
  /** Counts successful changes (POST/PUT/PATCH/DELETE): the Neuro store reloads on it. */
  readonly changes = signal(0);

  private async call<T>(
    method: string,
    url: string,
    body?: unknown,
    opts: CallOptions<T> = {},
  ): Promise<T> {
    let res: T;
    const background = !!(opts.read || opts.background) || this.loading.inBackground;
    const done = this.loading.track({ get: method === 'GET', background });
    // Slow answers show the activity bar (the server may be blocked and unable to say so); only
    // calls someone waits for count, not background refreshes (decision 229).
    const ended = background ? () => undefined : this.activity.call();
    try {
      res = await firstValueFrom(
        this.http.request<T>(method, `/api${url}`, {
          body,
          headers: method === 'GET' ? {} : { 'x-tourney': '1' },
          withCredentials: true,
        }),
      );
    } catch (e) {
      const err = this.toApiError(e);
      if (!opts.quiet) this.toasts.error(err.text);
      throw err;
    } finally {
      done();
      ended();
    }
    if (method !== 'GET' && !opts.read) this.changes.update((n) => n + 1);
    if (opts.ok) {
      const p = typeof opts.okParams === 'function' ? opts.okParams(res) : opts.okParams;
      this.toasts.success(this.i18n.t(opts.ok, p));
    }
    return res;
  }

  private toApiError(e: unknown): ApiError {
    if (e instanceof HttpErrorResponse) {
      const b = (e.error && typeof e.error === 'object' ? e.error : {}) as ErrorBody;
      const msg = Array.isArray(b.message) ? b.message.join(', ') : b.message;
      const message = msg ?? e.statusText ?? 'request failed';
      const text = errorMessage(this.i18n.lang(), {
        status: e.status,
        message,
        key: b.key,
        params: b.params,
      });
      return new ApiError(message, e.status, text, b.key, b.params);
    }
    if (e instanceof Error) return new ApiError(e.message, 0, this.i18n.t('err.unknown'));
    return new ApiError(String(e), 0, this.i18n.t('err.unknown'));
  }

  config = () => this.call<SiteConfig>('GET', '/config', undefined, { quiet: true });
  me = () => this.call<Me>('GET', '/me', undefined, { quiet: true });
  myNeuro = () =>
    this.call<NeuroWallet>('GET', '/me/neuro', undefined, { quiet: true, background: true });
  devLogin = (name: string, admin: boolean) =>
    this.call<Me>('POST', '/auth/dev-login', { name, admin });
  logout = () => this.call<void>('POST', '/auth/logout');
  seeNotice = (id: string) =>
    this.call<void>('POST', `/me/notices/${encodeURIComponent(id)}/seen`, undefined, {
      quiet: true,
      background: true,
    });
  patchNotes = () =>
    this.call<{ latest: number; notes: PatchNote[] }>('GET', '/patch-notes', undefined, {
      quiet: true,
      background: true,
    });
  seePatch = (id: number) =>
    this.call<{ patchSeen: number }>(
      'POST',
      '/me/patch-notes/seen',
      { id },
      { quiet: true, background: true },
    );
  updateMe = (displayName: string) =>
    this.call<Me>('PATCH', '/me', { displayName }, { ok: 'ok.profile' });
  setNotifyDm = (notifyDm: boolean) =>
    this.call<Me>('PATCH', '/me', { notifyDm }, { ok: 'ok.saved' });
  rotateToken = () => this.call<Me>('POST', '/me/token', undefined, { ok: 'ok.token' });

  users = () => this.call<PublicUser[]>('GET', '/users');
  setAdmin = (id: string, isAdmin: boolean) =>
    this.call<PublicUser>('PATCH', `/users/${id}`, { isAdmin }, { ok: 'ok.saved' });
  setModerator = (id: string, isModerator: boolean) =>
    this.call<PublicUser>('PATCH', `/users/${id}`, { isModerator }, { ok: 'ok.saved' });
  /** Anonymises an account on the player's request (decision 377). */
  eraseUser = (id: string) =>
    this.call<{ displayName: string }>('POST', `/users/${id}/erase`, undefined, {
      ok: 'ok.erased',
    });

  // --- moderation (decision 283)
  report = (kind: ModKind, ref: string, reason: string) =>
    this.call<void>(
      'POST',
      '/moderation/reports',
      { kind, ref, reason },
      { ok: 'ok.mod.reported' },
    );
  modQueue = (status: 'open' | 'done') =>
    this.call<ModItem[]>('GET', `/moderation/queue?status=${status}`);
  adminOverview = () => this.call<AdminOverview>('GET', '/admin/overview');
  modCount = () =>
    this.call<{ open: number; graduations?: number }>('GET', '/moderation/count', undefined, {
      quiet: true,
      background: true,
    });
  modDecide = (id: string, action: 'ok' | 'reset') =>
    this.call<void>('POST', `/moderation/items/${id}`, { action }, { ok: `ok.mod.${action}` });
  modEdit = (
    id: string,
    fields: { text?: string; name?: string; tag?: string; lines?: string[] },
  ) => this.call<void>('POST', `/moderation/items/${id}/edit`, fields, { ok: 'ok.mod.edit' });
  modSanction = (
    userId: string,
    action: 'warn' | 'text-ban' | 'ban' | 'unban',
    days: number,
    reason: string,
  ) =>
    this.call<unknown>(
      'POST',
      `/moderation/users/${userId}`,
      { action, days, reason },
      { ok: `ok.mod.${action}` },
    );
  modSettings = () => this.call<ModSettings>('GET', '/moderation/settings');
  setModSettings = (body: Partial<Pick<ModSettings, 'builtin' | 'block' | 'flag' | 'allow'>>) =>
    this.call<ModSettings>('PUT', '/moderation/settings', body, { ok: 'ok.saved' });
  modScan = () =>
    this.call<{ checked: number; queued: number }>('POST', '/moderation/scan', undefined);
  modLog = () => this.call<ModLogEntry[]>('GET', '/moderation/log');

  statsPlayers = (scope: StatScope, mode: StatMode | '', bots: boolean) =>
    this.call<StatsPlayerRow[]>(
      'GET',
      `/stats/players?season=${scope}&${mode ? `mode=${mode}&` : ''}bots=${bots ? 1 : 0}`,
    );
  statsPlayer = (key: string, scope: StatScope, quiet = false) =>
    this.call<StatsPlayerDetail>(
      'GET',
      `/stats/players/${encodeURIComponent(key)}?season=${scope}`,
      undefined,
      { quiet },
    );
  statsRecords = (season: number, mode: StatMode | '') =>
    this.call<{ records: StatsRecord[]; maps: MapRecord[] }>(
      'GET',
      `/stats/records?season=${season}${mode ? `&mode=${mode}` : ''}`,
    );
  /** The Dream Team world of the statistics (decision 423); null without a season. */
  statsUdt = (season: number | null, comp: UdtComp | null) =>
    this.call<UdtStats | null>(
      'GET',
      `/stats/udt?${[season ? `season=${season}` : '', comp ? `comp=${comp}` : ''].filter(Boolean).join('&')}`,
    );
  statsRatings = (season: number, mode: StatMode, bots: boolean) =>
    this.call<RatingRow[]>(
      'GET',
      `/stats/ratings?season=${season}&mode=${mode}&bots=${bots ? 1 : 0}`,
    );
  playerRatings = (key: string, season: number, quiet = false) =>
    this.call<PlayerRatings>(
      'GET',
      `/stats/players/${encodeURIComponent(key)}/ratings?season=${season}`,
      undefined,
      { quiet },
    );
  matchDetail = (id: string, matchId: string) =>
    this.call<MatchDetailView>('GET', `/tournaments/${id}/matches/${encodeURIComponent(matchId)}`);
  /** Numbers about both sides of a match (decision 424); quiet, the page works without them. */
  matchPreview = (id: string, matchId: string) =>
    this.call<MatchPreview>(
      'GET',
      `/tournaments/${id}/matches/${encodeURIComponent(matchId)}/preview`,
      undefined,
      { quiet: true, background: true },
    );
  tournamentRatings = (id: string) => this.call<RatedGame[]>('GET', `/tournaments/${id}/ratings`);
  settings = () => this.call<WebsiteSettings>('GET', '/settings');
  setRatingSettings = (body: Partial<WebsiteSettings['rating']>) =>
    this.call<WebsiteSettings>('PUT', '/settings/rating', body, { ok: 'ok.settings' });
  setLiveSettings = (body: Partial<WebsiteSettings['live']>) =>
    this.call<WebsiteSettings>('PUT', '/settings/live', body, { ok: 'ok.settings' });
  // --- Live map (experimental, decision 341)
  setSpectateSettings = (body: Partial<NonNullable<WebsiteSettings['spectate']>>) =>
    this.call<{ enabled: boolean; hz: number; experimental: boolean }>(
      'PUT',
      '/spectate/settings',
      body,
      { ok: 'ok.settings' },
    );
  /**
   * The map of a match: of a stored game (`game`, `run`), else of the game live now – `live`
   * (its number) only keeps the browser from taking the map of an earlier game (decision 365).
   */
  spectateLevel = (id: string, match: string, game?: number, run?: number, live?: number) =>
    this.call<LevelPreview>(
      'GET',
      `/tournaments/${id}/spectate/level?match=${encodeURIComponent(match)}${game !== undefined ? `&game=${game}&run=${run ?? 0}` : live !== undefined ? `&live=${live}` : ''}`,
      undefined,
      { quiet: true, background: true },
    );
  spectateLooks = (id: string) =>
    this.call<{
      team: boolean;
      bots: { name: string; cls: string; skin: string; face: string }[];
      monsters?: MonsterLook[];
    }>('GET', `/tournaments/${id}/spectate/looks`, undefined, { quiet: true, background: true });
  spectateTracks = (id: string, match: string) =>
    this.call<{ game: number; run: number }[]>(
      'GET',
      `/tournaments/${id}/matches/${encodeURIComponent(match)}/tracks`,
      undefined,
      { quiet: true, background: true },
    );
  /** What the page saw of a live map (decision 350); also while the page closes. */
  spectateDiag = (id: string, report: LiveDiagReport) =>
    void fetch(`/api/tournaments/${encodeURIComponent(id)}/spectate/diag`, {
      method: 'POST',
      keepalive: true,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', 'x-tourney': '1' },
      body: JSON.stringify(report),
    }).catch(() => undefined);
  spectateDiagList = () =>
    this.call<{ tournamentId: string; file: string; at: number; size: number }[]>(
      'GET',
      '/spectate/diag',
      undefined,
      { quiet: true, background: true },
    );
  spectateTrack = (id: string, match: string, game: number, run: number) =>
    this.call<StoredTrack>(
      'GET',
      `/tournaments/${id}/matches/${encodeURIComponent(match)}/tracks/${game}/${run}`,
      undefined,
      { quiet: true, background: true },
    );
  setUdtSettings = (body: Partial<WebsiteSettings['udt']>) =>
    this.call<WebsiteSettings>('PUT', '/settings/udt', body, { ok: 'ok.settings' });

  // --- Unreal Dream Team
  /** The team view; a talent's hidden trait that came free shows as a toast (decision 268). */
  udt = async () => {
    const v = await this.call<UdtView>('GET', '/udt');
    for (const a of v.anlagen ?? [])
      this.toasts.success(
        this.i18n.t(a.scrap ? 'udt.anlage.scrap' : 'udt.anlage.free', {
          trait: this.i18n.t(`udt.trait.${a.code}`),
        }),
      );
    return v;
  };
  udtHub = () => this.call<UdtHub>('GET', '/udt/hub');
  search = (q: string) =>
    this.call<SearchResult>('GET', `/search?q=${encodeURIComponent(q)}`, undefined, {
      quiet: true,
      background: true,
    });
  udtCreateTeam = (body: unknown) =>
    this.call<UdtView>('POST', '/udt/team', body, { ok: 'ok.udt.team' });
  udtLineup = (body: {
    dm?: (string | null)[];
    mh?: (string | null)[];
    bench?: (string | null)[];
  }) => this.call<UdtRosterBot[]>('PUT', '/udt/lineup', body);
  udtMarket = () => this.call<UdtMarket>('GET', '/udt/market');
  udtBuy = (botId: string) =>
    this.call<UdtMarket>('POST', '/udt/market/buy', { botId }, { ok: 'ok.udt.bought' });
  /** Loans an offer for the market's loan days (decision 270). */
  udtLoan = (botId: string) =>
    this.call<UdtMarket>('POST', '/udt/market/loan', { botId }, { ok: 'ok.udt.loan' });
  udtSell = (botId: string) =>
    this.call<UdtView>('POST', `/udt/roster/${encodeURIComponent(botId)}/sell`, undefined, {
      ok: 'ok.udt.sold',
    });
  udtEvents = () => this.call<UdtEvent[]>('GET', '/udt/events');
  udtEnter = (id: string) =>
    this.call<UdtEvent[]>('POST', `/udt/events/${encodeURIComponent(id)}/enter`, undefined, {
      ok: 'ok.udt.entered',
    });
  /** Bots picked for a cup or challenge (decision 383); empty: the lineup plays. */
  udtPicks = (kind: 'cup' | 'challenge', id: string, bots: string[]) =>
    this.call<{ picks: string[] | null }>(
      'PUT',
      `/udt/picks/${kind}/${encodeURIComponent(id)}`,
      { bots },
      { ok: bots.length ? 'ok.udt.picks' : 'ok.udt.picksLineup' },
    );
  udtLeave = (id: string) =>
    this.call<UdtEvent[]>('DELETE', `/udt/events/${encodeURIComponent(id)}/enter`, undefined, {
      ok: 'ok.udt.left',
    });
  udtPacks = () => this.call<UdtPacks>('GET', '/udt/packs');
  udtOpen = (box: UdtBox, ten: boolean) =>
    this.call<UdtPull>('POST', '/udt/packs/open', { box, ten });
  udtCraft = (code: string) =>
    this.call<UdtPacks>('POST', '/udt/packs/craft', { code }, { ok: 'ok.udt.crafted' });
  udtAssign = (cardId: string, botId: string, weapon?: string) =>
    this.call<UdtView>(
      'POST',
      `/udt/traits/${encodeURIComponent(cardId)}/assign`,
      {
        botId,
        ...(weapon ? { weapon } : {}),
      },
      { ok: 'ok.udt.traitOn' },
    );
  udtUnassign = (cardId: string) =>
    this.call<UdtView>('DELETE', `/udt/traits/${encodeURIComponent(cardId)}/assign`, undefined, {
      ok: 'ok.udt.traitOff',
    });
  udtWorkshop = (cardId: string, kind: 'reroll' | 'upgrade') =>
    this.call<UdtWorkshopResult>('POST', `/udt/traits/${encodeURIComponent(cardId)}/workshop`, {
      kind,
    });
  udtScrap = (cardId: string) =>
    this.call<UdtPacks>('DELETE', `/udt/traits/${encodeURIComponent(cardId)}`, undefined, {
      ok: 'ok.udt.scrapped',
    });
  feedbackSurvey = () =>
    this.call<SurveyView>('GET', '/feedback/survey', undefined, { quiet: true });
  answerSurvey = (body: {
    answers: Record<string, number | string>;
    texts: Record<string, string>;
  }) => this.call<SurveyView>('POST', '/feedback/survey', body, { ok: 'ok.survey' });
  sendFeedback = (body: { area: string; text: string }) =>
    this.call<{ ok: true }>('POST', '/feedback/notes', body, { ok: 'ok.feedback' });
  feedbackAdmin = () => this.call<FeedbackAdmin>('GET', '/feedback/admin');
  setSurvey = (open: boolean) =>
    this.call<FeedbackAdmin>(
      'PUT',
      '/feedback/survey',
      { open },
      { ok: open ? 'ok.surveyOpen' : 'ok.surveyClosed' },
    );
  feedbackExport = (season?: number) =>
    this.call<FeedbackExport>('GET', `/feedback/export${season ? `?season=${season}` : ''}`);
  udtTraitReport = (season?: number) =>
    this.call<TraitReport>('GET', `/udt/traits/report${season ? `?season=${season}` : ''}`);
  udtScrapBlueprint = (id: string) =>
    this.call<UdtPacks>('DELETE', `/udt/blueprints/${encodeURIComponent(id)}`, undefined, {
      ok: 'ok.udt.bpScrapped',
    });
  udtTrades = (quiet = false) => this.call<UdtTrades>('GET', '/udt/trades', undefined, { quiet });
  udtPartners = () => this.call<UdtPartner[]>('GET', '/udt/trades/partners');
  udtTradePreview = (body: UdtTradeOffer) =>
    this.call<UdtTradePreview>('POST', '/udt/trades/preview', body, { quiet: true, read: true });
  udtPropose = (body: UdtTradeOffer) =>
    this.call<UdtTrades>('POST', '/udt/trades', body, { ok: 'ok.udt.tradeSent' });
  udtAccept = (id: string) =>
    this.call<UdtTrades>('POST', `/udt/trades/${encodeURIComponent(id)}/accept`, undefined, {
      ok: 'ok.udt.tradeAccepted',
    });
  udtDecline = (id: string) =>
    this.call<UdtTrades>('POST', `/udt/trades/${encodeURIComponent(id)}/decline`, undefined, {
      ok: 'ok.udt.tradeDeclined',
    });
  udtWithdrawTrade = (id: string) =>
    this.call<UdtTrades>('DELETE', `/udt/trades/${encodeURIComponent(id)}`, undefined, {
      ok: 'ok.udt.tradeWithdrawn',
    });
  // Neuro Brawl (decision 398)
  udtBrawl = (quiet = false) => this.call<UdtBrawlView>('GET', '/udt/brawl', undefined, { quiet });
  udtBrawlEnter = (botId: string | null) =>
    this.call<UdtBrawlView>('POST', '/udt/brawl/enter', { botId }, { ok: 'ok.udt.brawlIn' });
  udtBrawlLeave = () =>
    this.call<UdtBrawlView>('POST', '/udt/brawl/leave', undefined, { ok: 'ok.udt.brawlOut' });
  udtBrawlAuto = (auto: boolean, botId: string | null) =>
    this.call<UdtBrawlView>('PUT', '/udt/brawl/auto', { auto, botId });
  udtBrawlAdmin = () =>
    this.call<BrawlAdmin>('GET', '/udt/brawl/admin', undefined, { quiet: true });
  udtBrawlStart = (minutes: number) =>
    this.call<unknown>(
      'POST',
      '/udt/brawl/admin/start',
      { minutes },
      { ok: 'ok.udt.brawlStarted' },
    );
  // Challenges (decisions 334-337)
  udtChallenges = (quiet = false) =>
    this.call<UdtChallenges>('GET', '/udt/challenges', undefined, { quiet });
  udtChallengeCount = () =>
    this.call<{ incoming: number }>('GET', '/udt/challenges/count', undefined, { quiet: true });
  udtChallengeSlots = (q: { mode: string; bestOf: number; opponent?: string | null }) =>
    this.call<UdtChallengeSlots>(
      'GET',
      `/udt/challenges/slots?mode=${q.mode}&bestOf=${q.bestOf}&days=14${q.opponent ? `&opponent=${encodeURIComponent(q.opponent)}` : ''}`,
      undefined,
      { quiet: true },
    );
  udtChallengeOpponents = (mode: string, teamSize: number) =>
    this.call<UdtChallengeOpponents>(
      'GET',
      `/udt/challenges/opponents?mode=${mode}&teamSize=${teamSize}`,
      undefined,
      { quiet: true },
    );
  udtChallenge = (body: UdtChallengeBody) =>
    this.call<UdtChallenges & { id: string }>('POST', '/udt/challenges', body, {
      ok: 'ok.udt.challengeSent',
    });
  udtChallengeCounter = (id: string, body: UdtChallengeBody) =>
    this.call<UdtChallenges & { id: string }>(
      'POST',
      `/udt/challenges/${encodeURIComponent(id)}/counter`,
      body,
      { ok: 'ok.udt.challengeCounter' },
    );
  udtChallengeAccept = (id: string) =>
    this.call<UdtChallenges>(
      'POST',
      `/udt/challenges/${encodeURIComponent(id)}/accept`,
      undefined,
      {
        ok: 'ok.udt.challengeAccepted',
      },
    );
  udtChallengeDecline = (id: string) =>
    this.call<UdtChallenges>(
      'POST',
      `/udt/challenges/${encodeURIComponent(id)}/decline`,
      undefined,
      { ok: 'ok.udt.challengeDeclined' },
    );
  udtChallengeWithdraw = (id: string) =>
    this.call<UdtChallenges>('DELETE', `/udt/challenges/${encodeURIComponent(id)}`, undefined, {
      ok: 'ok.udt.challengeWithdrawn',
    });
  udtChallengeRecord = () => this.call<UdtChallengeRecord>('GET', '/udt/challenges/record');
  udtChallengeEvenings = (quiet = false) =>
    this.call<UdtChallengeEvenings>('GET', '/udt/challenges/evenings', undefined, { quiet });
  udtRivalry = (userId: string) =>
    this.call<UdtRivalry>('GET', `/udt/rivalry/${encodeURIComponent(userId)}`, undefined, {
      quiet: true,
    });
  udtChallengeRematch = (id: string, at: string) =>
    this.call<UdtChallenges & { id: string }>(
      'POST',
      `/udt/challenges/${encodeURIComponent(id)}/rematch`,
      { at },
      { ok: 'ok.udt.challengeSent' },
    );
  udtAcademy = () => this.call<UdtAcademy>('GET', '/udt/academy');
  udtScout = () =>
    this.call<UdtAcademy>('POST', '/udt/academy/scout', undefined, { ok: 'ok.udt.scouted' });
  udtSign = (pick: number, name: string) =>
    this.call<UdtAcademy>('POST', '/udt/academy/sign', { pick, name }, { ok: 'ok.udt.signed' });
  udtApprentice = (mentorId: string, apprenticeId: string) =>
    this.call<UdtAcademy>(
      'POST',
      '/udt/academy/mentor',
      { mentorId, apprenticeId },
      { ok: 'ok.udt.apprentice' },
    );
  udtBuild = (body: {
    blueprintId: string;
    name: string;
    skill: number;
    traits: { accuracy: number; alertness: number; strafing: number };
    botClass?: string;
    look?: UdtBotLookBody;
  }) => this.call<UdtAcademy>('POST', '/udt/academy/build', body, { ok: 'ok.udt.built' });
  udtLooks = () => this.call<UdtLooks>('GET', '/udt/looks');
  udtMhFocus = (botId: string, focus: number) =>
    this.call<UdtView>(
      'PUT',
      `/udt/roster/${encodeURIComponent(botId)}/mh-focus`,
      { focus },
      { ok: 'ok.udt.mhFocus' },
    );
  udtAutoEnter = (on: boolean) =>
    this.call<{ team: UdtTeam; entered: number; events: UdtEvent[] }>(
      'PUT',
      '/udt/auto-enter',
      { on },
      { ok: on ? 'ok.udt.autoOn' : 'ok.udt.autoOff', okParams: (r) => ({ n: r.entered }) },
    );
  udtCamp = (botId: string) =>
    this.call<UdtView>(
      'POST',
      `/udt/roster/${encodeURIComponent(botId)}/camp`,
      {},
      { ok: 'ok.udt.camp' },
    );
  udtRest = (botId: string, points: number) =>
    this.call<UdtView>(
      'POST',
      `/udt/roster/${encodeURIComponent(botId)}/rest`,
      { points },
      { ok: 'ok.udt.rested' },
    );
  /** Stamina (decisions 371, 372); `bot`: only that bot's log. */
  udtStamina = (bot?: string) =>
    this.call<UdtStaminaView>(
      'GET',
      `/udt/stamina${bot ? `?bot=${encodeURIComponent(bot)}` : ''}`,
      undefined,
      { quiet: true, background: true },
    );
  /** `ok`: the toast (null: none, e.g. a changed target). */
  udtAutoRest = (body: AutoRest, ok: string | null) =>
    this.call<UdtStaminaView>('PUT', '/udt/stamina/auto', body, ok ? { ok } : {});
  udtRestTired = (target: number) =>
    this.call<UdtStaminaView>(
      'POST',
      '/udt/stamina/rest-tired',
      { target },
      {
        ok: 'ok.udt.restedAll',
      },
    );
  udtEditBot = (botId: string, body: UdtBotLookBody) =>
    this.call<LibraryBot>('PUT', `/udt/bots/${encodeURIComponent(botId)}`, body, {
      ok: 'ok.udt.botSaved',
    });
  udtRenameBot = (botId: string, name: string) =>
    this.call<LibraryBot>(
      'POST',
      `/udt/bots/${encodeURIComponent(botId)}/rename`,
      { name },
      { ok: 'ok.udt.renamed', okParams: { name } },
    );
  udtSquads = () => this.call<UdtSquadRow[]>('GET', '/udt/squads');
  udtSquad = (userId: string) =>
    this.call<UdtSquad>('GET', `/udt/teams/${encodeURIComponent(userId)}`);
  udtDevelop = (botId: string, stat: 'accuracy' | 'alertness' | 'strafing' | 'skill') =>
    this.call<UdtView>(
      'POST',
      `/udt/roster/${encodeURIComponent(botId)}/develop`,
      { stat },
      { ok: 'ok.udt.developed' },
    );
  udtBreakthrough = (botId: string) =>
    this.call<UdtView>('POST', `/udt/roster/${encodeURIComponent(botId)}/breakthrough`, undefined, {
      ok: 'ok.udt.breakthrough',
    });
  /** Prestige (decision 262): a free point on a stat, a bought point, reset, ascension, star. */
  udtPrestige = (botId: string, stat: string) =>
    this.call<UdtView>('POST', `/udt/roster/${encodeURIComponent(botId)}/prestige`, { stat });
  udtPrestigeBuy = (botId: string) =>
    this.call<UdtView>('POST', `/udt/roster/${encodeURIComponent(botId)}/prestige/buy`, undefined, {
      ok: 'ok.udt.prestigeBuy',
    });
  udtPrestigeReset = (botId: string) =>
    this.call<UdtView>(
      'POST',
      `/udt/roster/${encodeURIComponent(botId)}/prestige/reset`,
      undefined,
      { ok: 'ok.udt.prestigeReset' },
    );
  udtAscend = (botId: string) =>
    this.call<UdtView>('POST', `/udt/roster/${encodeURIComponent(botId)}/ascend`, undefined, {
      ok: 'ok.udt.ascend',
    });
  udtStar = (botId: string) =>
    this.call<UdtView>('POST', `/udt/roster/${encodeURIComponent(botId)}/star`, undefined, {
      ok: 'ok.udt.star',
    });
  /** A club upgrade for the season (decision 264). */
  udtClub = (kind: string) =>
    this.call<UdtView>('POST', `/udt/club/${encodeURIComponent(kind)}`, undefined, {
      ok: 'ok.udt.club',
    });
  /** The crest of the trophy room (decision 266). */
  udtCrest = (crest: UdtCrest) => this.call<UdtView>('PUT', '/udt/club/crest', crest);
  udtTrophies = () => this.call<UdtTrophies>('GET', '/udt/trophies');
  /** The analysis room before the next league game (quiet: without the room it is refused). */
  /** The analysis room in a cup (decision 385). */
  udtCupAnalysis = (id: string) =>
    this.call<UdtCupAnalysis>('GET', `/udt/events/${encodeURIComponent(id)}/analysis`, undefined, {
      quiet: true,
      background: true,
    });
  udtLeagueAnalysis = () =>
    this.call<UdtAnalysis>('GET', '/udt/league/analysis', undefined, { quiet: true });
  udtGraduation = () => this.call<UdtGraduation>('GET', '/udt/graduation');
  /** The league (quiet: the page's refresh while games run). */
  udtLeague = (season?: number, quiet = false) =>
    this.call<LeagueView>('GET', `/udt/league${season ? `?season=${season}` : ''}`, undefined, {
      quiet,
    });
  udtLeagueHistory = () => this.call<LeagueHistorySeason[]>('GET', '/udt/league/history');
  udtLeagueMap = (fixtureId: string, map: string) =>
    this.call<LeagueView>(
      'PUT',
      `/udt/league/fixtures/${encodeURIComponent(fixtureId)}/map`,
      { map },
      { ok: 'ok.league.map' },
    );
  /** The calendar of [from, to] (default: a week back, six weeks on; decision 231). */
  calendar = (from?: string, to?: string) =>
    this.call<CalendarView>('GET', `/calendar${from && to ? `?from=${from}&to=${to}` : ''}`);
  udtLeagueAdmin = () => this.call<LeagueAdmin>('GET', '/udt/league/admin');
  /** The admin tab "Challenges" (decision 339). */
  udtChallengeAdmin = () => this.call<ChallengeAdmin>('GET', '/udt/challenges/admin');
  udtLeagueEstimate = (q: Record<string, string | number>) =>
    this.call<LeagueEstimate>(
      'GET',
      `/udt/league/estimate?${new URLSearchParams(Object.entries(q).map(([k, v]) => [k, String(v)]))}`,
      undefined,
      { quiet: true, background: true },
    );
  udtLeagueTest = (body: Record<string, unknown>) =>
    this.call<LeagueAdmin>('POST', '/udt/league/test', body, { ok: 'ok.league.test' });
  /** A regular league in the running season, started now (decision 230). */
  udtLeagueStart = (body: Record<string, unknown>) =>
    this.call<LeagueAdmin>('POST', '/udt/league/start', body, { ok: 'ok.league.start' });
  /** The plan of a league started on `startDate` (null: it does not fit). */
  udtLeagueFit = (startDate: string) =>
    this.call<{ plan: LeaguePlanSummary | null }>(
      'GET',
      `/udt/league/fit?startDate=${encodeURIComponent(startDate)}`,
      undefined,
      { quiet: true, read: true },
    );
  udtLeagueTestAbort = () =>
    this.call<LeagueAdmin>('DELETE', '/udt/league/test', undefined, { ok: 'ok.league.abort' });
  /** The keeper choice (quiet: a page without a season shows nothing). */
  udtKeepers = () => this.call<UdtKeepers>('GET', '/udt/keepers', undefined, { quiet: true });
  udtSetKeepers = (botIds: string[]) =>
    this.call<UdtKeepers>('PUT', '/udt/keepers', { botIds }, { ok: 'ok.udt.keepers' });
  udtNominate = (botId: string) =>
    this.call<UdtGraduation>('POST', `/udt/graduation/${encodeURIComponent(botId)}`, undefined, {
      ok: 'ok.udt.nominated',
    });
  udtUnnominate = (botId: string) =>
    this.call<UdtGraduation>('DELETE', `/udt/graduation/${encodeURIComponent(botId)}`, undefined, {
      ok: 'ok.udt.unnominated',
    });
  udtNominations = () => this.call<UdtYearbookEntry[]>('GET', '/udt/nominations');
  udtApprove = (botId: string, name?: string) =>
    this.call<UdtYearbookEntry[]>(
      'POST',
      `/udt/nominations/${encodeURIComponent(botId)}/approve`,
      name ? { name } : {},
      { ok: 'ok.udt.approved' },
    );
  udtReject = (botId: string) =>
    this.call<UdtYearbookEntry[]>(
      'POST',
      `/udt/nominations/${encodeURIComponent(botId)}/reject`,
      undefined,
      { ok: 'ok.udt.rejected' },
    );
  udtYearbook = (season?: number) =>
    this.call<UdtYearbook>('GET', `/udt/yearbook${season ? `?season=${season}` : ''}`);
  udtBreeders = () => this.call<UdtBreeder[]>('GET', '/udt/breeders');
  udtBot = (botId: string) =>
    this.call<UdtBotPage>('GET', `/udt/bots/${encodeURIComponent(botId)}`);
  /** The same pages for the hover cards (decision 318): no toast, no loading bar. */
  udtBotPeek = (botId: string) =>
    this.call<UdtBotPage>('GET', `/udt/bots/${encodeURIComponent(botId)}`, undefined, {
      quiet: true,
      background: true,
    });
  udtSquadPeek = (userId: string) =>
    this.call<UdtSquad>('GET', `/udt/teams/${encodeURIComponent(userId)}`, undefined, {
      quiet: true,
      background: true,
    });
  udtCareer = (botId: string, quiet = false) =>
    this.call<UdtCareer | null>('GET', `/udt/career/${encodeURIComponent(botId)}`, undefined, {
      quiet,
    });
  udtHall = () => this.call<UdtHall>('GET', '/udt/hall');
  udtRetire = (botId: string) =>
    this.call<UdtHallEntry[]>(
      'POST',
      `/udt/career/${encodeURIComponent(botId)}/retire`,
      undefined,
      { ok: 'ok.udt.retired' },
    );
  udtTable = () => this.call<UdtTableRow[]>('GET', '/udt/table');
  udtLedger = () => this.call<UdtLedgerEntry[]>('GET', '/udt/ledger');
  udtTest = (quiet = false) => this.call<UdtTestState>('GET', '/udt/test', undefined, { quiet });
  udtTestDo = (what: string, body?: unknown) =>
    this.call<unknown>('POST', `/udt/test/${what}`, body ?? {});

  setBotAiSettings = (body: Partial<WebsiteSettings['botAi']>) =>
    this.call<WebsiteSettings>('PUT', '/settings/bot-ai', body, { ok: 'ok.settings' });
  setBettingSettings = (body: Partial<WebsiteSettings['betting']>) =>
    this.call<WebsiteSettings>('PUT', '/settings/betting', body, { ok: 'ok.settings' });

  tournamentBets = (id: string, quiet = false) =>
    this.call<TournamentBets>('GET', `/bets/tournaments/${id}`, undefined, { quiet });
  placeBet = (id: string, matchId: string, pick: string, amount: number) =>
    this.call<TournamentBets>(
      'PUT',
      `/bets/tournaments/${id}/${matchId}`,
      { pick, amount },
      { ok: 'ok.bet.placed' },
    );
  withdrawBet = (id: string, matchId: string) =>
    this.call<TournamentBets>('DELETE', `/bets/tournaments/${id}/${matchId}`, undefined, {
      ok: 'ok.bet.withdrawn',
    });
  betBoard = (season?: number) =>
    this.call<BetBoard>('GET', `/bets/leaderboard${season ? `?season=${season}` : ''}`);
  betRecords = (season?: number) =>
    this.call<{ season: number | null; records: BetRecordView[]; botRecords: BetRecordView[] }>(
      'GET',
      `/bets/records${season ? `?season=${season}` : ''}`,
    );
  botBets = (botId: string, season?: number, quiet = false) =>
    this.call<UserBets>(
      'GET',
      `/bets/bots/${encodeURIComponent(botId)}${season ? `?season=${season}` : ''}`,
      undefined,
      { quiet },
    );
  userBets = (userId: string, season?: number, quiet = false) =>
    this.call<UserBets>(
      'GET',
      `/bets/users/${encodeURIComponent(userId)}${season ? `?season=${season}` : ''}`,
      undefined,
      { quiet },
    );

  setTeamNames = (names: string[]) =>
    this.call<WebsiteSettings>('PUT', '/settings/team-names', { names }, { ok: 'ok.settings' });

  bots = () => this.call<{ bots: LibraryBot[]; clans: BotClan[] }>('GET', '/bots');
  botAssets = () => this.call<BotAssets>('GET', '/bots/assets');
  /** 3D look preview (decision 176): decoration, so quiet and in the background. */
  lookPreview = (cls: string, skin: string, face: string, team: number | null) =>
    this.call<LookPreview>(
      'GET',
      `/looks/preview?${new URLSearchParams({ cls, skin, face, ...(team !== null ? { team: String(team) } : {}) })}`,
      undefined,
      { quiet: true, background: true },
    );
  lookMesh = (cls: string, stamp: string, anim: 'idle' | 'run' = 'idle') =>
    this.call<MeshPreview>(
      'GET',
      `/looks/mesh?${new URLSearchParams({ cls, v: stamp, ...(anim === 'run' ? { anim } : {}) })}`,
      undefined,
      { quiet: true, background: true },
    );
  /** Live map (decisions 353, 354): a mesh by its name (weapons in the hand, monsters). */
  namedMesh = (mesh: string, anim: 'idle' | 'run' | 'fire' = 'idle') =>
    this.call<MeshPreview>(
      'GET',
      `/looks/mesh?${new URLSearchParams({ mesh, ...(anim !== 'idle' ? { anim } : {}) })}`,
      undefined,
      { quiet: true, background: true },
    );
  botProfile = (id: string, quiet = false) =>
    this.call<BotProfile>('GET', `/bots/${encodeURIComponent(id)}`, undefined, { quiet });
  createBot = (body: unknown) =>
    this.call<LibraryBot>('POST', '/bots', body, { ok: 'ok.bot.created' });
  updateBot = (id: string, body: unknown) =>
    this.call<LibraryBot>('PATCH', `/bots/${id}`, body, { ok: 'ok.saved' });
  deleteBot = (id: string) =>
    this.call<void>('DELETE', `/bots/${id}`, undefined, { ok: 'ok.bot.deleted' });
  randomBots = (body: { count: number; clanId?: string; skill?: number }) =>
    this.call<LibraryBot[]>('POST', '/bots-random', body, {
      ok: 'ok.bot.random',
      okParams: (r) => ({ n: r.length }),
    });
  importBots = (agentId: string, profileId?: string) =>
    this.call<{ created: LibraryBot[]; skipped: string[] }>(
      'POST',
      '/bots-import',
      {
        agentId,
        ...(profileId ? { profileId } : {}),
      },
      { ok: 'ok.bot.imported', okParams: (r) => ({ n: r.created.length }) },
    );
  createClan = (body: unknown) =>
    this.call<BotClan>('POST', '/bot-clans', body, { ok: 'ok.clan.created' });
  updateClan = (id: string, body: unknown) =>
    this.call<BotClan>('PATCH', `/bot-clans/${id}`, body, { ok: 'ok.saved' });
  deleteClan = (id: string) =>
    this.call<void>('DELETE', `/bot-clans/${id}`, undefined, { ok: 'ok.clan.deleted' });

  /** Deletes all tournaments, statistics and seasons (the word RESET must be typed). */
  resetAll = (confirm: string) =>
    this.call<{ tournaments: number; seasons: number }>(
      'POST',
      '/settings/reset',
      { confirm },
      { ok: 'ok.reset' },
    );
  seasons = () => this.call<SeasonsOverview>('GET', '/seasons');
  createSeason = (startDate: string, endDate: string) =>
    this.call<Season>('POST', '/seasons', { startDate, endDate }, { ok: 'ok.season.created' });
  updateSeason = (n: number, body: { startDate?: string; endDate?: string }) =>
    this.call<Season>('PATCH', `/seasons/${n}`, body, { ok: 'ok.saved' });
  endSeason = (n: number) =>
    this.call<Season>('POST', `/seasons/${n}/end`, undefined, { ok: 'ok.season.ended' });
  deleteSeason = (n: number) =>
    this.call<void>('DELETE', `/seasons/${n}`, undefined, { ok: 'ok.season.deleted' });

  /** The tournaments not finished or aborted (the overview). */
  tournaments = () => this.call<TournamentSummary[]>('GET', '/tournaments?scope=active');
  /** Finished and aborted tournaments, newest first, in pages (`before`: the last `next`). */
  archive = (f: TournamentFilter, limit = 20, before?: string | null) => {
    const q = new URLSearchParams({ scope: 'done', limit: String(limit) });
    for (const [k, v] of Object.entries(f)) if (v !== undefined && v !== '') q.set(k, String(v));
    if (before) q.set('before', before);
    return this.call<TournamentArchive>('GET', `/tournaments?${q.toString()}`);
  };
  seriesOverview = () => this.call<SeriesOverview[]>('GET', '/series/overview');
  tournament = (id: string) => this.call<TournamentDetail>('GET', `/tournaments/${id}`);
  /** `matchId`: of that match (parallel matches, decision 291), else of the latest. */
  killFeed = (id: string, matchId?: string) =>
    this.call<KillFeedEntry[]>('GET', `/tournaments/${id}/feed${matchQuery(matchId)}`);
  /** Live state of the game in progress (decoration of the match page: quiet). */
  liveState = (id: string, matchId?: string) =>
    this.call<LiveSnapshot>(
      'GET',
      `/tournaments/${id}/live-state${matchQuery(matchId)}`,
      undefined,
      {
        quiet: true,
        background: true,
      },
    );
  matchReplays = (id: string, matchId: string) =>
    this.call<ReplayView[]>(
      'GET',
      `/tournaments/${id}/matches/${encodeURIComponent(matchId)}/replays`,
      undefined,
      { quiet: true },
    );
  /** Decoration only (names in the looks of their owners): never an error toast. */
  looks = () =>
    this.call<{ userId: string; name: string; look: LookView }[]>('GET', '/shop/looks', undefined, {
      quiet: true,
      background: true,
    });
  shop = () => this.call<ShopView>('GET', '/shop');
  buy = (item: string, dedication?: Pick<ShopDedication, 'kill' | 'death'>) =>
    this.call<ShopView>(
      'POST',
      '/shop/buy',
      { item, ...(dedication ? { dedication } : {}) },
      { ok: 'ok.shop.bought' },
    );
  wear = (slot: string, item: string | null) =>
    this.call<ShopView>('PUT', '/shop/look', { slot, item }, { ok: 'ok.shop.look' });
  setDedication = (d: Pick<ShopDedication, 'kill' | 'death'>) =>
    this.call<ShopView>('PUT', '/shop/dedication', d, { ok: 'ok.saved' });
  shopAdmin = () =>
    this.call<{ catalog: ShopItem[]; log: ShopPurchaseView[] }>('GET', '/shop/admin');
  reviewDedication = (id: string, approve: boolean) =>
    this.call<ShopPurchaseView[]>(
      'POST',
      `/shop/admin/dedications/${id}`,
      { approve },
      { ok: approve ? 'ok.shop.approved' : 'ok.shop.rejected' },
    );
  setShopSettings = (body: Partial<ShopSettings>) =>
    this.call<WebsiteSettings>('PUT', '/settings/shop', body, { ok: 'ok.settings' });
  series = () => this.call<SeriesView[]>('GET', '/series');
  createSeries = (body: SeriesFields & { fromTournament?: string; template?: unknown }) =>
    this.call<SeriesView>('POST', '/series', body, { ok: 'ok.series.created' });
  updateSeries = (
    id: string,
    body: Partial<SeriesFields> & { active?: boolean; template?: unknown },
  ) => this.call<SeriesView>('PATCH', `/series/${id}`, body, { ok: 'ok.saved' });
  previewSeries = (body: unknown) =>
    this.call<SeriesPreview>('POST', '/series/preview', body, { quiet: true, read: true });
  runSeries = (id: string) =>
    this.call<SeriesView>('POST', `/series/${id}/run`, undefined, { ok: 'ok.series.run' });
  deleteSeries = (id: string) =>
    this.call<void>('DELETE', `/series/${id}`, undefined, { ok: 'ok.series.deleted' });
  /** The resource plan (decision 408). */
  plan = (week?: string) => this.call<PlanView>('GET', `/admin/plan${week ? `?week=${week}` : ''}`);
  planDurations = (range: PlanDurations['range']) =>
    this.call<PlanDurations>('GET', `/admin/plan/durations?range=${range}`, undefined, {
      background: true,
    });
  /** Measured game per mode and runs per series (the tournament form's estimate, decision 410). */
  planPace = () =>
    this.call<PlanPace>('GET', '/admin/plan/pace', undefined, { quiet: true, background: true });
  planFit = (body: {
    days: number[];
    times: string[];
    everyWeeks: number;
    agentId: string | null;
    minutes: number;
    extra: number;
  }) => this.call<PlanFit>('POST', '/admin/plan/fit', body, { quiet: true, read: true });
  /** The admin's own presets of the tournament form (decision 325). */
  presets = () =>
    this.call<TournamentPreset[]>('GET', '/tournament-presets', undefined, { quiet: true });
  savePreset = (name: string, body: TournamentPresetBody, replace = false) =>
    this.call<TournamentPreset[]>(
      'POST',
      '/tournament-presets',
      { name, body, ...(replace ? { replace } : {}) },
      { ok: 'ok.preset.saved' },
    );
  deletePreset = (id: string) =>
    this.call<void>('DELETE', `/tournament-presets/${encodeURIComponent(id)}`, undefined, {
      ok: 'ok.preset.deleted',
    });
  createTournament = (body: unknown) =>
    this.call<TournamentDetail>('POST', '/tournaments', body, { ok: 'ok.tournament.created' });
  updateTournament = (id: string, body: unknown) =>
    this.call<TournamentDetail>('PATCH', `/tournaments/${id}`, body, { ok: 'ok.saved' });
  deleteTournament = (id: string) =>
    this.call<void>('DELETE', `/tournaments/${id}`, undefined, { ok: 'ok.tournament.deleted' });
  events = (id: string) => this.call<TournamentEventView[]>('GET', `/tournaments/${id}/events`);
  register = (id: string) =>
    this.call<void>('POST', `/tournaments/${id}/registration`, undefined, { ok: 'ok.registered' });
  unregister = (id: string) =>
    this.call<void>('DELETE', `/tournaments/${id}/registration`, undefined, {
      ok: 'ok.unregistered',
    });
  kick = (id: string, userId: string) =>
    this.call<void>('DELETE', `/tournaments/${id}/registrations/${userId}`, undefined, {
      ok: 'ok.kicked',
    });
  createTeam = (id: string, name: string, tag: string | null) =>
    this.call<TournamentDetail>(
      'POST',
      `/tournaments/${id}/teams`,
      { name, tag },
      { ok: 'ok.team.created' },
    );
  invitePreview = (id: string, code: string) =>
    this.call<InvitePreview>('GET', `/tournaments/${id}/teams/invite/${encodeURIComponent(code)}`);
  joinTeam = (id: string, code: string) =>
    this.call<TournamentDetail>(
      'POST',
      `/tournaments/${id}/teams/join`,
      { code },
      { ok: 'ok.team.joined' },
    );
  updateTeam = (id: string, teamId: string, body: unknown) =>
    this.call<TournamentDetail>('PATCH', `/tournaments/${id}/teams/${teamId}`, body, {
      ok: 'ok.saved',
    });
  deleteTeam = (id: string, teamId: string) =>
    this.call<void>('DELETE', `/tournaments/${id}/teams/${teamId}`, undefined, {
      ok: 'ok.team.deleted',
    });
  newInvite = (id: string, teamId: string) =>
    this.call<{ inviteCode: string }>(
      'POST',
      `/tournaments/${id}/teams/${teamId}/invite`,
      undefined,
      { ok: 'ok.team.invite' },
    );
  setLineup = (id: string, teamId: string, starters: string[]) =>
    this.call<void>(
      'PUT',
      `/tournaments/${id}/teams/${teamId}/lineup`,
      { starters },
      { ok: 'ok.team.lineup' },
    );
  removeMember = (id: string, teamId: string, userId: string) =>
    this.call<void>('DELETE', `/tournaments/${id}/teams/${teamId}/members/${userId}`, undefined, {
      ok: 'ok.team.removed',
    });
  moveMember = (id: string, userId: string, teamId: string | null, sub = false) =>
    this.call<void>(
      'PUT',
      `/tournaments/${id}/registrations/${userId}`,
      { teamId, sub },
      { ok: 'ok.moved' },
    );
  buildTeams = (id: string) =>
    this.call<TournamentDetail>('POST', `/tournaments/${id}/teams/build`, undefined, {
      ok: 'ok.team.built',
    });
  watch = (id: string) =>
    this.call<void>('POST', `/tournaments/${id}/watch`, undefined, { ok: 'ok.watch.on' });
  unwatch = (id: string) =>
    this.call<void>('DELETE', `/tournaments/${id}/watch`, undefined, { ok: 'ok.watch.off' });
  seed = (id: string, body: unknown) =>
    this.call<TournamentDetail>('POST', `/tournaments/${id}/seed`, body, { ok: 'ok.seeded' });
  reset = (id: string) =>
    this.call<TournamentDetail>('POST', `/tournaments/${id}/reset`, undefined, {
      ok: 'ok.seedReset',
    });
  run = (id: string) =>
    this.call<void>('POST', `/tournaments/${id}/run`, undefined, { ok: 'ok.run' });
  command = (id: string, body: unknown) =>
    this.call<void>('POST', `/tournaments/${id}/command`, body, { ok: 'ok.command' });
  override = (id: string, matchId: string, winnerId: string) =>
    this.call<void>(
      'POST',
      `/tournaments/${id}/override`,
      { matchId, winnerId },
      { ok: 'ok.override' },
    );

  agents = () => this.call<AgentView[]>('GET', '/agents');
  createAgent = (id: string, name: string) =>
    this.call<{ agent: AgentView; token: string }>(
      'POST',
      '/agents',
      { id, name },
      { ok: 'ok.agent.created' },
    );
  rotateAgentToken = (id: string) =>
    this.call<{ token: string }>('POST', `/agents/${id}/token`, undefined, { ok: 'ok.token' });
  setAgentPool = (id: string, inPool: boolean) =>
    this.call<AgentView>('PATCH', `/agents/${id}`, { inPool }, { ok: 'ok.agent.pool' });
  deleteAgent = (id: string) =>
    this.call<void>('DELETE', `/agents/${id}`, undefined, { ok: 'ok.agent.deleted' });
  rescan = (id: string, profileId: string) =>
    this.call<void>('POST', `/agents/${id}/profiles/${profileId}/rescan`, undefined, {
      ok: 'ok.rescan',
    });
}
