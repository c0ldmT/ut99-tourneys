/**
 * The privacy policy (decision 374). The text describes what this software does; who runs it
 * comes from the server's settings (`legal` in `GET /config`), never from the repository.
 * Placeholders: {site} {name} {email} {address} {hoster} {days}. A paragraph is a string, a list is an
 * array; `{ if, p }` shows only when the flag holds. Links and e-mail addresses become links.
 * Change PRIVACY_DATE with every change of the text.
 */
import type { Lang } from './i18n-dict';

export const PRIVACY_DATE = '2026-11-29';

export interface LegalFacts {
  site: string;
  name: string;
  email: string;
  address: string[];
  hoster: string;
  sessionDays: number;
  discordGuild: boolean;
}

type Flag = 'guild' | 'hoster' | 'address' | 'operator' | 'noOperator';
type Para = string | string[] | { if: Flag; p: string | string[] };

export interface PrivacySection {
  id: string;
  h: string;
  body: (string | string[])[];
}

type Text = { h: string; body: Para[] };

const SECTIONS: { id: string; en: Text; de: Text }[] = [
  {
    id: 'operator',
    de: {
      h: 'Verantwortlicher',
      body: [
        { if: 'noOperator', p: 'Der Betreiber hat seine Kontaktdaten noch nicht eingetragen.' },
        { if: 'operator', p: '{name}\nE-Mail: {email}' },
        { if: 'address', p: 'Postanschrift:\n{address}' },
        '{site} ist ein privates, nicht kommerzielles Hobbyprojekt rund um Unreal Tournament (1999). Es gibt keine Werbung, keine Analyse- oder Tracking-Dienste und nichts zu kaufen: die Währung Neuro ist rein virtuell und kann weder mit Geld gekauft noch ausgezahlt werden.',
      ],
    },
    en: {
      h: 'Controller',
      body: [
        { if: 'noOperator', p: 'The operator has not entered contact details yet.' },
        { if: 'operator', p: '{name}\nE-mail: {email}' },
        { if: 'address', p: 'Postal address:\n{address}' },
        '{site} is a private, non-commercial hobby project around Unreal Tournament (1999). There are no ads, no analytics or tracking services and nothing to buy: the currency Neuro is purely virtual and can neither be bought with money nor paid out.',
      ],
    },
  },
  {
    id: 'short',
    de: {
      h: 'Kurz gesagt',
      body: [
        [
          'Du meldest dich mit Discord an. Wir erhalten dabei nur deine Discord-ID, deinen Benutzernamen, deinen Anzeigenamen und dein Profilbild – keine E-Mail-Adresse, kein Passwort.',
          'Wir speichern, was du auf der Website und auf unseren Spielservern tust: Anmeldungen, Ergebnisse, Statistiken, Wetten mit Neuro und dein Dream Team.',
          'Es gibt ein Cookie für die Anmeldung, sonst nur Einstellungen in deinem Browser. Kein Tracking, keine Werbung.',
          'Daten gehen nur an unseren Hosting-Anbieter und – für Anmeldung und Benachrichtigungen – an Discord.',
        ],
      ],
    },
    en: {
      h: 'In short',
      body: [
        [
          'You log in with Discord. We only receive your Discord id, user name, display name and avatar – no e-mail address, no password.',
          'We store what you do on the website and on our game servers: registrations, results, statistics, bets with Neuro and your Dream Team.',
          'There is one cookie for the login, otherwise only settings in your browser. No tracking, no ads.',
          'Data only goes to our hosting provider and – for the login and notifications – to Discord.',
        ],
      ],
    },
  },
  {
    id: 'visit',
    de: {
      h: 'Aufruf der Website und Hosting',
      body: [
        'Damit die Website ausgeliefert werden kann, verarbeitet der Server bei jedem Aufruf technisch notwendig deine IP-Adresse, den Zeitpunkt, die aufgerufene Adresse und die Kennung deines Browsers. Der Webserver schreibt dazu keine Zugriffsprotokolle.',
        'Die Website protokolliert Anmeldungen (Spielname, Discord-ID, Zeitpunkt) und Fehler, um Störungen zu finden und Missbrauch abzuwehren. Diese Protokolle werden nach spätestens 30 Tagen gelöscht.',
        {
          if: 'hoster',
          p: 'Der Server steht in einem Rechenzentrum von {hoster}. Der Anbieter verarbeitet die Daten nur in unserem Auftrag (Art. 28 DSGVO).',
        },
        'Rechtsgrundlage ist unser berechtigtes Interesse an einem sicheren und stabilen Betrieb (Art. 6 Abs. 1 lit. f DSGVO).',
      ],
    },
    en: {
      h: 'Visiting the website and hosting',
      body: [
        'To deliver the website, the server necessarily processes your IP address, the time, the requested address and your browser identification with every request. The web server does not keep access logs of this.',
        'The website logs logins (player name, Discord id, time) and errors to find faults and fend off abuse. These logs are deleted after 30 days at the latest.',
        {
          if: 'hoster',
          p: 'The server runs in a data centre of {hoster}. The provider processes the data only on our behalf (Art. 28 GDPR).',
        },
        'The legal basis is our legitimate interest in a secure and stable operation (Art. 6(1)(f) GDPR).',
      ],
    },
  },
  {
    id: 'discord',
    de: {
      h: 'Anmeldung mit Discord',
      body: [
        'Die Anmeldung läuft über Discord (OAuth2). Nach deiner Zustimmung bei Discord erhalten wir deine Discord-ID, deinen Benutzernamen, deinen Anzeigenamen und den Verweis auf dein Profilbild. E-Mail-Adresse, Passwort und Nachrichten erhalten wir nicht.',
        {
          if: 'guild',
          p: 'Die Anmeldung steht nur Mitgliedern eines bestimmten Discord-Servers offen. Dafür fragt sie zusätzlich die Liste deiner Discord-Server ab; wir prüfen damit nur die Mitgliedschaft und speichern die Liste nicht.',
        },
        'Für die Verarbeitung bei Discord selbst gilt die Datenschutzerklärung von Discord: https://discord.com/privacy',
        'Rechtsgrundlage ist die Nutzung der Website, die du mit der Anmeldung beginnst (Art. 6 Abs. 1 lit. b DSGVO).',
      ],
    },
    en: {
      h: 'Login with Discord',
      body: [
        'The login runs through Discord (OAuth2). After you agree at Discord, we receive your Discord id, user name, display name and the link to your avatar. We do not receive your e-mail address, password or messages.',
        {
          if: 'guild',
          p: 'The login is open to members of one Discord server only. For that it also asks for the list of your Discord servers; we only check the membership and do not store the list.',
        },
        "Discord's own processing is covered by Discord's privacy policy: https://discord.com/privacy",
        'The legal basis is the use of the website that you start with the login (Art. 6(1)(b) GDPR).',
      ],
    },
  },
  {
    id: 'account',
    de: {
      h: 'Konto, Turniere und Dream Team',
      body: [
        'Zu deinem Konto speichern wir:',
        [
          'die Angaben von Discord (siehe oben), deinen Spielnamen und deinen persönlichen Beitritts-Token für die Spielserver,',
          'Registrierung, letzte Anmeldung und letzte Aktivität (höchstens alle 10 Minuten aktualisiert),',
          'deine Einstellungen (z. B. Direktnachrichten) und Rollen (Admin, Moderator),',
          'Turnieranmeldungen, Teams, Ergebnisse und Statistiken,',
          'Wetten, Käufe im Shop und alle Buchungen in Neuro,',
          'dein Dream Team: Kader, Transfers, Handel, Challenges, Liga- und Cup-Spiele,',
          'Texte, die du selbst schreibst (z. B. Team- und Bot-Namen, Sprüche, Nachrichten zu Challenges).',
        ],
        'Die Inhalte der Website sehen nur angemeldete Nutzer. Für sie sind dein Spielname, deine Teams, Ergebnisse, Statistiken, Ranglisten und Ehrungen (z. B. Jahrbuch) sichtbar.',
        'Rechtsgrundlage ist die Nutzung der Website (Art. 6 Abs. 1 lit. b DSGVO).',
      ],
    },
    en: {
      h: 'Account, tournaments and Dream Team',
      body: [
        'With your account we store:',
        [
          'the details from Discord (see above), your player name and your personal join token for the game servers,',
          'registration, last login and last activity (updated at most every 10 minutes),',
          'your settings (e.g. direct messages) and roles (admin, moderator),',
          'tournament registrations, teams, results and statistics,',
          'bets, shop purchases and every booking in Neuro,',
          'your Dream Team: squad, transfers, trades, challenges, league and cup games,',
          'texts you write yourself (e.g. team and bot names, lines, challenge messages).',
        ],
        'Only logged-in users see the content of the website. They can see your player name, teams, results, statistics, rankings and honours (e.g. the yearbook).',
        'The legal basis is the use of the website (Art. 6(1)(b) GDPR).',
      ],
    },
  },
  {
    id: 'game',
    de: {
      h: 'Spielserver',
      body: [
        'Wenn du mit deinem persönlichen Link auf einen unserer Unreal-Tournament-Server gehst, verarbeitet der Server deinen Spielnamen, deinen Beitritts-Token und deine IP-Adresse. Damit du nach einem Verbindungsabbruch auch ohne Link wieder hineinkommst, merkt sich der Server deine IP-Adresse zusammen mit dem Beitritts-Token (höchstens 64 Einträge, ältere werden überschrieben). Die Protokolldateien des Spielservers können IP-Adressen und Spielnamen enthalten; sie werden beim Neustart des Spielservers überschrieben.',
        'Während eines Matches meldet der Server Spielereignisse an die Website (Treffer, Punkte, Ziele und für die Live-Karte die Positionen im Level). Daraus entstehen Ergebnisse, Statistiken und Wiederholungen.',
        'Wie jeder Unreal-Tournament-Server beantwortet der Server Abfragen aus Serverlisten: Wer ihn dort aufruft, sieht die Spielnamen und Punkte der gerade Spielenden.',
        'Rechtsgrundlage ist die Nutzung der Website (Art. 6 Abs. 1 lit. b DSGVO), für das Merken der IP-Adresse unser berechtigtes Interesse an einem einfachen Wiedereinstieg (Art. 6 Abs. 1 lit. f DSGVO).',
      ],
    },
    en: {
      h: 'Game servers',
      body: [
        'When you join one of our Unreal Tournament servers with your personal link, the server processes your player name, your join token and your IP address. So that you get back in without the link after a disconnect, the server remembers your IP address together with the join token (at most 64 entries, older ones are overwritten). The log files of the game server can contain IP addresses and player names; they are overwritten when the game server restarts.',
        'During a match the server reports game events to the website (hits, scores, objectives and, for the live map, positions in the level). Results, statistics and replays are made from them.',
        'Like every Unreal Tournament server, it answers queries from server lists: whoever looks it up there sees the player names and scores of those playing right now.',
        'The legal basis is the use of the website (Art. 6(1)(b) GDPR); for remembering the IP address, our legitimate interest in an easy rejoin (Art. 6(1)(f) GDPR).',
      ],
    },
  },
  {
    id: 'notify',
    de: {
      h: 'Benachrichtigungen über Discord',
      body: [
        'Die Website kann in Discord-Kanälen über Turniere, Ergebnisse, Wetten und Challenges berichten; dabei erscheinen Spielnamen. Ist ein Discord-Bot eingerichtet, bekommst du außerdem Direktnachrichten (z. B. Erinnerungen vor deinem Match oder neue Challenges). Direktnachrichten schaltest du im Konto ab.',
        'Diese Nachrichten verarbeitet Discord; dabei können Daten in die USA übermittelt werden. Discord ist nach dem EU-US Data Privacy Framework zertifiziert.',
        'Rechtsgrundlage ist die Nutzung der Website (Art. 6 Abs. 1 lit. b DSGVO).',
      ],
    },
    en: {
      h: 'Notifications through Discord',
      body: [
        'The website can report on tournaments, results, bets and challenges in Discord channels; player names appear there. If a Discord bot is set up, you also get direct messages (e.g. reminders before your match or new challenges). You switch direct messages off in your account.',
        'Discord processes these messages; data may be transferred to the USA. Discord is certified under the EU-US Data Privacy Framework.',
        'The legal basis is the use of the website (Art. 6(1)(b) GDPR).',
      ],
    },
  },
  {
    id: 'avatar',
    de: {
      h: 'Profilbilder',
      body: [
        'Dein Discord-Profilbild lädt unser Server bei Discord und speichert es kurz zwischen. Dein Browser baut dafür keine Verbindung zu Discord auf. Die Website lädt auch sonst keine Inhalte von fremden Servern (Schriften und Programmteile liegen auf unserem Server).',
      ],
    },
    en: {
      h: 'Avatars',
      body: [
        'Our server fetches your Discord avatar from Discord and caches it for a short time. Your browser does not connect to Discord for it. The website loads nothing else from other servers either (fonts and scripts are on our server).',
      ],
    },
  },
  {
    id: 'moderation',
    de: {
      h: 'Moderation, Feedback und Auswertungen',
      body: [
        'Texte, die du schreibst, prüft ein Wortfilter. Meldungen, Verwarnungen und Sperren speichern wir mit Grund und Zeitpunkt, um die Community zu schützen (Art. 6 Abs. 1 lit. f DSGVO).',
        'Feedback und Antworten auf Season-Umfragen sind freiwillig (Art. 6 Abs. 1 lit. a DSGVO); ausgewertet werden sie ohne Namen.',
        'Um das Spiel auszubalancieren, erstellt der Betreiber gelegentlich eine anonymisierte Kopie der Daten. Sie enthält keine Namen, Discord-IDs, Profilbilder, Beitritts-Token oder IP-Adressen (Art. 6 Abs. 1 lit. f DSGVO).',
      ],
    },
    en: {
      h: 'Moderation, feedback and analyses',
      body: [
        'A word filter checks the texts you write. We store reports, warnings and bans with reason and time to protect the community (Art. 6(1)(f) GDPR).',
        'Feedback and answers to season surveys are voluntary (Art. 6(1)(a) GDPR); they are analysed without names.',
        'To balance the game, the operator now and then makes an anonymised copy of the data. It holds no names, Discord ids, avatars, join tokens or IP addresses (Art. 6(1)(f) GDPR).',
      ],
    },
  },
  {
    id: 'cookies',
    de: {
      h: 'Cookies und Speicher im Browser',
      body: [
        [
          '„tsid“ hält dich angemeldet; es läuft nach {days} Tagen ab und wird beim Abmelden gelöscht.',
          '„toauth“ schützt die Anmeldung mit Discord vor Fälschungen und gilt 10 Minuten.',
        ],
        'Daneben speichert die Website Einstellungen in deinem Browser (Local Storage), z. B. Sprache, Filter, gelesene Hinweise, zuletzt Gesuchtes und die Ansicht der Live-Karte. Diese Daten bleiben in deinem Browser und werden nicht an uns übertragen.',
        'Beides ist für die von dir gewünschten Funktionen unbedingt erforderlich und braucht deshalb keine Einwilligung (§ 25 Abs. 2 Nr. 2 TDDDG). Es gibt keine Tracking- oder Werbe-Cookies.',
      ],
    },
    en: {
      h: 'Cookies and browser storage',
      body: [
        [
          '"tsid" keeps you logged in; it expires after {days} days and is deleted when you log out.',
          '"toauth" protects the Discord login against forgery and lasts 10 minutes.',
        ],
        'Besides, the website stores settings in your browser (local storage), e.g. language, filters, notices you have read, recent searches and the view of the live map. This data stays in your browser and is not sent to us.',
        'Both are strictly necessary for the functions you ask for and therefore need no consent (§ 25(2) no. 2 TDDDG). There are no tracking or advertising cookies.',
      ],
    },
  },
  {
    id: 'retention',
    de: {
      h: 'Speicherdauer',
      body: [
        'Deine Kontodaten speichern wir, solange du dein Konto hast. Schreib uns, wenn du es löschen lassen willst: Wir entfernen dann deine Discord-Angaben, dein Profilbild, deinen Beitritts-Token, deine Einstellungen, dein Feedback und deine Nachrichten und ersetzen deinen Spielnamen und deine Teamnamen überall durch neutrale Namen. Ergebnisse in Turnierbäumen, Tabellen und Statistiken bleiben so ohne Bezug zu dir erhalten, damit die Ergebnisse anderer stimmen. Dass ein Konto anonymisiert wurde, protokollieren wir mit Zeitpunkt (ohne deine alten Angaben).',
        'Die Website wird jede Nacht gesichert; die Sicherungen werden nach 14 Tagen überschrieben. Gelöschte Daten verschwinden spätestens dann auch aus den Sicherungen. Protokolle löschen wir nach spätestens 30 Tagen.',
      ],
    },
    en: {
      h: 'Retention',
      body: [
        'We keep your account data as long as you have your account. Write to us if you want it deleted: we then remove your Discord details, avatar, join token, settings, feedback and messages and replace your player name and team names everywhere with neutral ones. Results in brackets, tables and statistics stay without any link to you, so that the results of others remain correct. We log that an account was anonymised, with the time (without your old details).',
        'The website is backed up every night; backups are overwritten after 14 days. Deleted data is gone from the backups by then at the latest. Logs are deleted after 30 days at the latest.',
      ],
    },
  },
  {
    id: 'rights',
    de: {
      h: 'Deine Rechte',
      body: [
        'Du hast das Recht auf Auskunft (Art. 15 DSGVO), Berichtigung (Art. 16), Löschung (Art. 17), Einschränkung der Verarbeitung (Art. 18) und Datenübertragbarkeit (Art. 20). Einer Verarbeitung auf Grundlage unseres berechtigten Interesses kannst du widersprechen (Art. 21), eine Einwilligung jederzeit für die Zukunft widerrufen (Art. 7 Abs. 3). Eine E-Mail an {email} genügt.',
        'Eine Kopie deiner Daten kannst du jederzeit selbst herunterladen: im Konto unter „Deine Daten“ (als JSON-Datei, auch zur Übertragung an andere).',
        'Du kannst dich außerdem bei einer Datenschutz-Aufsichtsbehörde beschweren (Art. 77 DSGVO), zum Beispiel in dem Bundesland, in dem du wohnst.',
        'Ohne die Anmeldung mit Discord kannst du die Website nicht nutzen; eine Pflicht zur Nutzung gibt es nicht. Eine automatisierte Entscheidung im Sinne von Art. 22 DSGVO findet nicht statt.',
      ],
    },
    en: {
      h: 'Your rights',
      body: [
        'You have the right of access (Art. 15 GDPR), rectification (Art. 16), erasure (Art. 17), restriction of processing (Art. 18) and data portability (Art. 20). You can object to processing based on our legitimate interest (Art. 21) and withdraw consent at any time for the future (Art. 7(3)). An e-mail to {email} is enough.',
        'You can download a copy of your data yourself at any time: in your account under "Your data" (a JSON file, also for taking it elsewhere).',
        'You can also lodge a complaint with a data protection supervisory authority (Art. 77 GDPR), for example in the state where you live.',
        'Without the Discord login you cannot use the website; there is no obligation to use it. There is no automated decision-making within the meaning of Art. 22 GDPR.',
      ],
    },
  },
];

