import { inject } from '@angular/core';
import { Router, type ActivatedRouteSnapshot } from '@angular/router';
import type { Routes } from '@angular/router';
import { adminOnly, modOnly, loggedIn } from './core/auth';

export const routes: Routes = [
  { path: 'login', loadComponent: () => import('./pages/login').then((m) => m.LoginPage) },
  // Privacy policy and imprint, readable without login (decision 374).
  {
    path: 'privacy',
    title: 'legal.privacy',
    data: { kind: 'privacy' },
    loadComponent: () => import('./pages/legal').then((m) => m.LegalPage),
  },
  {
    path: 'imprint',
    title: 'legal.imprint',
    data: { kind: 'imprint' },
    loadComponent: () => import('./pages/legal').then((m) => m.LegalPage),
  },
  {
    path: '',
    canActivate: [loggedIn],
    children: [
      {
        path: '',
        title: 'nav.tournaments',
        loadComponent: () => import('./pages/tournament-list').then((m) => m.TournamentListPage),
      },
      {
        path: 'calendar',
        title: 'cal.title',
        loadComponent: () => import('./pages/calendar').then((m) => m.CalendarPage),
      },
      {
        path: 'stats',
        title: 'nav.stats',
        loadComponent: () => import('./pages/stats').then((m) => m.StatsPage),
      },
      // The worlds of the statistics (decision 423); `/stats` opens the one shown last.
      {
        path: 'stats/t',
        title: 'nav.stats',
        data: { world: 't' },
        loadComponent: () => import('./pages/stats').then((m) => m.StatsPage),
      },
      {
        path: 'stats/t/:tab',
        title: 'nav.stats',
        data: { world: 't' },
        loadComponent: () => import('./pages/stats').then((m) => m.StatsPage),
      },
      {
        path: 'stats/dt',
        title: 'nav.stats',
        data: { world: 'dt' },
        loadComponent: () => import('./pages/stats').then((m) => m.StatsPage),
      },
      {
        path: 'stats/dt/:tab',
        title: 'nav.stats',
        data: { world: 'dt' },
        loadComponent: () => import('./pages/stats').then((m) => m.StatsPage),
      },
      {
        path: 'stats/bets',
        title: 'nav.stats',
        data: { world: 'bets' },
        loadComponent: () => import('./pages/stats').then((m) => m.StatsPage),
      },
      {
        path: 'stats/p/:key',
        loadComponent: () => import('./pages/stats-player').then((m) => m.StatsPlayerPage),
      },
      {
        path: 'shop',
        title: 'shop.title',
        loadComponent: () => import('./pages/shop').then((m) => m.ShopPage),
      },
      {
        path: 'udt',
        title: 'udt.title',
        // Old links to a bot of My team (/udt?bot=…) lead there (decision 228).
        canActivate: [
          (route: ActivatedRouteSnapshot) => {
            const bot = route.queryParamMap.get('bot');
            return bot
              ? inject(Router).createUrlTree(['/udt/team'], { queryParams: { bot } })
              : true;
          },
        ],
        loadComponent: () => import('./pages/udt-hub').then((m) => m.UdtHubPage),
      },
      {
        path: 'udt/team',
        title: 'udt.nav.team',
        loadComponent: () => import('./pages/udt-team').then((m) => m.UdtTeamPage),
      },
      {
        path: 'udt/league',
        title: 'udt.nav.league',
        loadComponent: () => import('./pages/udt-league').then((m) => m.UdtLeaguePage),
      },
      // The league has three pages (decision 439): links to the former ones still arrive.
      { path: 'udt/league/day', redirectTo: 'udt/league/games' },
      { path: 'udt/league/plan', redirectTo: 'udt/league/games' },
      { path: 'udt/league/history', redirectTo: 'udt/league' },
      {
        path: 'udt/league/:view',
        title: 'udt.nav.league',
        loadComponent: () => import('./pages/udt-league').then((m) => m.UdtLeaguePage),
      },
      {
        path: 'udt/market',
        title: 'udt.nav.market',
        loadComponent: () => import('./pages/udt-market').then((m) => m.UdtMarketPage),
      },
      {
        path: 'udt/packs',
        title: 'udt.nav.packs',
        loadComponent: () => import('./pages/udt-packs').then((m) => m.UdtPacksPage),
      },
      {
        path: 'udt/challenges/evenings/:day',
        title: 'udt.nav.chEvenings',
        loadComponent: () =>
          import('./pages/udt-challenge-evenings').then((m) => m.UdtChallengeEveningsPage),
      },
      {
        path: 'udt/challenges/evenings',
        title: 'udt.nav.chEvenings',
        loadComponent: () =>
          import('./pages/udt-challenge-evenings').then((m) => m.UdtChallengeEveningsPage),
      },
      {
        path: 'udt/challenges/record',
        title: 'udt.nav.chRecord',
        loadComponent: () =>
          import('./pages/udt-challenge-record').then((m) => m.UdtChallengeRecordPage),
      },
      {
        path: 'udt/challenges',
        title: 'udt.nav.challenges',
        loadComponent: () => import('./pages/udt-challenges').then((m) => m.UdtChallengesPage),
      },
      {
        path: 'udt/trades',
        title: 'udt.nav.trades',
        loadComponent: () => import('./pages/udt-trades').then((m) => m.UdtTradesPage),
      },
      {
        path: 'udt/club',
        title: 'udt.nav.club',
        loadComponent: () => import('./pages/udt-club').then((m) => m.UdtClubPage),
      },
      {
        path: 'udt/finance',
        title: 'udt.nav.finance',
        loadComponent: () => import('./pages/udt-finance').then((m) => m.UdtFinancePage),
      },
      {
        path: 'udt/academy',
        title: 'udt.nav.academy',
        loadComponent: () => import('./pages/udt-academy').then((m) => m.UdtAcademyPage),
      },
      {
        path: 'udt/yearbook',
        title: 'udt.nav.yearbook',
        loadComponent: () => import('./pages/udt-yearbook').then((m) => m.UdtYearbookPage),
      },
      {
        path: 'udt/events',
        title: 'udt.nav.events',
        loadComponent: () => import('./pages/udt-events').then((m) => m.UdtEventsPage),
      },
      {
        path: 'udt/brawl',
        title: 'udt.nav.brawl',
        loadComponent: () => import('./pages/udt-brawl').then((m) => m.UdtBrawlPage),
      },
      {
        path: 'udt/squads',
        title: 'udt.nav.squads',
        loadComponent: () => import('./pages/udt-squads').then((m) => m.UdtSquadsPage),
      },
      {
        path: 'udt/squads/:userId',
        title: 'udt.nav.squads',
        loadComponent: () => import('./pages/udt-squads').then((m) => m.UdtSquadPage),
      },
      {
        path: 'udt/bot/:id',
        title: 'udt.title',
        loadComponent: () => import('./pages/udt-bot').then((m) => m.UdtBotProfilePage),
      },
      {
        path: 'udt/table',
        title: 'udt.nav.table',
        loadComponent: () => import('./pages/udt-events').then((m) => m.UdtTablePage),
      },
      {
        path: 'bots/:id',
        loadComponent: () => import('./pages/bot-profile').then((m) => m.BotProfilePage),
      },
      {
        path: 'profile',
        title: 'profile.title',
        loadComponent: () => import('./pages/profile').then((m) => m.ProfilePage),
      },
      {
        path: 'new',
        title: 'nav.new',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/tournament-form').then((m) => m.TournamentFormPage),
      },
      {
        path: 't/:id',
        loadComponent: () => import('./pages/tournament-page').then((m) => m.TournamentPage),
      },
      {
        path: 't/:id/m/:matchId',
        loadComponent: () => import('./pages/match-page').then((m) => m.MatchPage),
      },
      {
        path: 't/:id/edit',
        title: 'form.editTitle',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/tournament-form').then((m) => m.TournamentFormPage),
      },
      {
        path: 'admin',
        title: 'adm.title',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/admin-home').then((m) => m.AdminHomePage),
      },
      {
        path: 'admin/agents',
        title: 'nav.agents',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/agents').then((m) => m.AgentsPage),
      },
      {
        path: 'admin/bots',
        title: 'nav.bots',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/bots').then((m) => m.BotsPage),
      },
      {
        path: 'admin/settings',
        title: 'nav.settings',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/settings').then((m) => m.SettingsPage),
      },
      {
        path: 'series/:sid/edit',
        title: 'series.edit',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/tournament-form').then((m) => m.TournamentFormPage),
      },
      {
        path: 'admin/plan',
        title: 'plan.title',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/admin-plan').then((m) => m.AdminPlanPage),
      },
      {
        path: 'admin/series',
        title: 'series.title',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/series').then((m) => m.SeriesPage),
      },
      {
        path: 'moderation',
        title: 'mod.title',
        canActivate: [modOnly],
        loadComponent: () => import('./pages/moderation').then((m) => m.ModerationPage),
      },
      {
        path: 'admin/users',
        title: 'nav.users',
        canActivate: [adminOnly],
        loadComponent: () => import('./pages/users').then((m) => m.UsersPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