const FLAGS: Record<Flag, (f: LegalFacts) => boolean> = {
  guild: (f) => f.discordGuild,
  hoster: (f) => f.hoster !== '',
  address: (f) => f.address.length > 0,
  operator: (f) => Boolean(f.name && f.email),
  noOperator: (f) => !f.name || !f.email,
};

/** Fills the placeholders. */
function fill(s: string, f: LegalFacts): string {
  const v: Record<string, string> = {
    site: f.site,
    name: f.name || '–',
    email: f.email || '–',
    hoster: f.hoster,
    address: f.address.join('\n'),
    days: String(f.sessionDays),
  };
  return s.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m);
}

/** The policy in one language with the facts of this website. */
export function privacySections(lang: Lang, f: LegalFacts): PrivacySection[] {
  return SECTIONS.map((s) => {
    const t = s[lang];
    const body: (string | string[])[] = [];
    for (const p of t.body) {
      const x = typeof p === 'string' || Array.isArray(p) ? p : FLAGS[p.if](f) ? p.p : null;
      if (x === null) continue;
      body.push(typeof x === 'string' ? fill(x, f) : x.map((l) => fill(l, f)));
    }
    return { id: s.id, h: t.h, body };
  });
}

/** Splits a text into plain parts and links (web addresses and e-mail addresses). */
export function linkParts(s: string): { t: string; href?: string }[] {
  const out: { t: string; href?: string }[] = [];
  const re = /(https?:\/\/[^\s)]*[^\s).,;:]|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/g;
  let last = 0;
  for (const m of s.matchAll(re)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ t: s.slice(last, at) });
    const t = m[0];
    out.push({ t, href: t.startsWith('http') ? t : `mailto:${t}` });
    last = at + t.length;
  }
  if (last < s.length) out.push({ t: s.slice(last) });
  return out;
}
