/**
 * Patch notes for the website's users (decision 243): newest first. The id is the decision
 * number of the patch's last change and only grows; a user sees every note above the id they
 * last saw once in a modal after the update (new users start at the latest). A patch that
 * changes something users notice adds a note at the top, in English and German.
 */

export interface PatchNoteText {
  title: string;
  items: string[];
}

export interface PatchNote {
  id: number;
  /** Day of the patch (YYYY-MM-DD). */
  date: string;
  /** Mod version the patch needs on the game servers (when it brings one). */
  mod?: string;
  en: PatchNoteText;
  de: PatchNoteText;
}

export const PATCH_NOTES: readonly PatchNote[] = [
  {
    id: 445,
    date: '2026-12-04',
    en: {
      title: 'Discord: posts that are easier to read',
      items: [
        'Every post in the channel now has the same build: above it where it happens (the tournament and the round, for example "Friday Night Cup · Semi final 1", instead of ids like W2-1), then the one statement, the result as a large number, and every fact as a label over a short value. No more lines of facts joined by dots.',
        'A result lists the games of a series line by line and says what it means: who plays in which round next and in which place the loser is out. The champion post shows the podium, the final and the bets.',
        'Closed bets show at a glance how the pool is split. Starts are a short date with the time left under it, and links have names instead of bare addresses.',
        'Direct messages start with what happened, the details follow one per line, and the connect command stands alone so that you can copy it. Discord no longer adds a preview of the website under each message.',
      ],
    },
    de: {
      title: 'Discord: Nachrichten, die sich leichter lesen',
      items: [
        'Jeder Post im Kanal ist jetzt gleich aufgebaut: oben, wo es passiert (Turnier und Runde, zum Beispiel „Friday Night Cup · Halbfinale 1“, statt Kürzeln wie W2-1), dann die eine Aussage, das Ergebnis als große Zahl und jede Angabe als Beschriftung über einem kurzen Wert. Keine Zeilen mehr, in denen Angaben mit Punkten aneinanderhängen.',
        'Ein Ergebnis listet die Spiele einer Serie Zeile für Zeile und sagt, was es bedeutet: wer in welcher Runde weiterspielt und auf welchem Platz der Verlierer ausscheidet. Der Sieger-Post zeigt Podium, Finale und Wetten.',
        'Geschlossene Wetten zeigen auf einen Blick, wie sich der Pool verteilt. Starts stehen als kurzes Datum mit der Restzeit darunter, und Links haben Namen statt nackter Adressen.',
        'Direktnachrichten beginnen mit dem, was passiert ist, die Details folgen Zeile für Zeile, und der Verbindungsbefehl steht für sich, damit du ihn kopieren kannst. Discord hängt nicht mehr unter jede Nachricht eine Vorschau der Website.',
      ],
    },
  },
  {
    id: 444,
    date: '2026-12-04',
    en: {
      title: 'My team: dragging bot cards works again',
      items: [
        'Since the new team area you could pick up a bot card, but no place took it and the card stayed lying on the page. Dragging works again: onto a place to swap, onto the bench, or onto "Not in the lineup" to take the bot out. On a phone hold a bot for a moment, then drag.',
      ],
    },
    de: {
      title: 'Mein Team: Bot-Karten ziehen geht wieder',
      items: [
        'Seit dem neuen Team-Bereich ließ sich eine Bot-Karte zwar greifen, aber kein Platz nahm sie an, und die Karte blieb auf der Seite liegen. Ziehen geht wieder: auf einen Platz zum Tauschen, auf die Bank oder auf „Nicht aufgestellt“, um den Bot herauszunehmen. Am Handy einen Bot kurz halten, dann ziehen.',
      ],
    },
  },
  {
    id: 443,
    date: '2026-12-03',
    en: {
      title: 'Tabs can be dragged with the mouse',
      items: [
        'Where a row of tabs is wider than its place - the tabs of a bot on My team, for one - you can now drag it sideways with the mouse, like with a finger on a phone. A plain click still picks the tab, and the row moves the chosen tab into view by itself.',
      ],
    },
    de: {
      title: 'Reiter lassen sich mit der Maus ziehen',
      items: [
        'Wo eine Reiterzeile breiter ist als ihr Platz - etwa die Reiter eines Bots auf Mein Team -, kannst du sie jetzt mit der Maus seitlich ziehen, wie mit dem Finger am Handy. Ein einfacher Klick wählt weiter den Reiter, und die Zeile schiebt den gewählten Reiter von selbst ins Bild.',
      ],
    },
  },
  {
    id: 442,
    date: '2026-12-03',
    en: {
      title: 'My team: the 8th roster place shows',
      items: [
        'With the boarding school your roster has an 8th place - it worked, but you could not see it. My team now reads "Roster 7 of 8", and the free place stands under "Not in the lineup" with who may take it: any bot while an own bot below level 10 is in your roster, otherwise only such a bot (a talent or a bot from a blueprint).',
      ],
    },
    de: {
      title: 'Mein Team: der 8. Kaderplatz ist zu sehen',
      items: [
        'Mit dem Jugendinternat hat dein Kader einen 8. Platz - er hat funktioniert, war aber nirgends zu sehen. Mein Team zeigt jetzt „Kader 7 von 8“, und der freie Platz steht unter „Nicht aufgestellt“ mit der Angabe, wer ihn nehmen darf: jeder Bot, solange ein eigener Bot unter Level 10 im Kader ist, sonst nur ein solcher Bot (ein Talent oder ein Bot aus einem Bauplan).',
      ],
    },
  },
  {
    id: 441,
    date: '2026-12-03',
    en: {
      title: 'My team: one click to the bot, trait slots on every card',
      items: [
        'A click on a bot opens it at once: on a wide screen next to the lineup, on a phone over the page. Development, traits, stamina, use and managing are the tabs you know. The extra step through "Details" is gone.',
        'Every bot card shows its five trait slots: a trait by name, "free", or the level that opens the slot. Free slots pulse while trait cards wait in your inventory.',
        'Bot cards look the same on every page and are always the same height. Level and stamina are labelled, a gold mark at the level says that points wait to be given.',
        'Next to the lineup stands what is to do: points to give, tired bots, free trait slots. Below the five places you find the bench, the bots without a place and your trait cards. Dragging works as before; without dragging use "Change place" on the tab Use.',
        'New page "Finances": the salary of every bot and the ledger by day. The academy shows one task at a time: new bots, mentors, own bots. Club house, yearbook and Transfers - Teams follow the new look.',
      ],
    },
    de: {
      title: 'Mein Team: ein Klick zum Bot, Trait-Plätze auf jeder Karte',
      items: [
        'Ein Klick auf einen Bot öffnet ihn sofort: am großen Bildschirm neben der Aufstellung, am Handy über der Seite. Entwicklung, Traits, Ausdauer, Einsatz und Verwalten sind die bekannten Reiter. Der Umweg über „Details“ entfällt.',
        'Jede Bot-Karte zeigt ihre fünf Trait-Plätze: einen Trait mit Namen, „frei“ oder das Level, das den Platz öffnet. Freie Plätze pulsieren, solange Trait-Karten in deinem Inventar liegen.',
        'Bot-Karten sehen auf jeder Seite gleich aus und sind immer gleich hoch. Level und Ausdauer sind beschriftet, eine goldene Marke am Level sagt, dass Punkte zu vergeben sind.',
        'Neben der Aufstellung steht, was zu tun ist: Punkte vergeben, müde Bots, freie Trait-Plätze. Unter den fünf Plätzen findest du die Bank, die Bots ohne Platz und deine Trait-Karten. Ziehen geht wie bisher; ohne Ziehen nimm „Platz wechseln“ im Reiter Einsatz.',
        'Neue Seite „Finanzen“: das Gehalt jedes Bots und das Kontobuch nach Tagen. Die Akademie zeigt eine Aufgabe auf einmal: Nachwuchs, Mentoren, eigene Bots. Vereinshaus, Jahrbuch und Transfers › Teams folgen dem neuen Aussehen.',
      ],
    },
  },
  {
    id: 440,
    date: '2026-12-03',
    en: {
      title: 'Challenges: your side, the evening, your record',
      items: [
        'The challenges area has a new look, in line with the league. The first page is "Mine" now: your next challenge on top, then the challenges waiting for your answer - with both strengths and your record against the team -, what you booked, what you sent, the open ones and your last results.',
        '"Evenings" shows one evening at a time; pick another in the row above. The main fight is the large tile, below it what is on, what is next and the results. As soon as the lineups are fixed, "Bet" takes you to the game.',
        'Every result shows its score now - on the evenings and in your record.',
        '"Record" has your wins, defeats, Neuro and current run, your form against every team, and the Monster Hunt records of the season: "Chase" opens a challenge on that map and difficulty.',
        'Challenging: the opponents are a list you can search, with the strength as a bar ("stronger than you") and your record against each team.',
      ],
    },
    de: {
      title: 'Challenges: deine Seite, der Abend, deine Bilanz',
      items: [
        'Der Challenge-Bereich sieht neu aus, passend zur Liga. Die erste Seite heißt jetzt „Meine“: oben deine nächste Challenge, dann die Challenges, die auf deine Antwort warten – mit beiden Stärken und deiner Bilanz gegen das Team –, was du gebucht und gesendet hast, die offenen und deine letzten Ergebnisse.',
        '„Abende“ zeigt einen Abend auf einmal; in der Leiste darüber wählst du einen anderen. Der Hauptkampf ist die große Kachel, darunter steht, was läuft, was als Nächstes kommt und die Ergebnisse. Sobald die Aufstellungen feststehen, führt „Wetten“ zum Spiel.',
        'Jedes Ergebnis zeigt jetzt seinen Spielstand – auf den Abenden und in deiner Bilanz.',
        '„Bilanz“ hat deine Siege, Niederlagen, Neuro und deine Serie, deine Form gegen jedes Team und die Monster-Hunt-Rekorde der Season: „Jagen“ öffnet eine Challenge auf der Map und dem Härtegrad.',
        'Herausfordern: Die Gegner sind eine Liste mit Suche, die Stärke als Balken („stärker als du“) und deine Bilanz gegen jedes Team.',
      ],
    },
  },
  {
    id: 439,
    date: '2026-12-03',
    en: {
      title: 'League: table, matchdays and a season finale worth the name',
      items: [
        'The league has three pages now. "Table" shows what concerns you first - your next league game, your place, zone and form - then the table over the whole width. During a league evening the games on the server are tiles with the score, arrows show who climbs, and on a phone you finally see form and wins-losses.',
        '"Matchdays" replaces Matchday and Fixtures: tap any matchday, every played game opens its match, open games take you to the bets. While the evening runs you see what is on, what is next and the results, with the table beside it. "My games" is your season at a glance - home games let you pick the map right there.',
        '"Season finale" is the stage for the final four of the Pro Series: semi finals left and right, the final under the cup, a countdown to the day - and at the end the champion. All season long it shows how things stand: who would play the final four, who would have to play a relegation tie, who would go up or down - and what that means for you.',
        'Earlier seasons: pick the season in the small line above the title and the same three pages show how it ended. That replaces the History page.',
        'The table money now says what Monday really pays: one amount for places 1-4, one for 5-8 and so on.',
      ],
    },
    de: {
      title: 'Liga: Tabelle, Spieltage und ein Saisonfinale, das den Namen verdient',
      items: [
        'Die Liga hat jetzt drei Seiten. „Tabelle“ zeigt zuerst, was dich betrifft – dein nächstes Ligaspiel, deinen Platz, deine Zone und Form –, dann die Tabelle über die ganze Breite. Am Liga-Abend stehen die laufenden Spiele als Kacheln mit Spielstand da, Pfeile zeigen, wer steigt, und am Handy siehst du endlich Form und Siege–Niederlagen.',
        '„Spieltage“ ersetzt Spieltag und Spielplan: Tipp einen Spieltag an, jedes gespielte Spiel führt zu seinem Match, offene Spiele zu den Wetten. Läuft der Abend, siehst du, was läuft, was als Nächstes kommt und die Ergebnisse, daneben die Tabelle. „Meine Spiele“ ist deine Season auf einen Blick – bei Heimspielen wählst du dort direkt die Map.',
        '„Saisonfinale“ ist die Bühne für das Final Four der Pro Series: Halbfinale links und rechts, das Finale unter dem Pokal, ein Countdown bis zum Tag – und am Ende der Champion. Die ganze Season über zeigt die Seite den Stand jetzt: wer im Final Four stünde, wer in die Relegation müsste, wer auf- oder absteigt – und was das für dich heißt.',
        'Frühere Seasons: Wähl die Season in der kleinen Zeile über dem Titel, und dieselben drei Seiten zeigen, wie sie ausging. Das ersetzt die Seite „Historie“.',
        'Das Tabellengeld sagt jetzt, was der Montag wirklich zahlt: ein Betrag für die Plätze 1–4, einer für 5–8 und so weiter.',
      ],
    },
  },
  {
    id: 438,
    date: '2026-12-03',
    en: {
      title: 'League: who runs which club',
      items: [
        'The league table no longer says "AI manager" and "AI" side by side. Every club now carries one mark: You, the manager\'s name, "AI manager" - or "Placeholder".',
        'A placeholder is a team the league itself puts in so that every tier is full (they were marked "AI"). It is as strong as the average manager of its tier and plays in the league only. If someone founds a team early enough in the season, that team takes the place of the weakest placeholder in the lowest tier, with its points and fixtures.',
        'An AI manager plays Dream Team like you do: market, packs, cups, challenges. "AI" now means AI managers on every page - statistics, match page, teams, cups and challenges used the short "AI" for them too.',
        'Below the table "Who plays" explains the three marks; the league guide has the same section.',
      ],
    },
    de: {
      title: 'Liga: Wer welches Team führt',
      items: [
        'In der Liga-Tabelle stehen nicht mehr „KI-Manager“ und „KI“ nebeneinander. Jedes Team trägt jetzt eine Marke: Du, den Namen des Managers, „KI-Manager“ – oder „Platzhalter“.',
        'Ein Platzhalter ist ein Team, das die Liga selbst stellt, damit jede Liga voll ist (bisher mit „KI“ markiert). Es ist so stark wie der Schnitt der Manager seiner Liga und spielt nur in der Liga. Gründet jemand früh genug in der Season ein Team, bekommt es in der untersten Liga den Platz des schwächsten Platzhalters, mit dessen Punkten und Spielplan.',
        'Ein KI-Manager spielt Dream Team wie du: Markt, Packs, Cups, Challenges. „KI“ meint jetzt überall KI-Manager – Statistik, Matchseite, Teams, Cups und Challenges hatten für sie ebenfalls das kurze „KI“.',
        'Unter der Tabelle erklärt „Wer spielt“ die drei Marken; der Liga-Guide hat denselben Abschnitt.',
      ],
    },
  },
  {
    id: 437,
    date: '2026-12-03',
    en: {
      title: 'Tournament page: sign-up and the last pieces',
      items: [
        'Signing up looks the same everywhere now: the heading says where you stand ("Registration", "You are in", "You play for …"), a chip beside it, one line and the next step. In team tournaments the teams are tidy tiles with their tag.',
        'Once a tournament is drawn, "For you" is one line with your first match; the connect command is below the bracket under "Join the server" (open for players). During check-in and while it runs the command stays at the top.',
        'The betting statistics name the round of the match with the biggest pool instead of "W2-1", and long team names in the list of a league evening wrap instead of being cut.',
      ],
    },
    de: {
      title: 'Turnierseite: Anmeldung und die letzten Teile',
      items: [
        'Anmelden sieht jetzt überall gleich aus: Die Überschrift sagt, wo du stehst („Anmeldung“, „Du bist angemeldet“, „Du spielst für …“), daneben ein Chip, eine Zeile und der nächste Schritt. In Team-Turnieren stehen die Teams als aufgeräumte Kacheln mit ihrem Tag da.',
        'Ist ein Turnier ausgelost, ist „Für dich“ eine Zeile mit deinem ersten Match; der Connect-Befehl steht unter dem Turnierbaum bei „Auf den Server“ (für Mitspieler aufgeklappt). Im Check-in und im laufenden Turnier bleibt der Befehl oben.',
        'Die Wett-Statistik nennt beim größten Pool die Runde des Matchs statt „W2-1“, und lange Teamnamen in der Liste eines Liga-Abends brechen um, statt abgeschnitten zu werden.',
      ],
    },
  },
  {
    id: 436,
    date: '2026-12-03',
    en: {
      title: 'Tournament page: live tiles, For you, league games',
      items: [
        'What is being played shows as the tiles you know from the start page: round, score, map, server and the pot of the bets. A click opens the match, "Bracket" shows it in the bracket below.',
        'New at the top: "For you". It says what your part is right now - check-in until when, your first or next match and against whom, or your place once you are out. If you play on the server, the connect command with a copy button is right there. "Join the server" below it is a fold with the rest (Linux start, extra servers, watching).',
        'The check-in is one card: until when it runs and who is already on the server.',
        'League games and challenges have a slim page of their own: the pairing as a tile (before, live and with the result), both lineups as bot faces, the way to the matchday and the table - and the bet card again, from the draw until the game starts.',
      ],
    },
    de: {
      title: 'Turnierseite: Live-Kacheln, Für dich, Ligaspiele',
      items: [
        'Was gerade gespielt wird, steht als Kachel da, wie du sie von der Startseite kennst: Runde, Stand, Map, Server und der Topf der Wetten. Ein Klick öffnet das Match, „Turnierbaum“ zeigt es im Baum darunter.',
        'Neu ganz oben: „Für dich“. Dort steht, was für dich gerade zählt – Check-in bis wann, dein erstes oder nächstes Match und gegen wen, oder dein Platz, wenn du ausgeschieden bist. Spielst du selbst auf dem Server, steht der Connect-Befehl mit Kopieren-Knopf gleich dabei. „Auf den Server“ darunter ist ein Ausklapper mit dem Rest (Linux-Start, weitere Server, Zuschauen).',
        'Der Check-in ist eine Karte: bis wann er läuft und wer schon auf dem Server ist.',
        'Ligaspiele und Challenges haben eine schlanke eigene Seite: die Paarung als Kachel (vorher, live und mit Ergebnis), beide Aufstellungen als Bot-Gesichter, der Weg zum Spieltag und zur Tabelle – und wieder die Wett-Karte, von der Auslosung bis zum Anpfiff.',
      ],
    },
  },
  {
    id: 435,
    date: '2026-12-03',
    en: {
      title: 'Tournament page: sign-up at a glance',
      items: [
        'The sign-up of a Dream Team cup is short now: whether you are in or next in line, your bots as faces and one button for the next step. The rules are in the guide and behind the question mark.',
        'Who signed up is a tidy list: team tag, team, manager, in or next in line - with the line from which teams wait.',
      ],
    },
    de: {
      title: 'Turnierseite: Anmeldung auf einen Blick',
      items: [
        'Die Anmeldung eines Dream-Team-Cups ist jetzt kurz: ob du dabei oder Nachrücker bist, deine Bots als Gesichter und ein Knopf für den nächsten Schritt. Die Regeln stehen im Guide und hinter dem Fragezeichen.',
        'Wer angemeldet ist, steht als aufgeräumte Liste da: Team-Tag, Team, Manager, dabei oder Nachrücker – mit der Linie, ab der Teams warten.',
      ],
    },
  },
  {
    id: 434,
    date: '2026-12-03',
    en: {
      title: 'Tournament page: head, result and standings',
      items: [
        'The head of a tournament is tidy: above the name what it is and the way back, beside it the phase, below it the facts with their labels - mode, format, start, places or the progress in matches.',
        'A tournament that is over shows its result: the winner, the final with its score, the places two to four and your own place with wins and losses.',
        'The standings say more: before the start the entrants, while it runs who is still in (winners or losers bracket) and who is out, at the end the places. On a phone nothing wraps any more.',
      ],
    },
    de: {
      title: 'Turnierseite: Kopf, Ergebnis und Stand',
      items: [
        'Der Kopf eines Turniers ist aufgeräumt: über dem Namen, was es ist, und der Weg zurück, daneben die Phase, darunter die Fakten mit Beschriftung – Modus, Format, Start, Plätze oder der Fortschritt in Matches.',
        'Ein beendetes Turnier zeigt sein Ergebnis: den Sieger, das Finale mit Stand, die Plätze zwei bis vier und deinen eigenen Platz mit Siegen und Niederlagen.',
        'Der Stand sagt mehr: vor dem Start die Teilnehmer, im laufenden Turnier, wer noch dabei ist (Winners oder Losers Bracket) und wer raus ist, am Ende die Plätze. Am Handy bricht nichts mehr um.',
      ],
    },
  },
  {
    id: 433,
    date: '2026-12-03',
    en: {
      title: 'Tournament page: bracket first, bets below',
      items: [
        'The bracket now stands right below the live match on every tournament page.',
        'Below it “Up next” shows the next matches as cards with their round and how many bets they have. “Bet” on a card opens the form of that match; your own bet stands on its card.',
        'The bets of the match being played show as its pot; who bet what is on the match page.',
        'The server box under the live match is open for who plays and folded for spectators and Dream Team managers.',
      ],
    },
    de: {
      title: 'Turnierseite: erst der Baum, darunter die Wetten',
      items: [
        'Der Turnierbaum steht jetzt auf jeder Turnierseite direkt unter dem Live-Match.',
        'Darunter zeigt „Als Nächstes“ die nächsten Matches als Karten mit ihrer Runde und der Zahl der Wetten. „Wetten“ an einer Karte öffnet das Formular dieses Matchs; deine eigene Wette steht an ihrer Karte.',
        'Die Wetten des laufenden Matchs stehen als Topf da; wer was gesetzt hat, steht auf der Matchseite.',
        'Der Kasten „Auf den Server“ unter dem Live-Match ist für Spieler offen und für Zuschauer und Dream-Team-Manager eingeklappt.',
      ],
    },
  },
  {
    id: 432,
    date: '2026-12-03',
    en: {
      title: 'The bracket, readable on every screen',
      items: [
        'The bracket is built anew: match cards in normal type instead of a small drawing, long names wrap instead of being cut, the winner is bold with the score in cyan, your own matches are marked.',
        'Rounds have their names: quarter final, semi final, winners final, losers round 2, grand final. An open place says who takes it, for example “Winner of semi final 1”. The same names are on the match page and the start page.',
        'On a phone a round fills the width and the next one shows at the edge: swipe sideways. Tabs choose the round the bracket starts with, Winners and Losers are a switch, “To my match” jumps to yours.',
        'Every match of the bracket opens its match page, also one still waiting for its players. With the mouse over a name its way through the tournament lights up.',
        'The bracket takes the whole width of the page now; bets and the next matches are above it.',
      ],
    },
    de: {
      title: 'Der Turnierbaum, lesbar auf jedem Bildschirm',
      items: [
        'Der Turnierbaum ist neu gebaut: Match-Karten in normaler Schrift statt einer kleinen Zeichnung, lange Namen brechen um statt abgeschnitten zu werden, der Sieger steht fett mit dem Stand in Cyan, deine eigenen Matches sind markiert.',
        'Runden haben ihre Namen: Viertelfinale, Halbfinale, Winners-Finale, Losers-Runde 2, Grand Final. Ein offener Platz sagt, wer ihn bekommt, zum Beispiel „Sieger Halbfinale 1“. Dieselben Namen stehen auf der Matchseite und der Startseite.',
        'Am Handy füllt eine Runde die Breite, die nächste schaut am Rand herein: seitlich wischen. Reiter wählen die Runde, ab der der Baum beginnt, Winners und Losers sind ein Umschalter, „Zu meinem Match“ springt zu deinem.',
        'Jedes Match im Baum öffnet seine Matchseite, auch eines, das noch auf seine Spieler wartet. Mit der Maus über einem Namen leuchtet sein Weg durchs Turnier auf.',
        'Der Baum bekommt jetzt die ganze Breite der Seite; Wetten und die nächsten Matches stehen darüber.',
      ],
    },
  },
  {
    id: 431,
    date: '2026-12-03',
    en: {
      title: 'Dream Team: upgrades after the tournament',
      items: [
        'A bot that plays a drawn or running tournament stays as it was drawn until it is over: no development points, breakthrough, prestige, stars, training camp or trait changes. Rest stays open, so it can still recover between games.',
      ],
    },
    de: {
      title: 'Dream Team: Upgrades nach dem Turnier',
      items: [
        'Ein Bot, der in einem ausgelosten oder laufenden Turnier spielt, bleibt bis zu dessen Ende, wie er ausgelost wurde: keine Entwicklungspunkte, kein Durchbruch, kein Prestige, keine Sterne, kein Trainingslager und keine Trait-Wechsel. Erholen geht weiter, damit er sich zwischen den Spielen erholen kann.',
      ],
    },
  },
  {
    id: 430,
    date: '2026-12-03',
    en: {
      title: 'Dream Team: skill steps after the tournament',
      items: [
        'A bot that plays a drawn or running tournament gets its next skill step only after it - a cup with a skill limit is played out with the bots as they were drawn. Values can still be developed.',
      ],
    },
    de: {
      title: 'Dream Team: Skill-Stufen nach dem Turnier',
      items: [
        'Ein Bot, der in einem ausgelosten oder laufenden Turnier spielt, bekommt seine nächste Skill-Stufe erst danach – ein Cup mit Skill-Limit wird mit den Bots zu Ende gespielt, wie sie ausgelost wurden. Werte lassen sich weiter entwickeln.',
      ],
    },
  },
  {
    id: 429,
    date: '2026-12-03',
    en: {
      title: 'Matches: back to the bracket',
      items: [
        'Live tiles on the start page: the tournament name and "Bracket" open the tournament page with the bracket again; the tile itself opens the match.',
      ],
    },
    de: {
      title: 'Matches: zurück zum Turnierbaum',
      items: [
        'Live-Kacheln der Startseite: Turniername und „Turnierbaum“ öffnen wieder die Turnierseite mit dem Turnierbaum; die Kachel selbst öffnet das Match.',
      ],
    },
  },
  {
    id: 427,
    date: '2026-12-03',
    en: {
      title: 'Matches: the start page polished',
      items: [
        'For you shows what is next large - with the start time, how long until it and your bots - and the rest as an agenda beside it.',
        'Every row has the same height: kind over the name, the facts in columns, your bots as faces with Pick bots, one box for register or status.',
        'Results show the final as two lines with the winner first and your result; the archive the same.',
        'Series cards show the week at a glance: the days, the times, the next start and the last winner.',
      ],
    },
    de: {
      title: 'Matches: die Startseite aufpoliert',
      items: [
        '„Für dich“ zeigt das Nächste groß – mit Startzeit, wie lange es noch dauert und deinen Bots – und den Rest als Agenda daneben.',
        'Jede Zeile ist gleich hoch: die Art über dem Namen, die Fakten in Spalten, deine Bots als Gesichter mit „Bots wählen“, ein Feld für Anmelden oder den Status.',
        'Ergebnisse zeigen das Finale in zwei Zeilen, den Sieger zuerst und dein Ergebnis; das Archiv genauso.',
        'Serien-Karten zeigen die Woche auf einen Blick: die Tage, die Uhrzeiten, den nächsten Start und den letzten Sieger.',
      ],
    },
  },
  {
    id: 426,
    date: '2026-12-03',
    en: {
      title: 'Matches: a new start page',
      items: [
        'For you at the top: your check-in, your next match, your registrations - and in Dream Team cups you pick your bots right there.',
        'Live: a tile per match with round and score like on the match page; a click opens the match.',
        'Coming up shows the next seven days with the planned series editions, and you register right in the row.',
        'Results show the final and your place; the series sit in one strip that opens their archive.',
        'Filters: All, Tournaments or Dream Team plus Only mine - search, mode and outcome are in the archive.',
      ],
    },
    de: {
      title: 'Matches: eine neue Startseite',
      items: [
        'Für dich ganz oben: dein Check-in, dein nächstes Match, deine Anmeldungen – und in Dream-Team-Cups wählst du dort gleich deine Bots.',
        'Live: eine Kachel je Match mit Runde und Stand wie auf der Matchseite; ein Klick öffnet das Match.',
        '„Als Nächstes“ zeigt die nächsten sieben Tage samt geplanter Serien-Ausgaben, angemeldet wird direkt in der Zeile.',
        'Ergebnisse zeigen das Finale und deinen Platz; die Serien stehen in einer Leiste, die ihr Archiv öffnet.',
        'Filter: Alle, Turniere oder Dream Team plus „Nur meine“ – Suche, Modus und Ausgang stehen im Archiv.',
      ],
    },
  },
  {
    id: 425,
    date: '2026-12-03',
    en: {
      title: 'Match page: more room',
      items: [
        'The match page has one column again: the live map, the feed with the bot thoughts and the bets use the full width.',
        'Traits in the game: per bot and trait the numbers at a glance and every episode on a timeline of the game - a click shows the moment in the replay.',
        'Long names are no longer cut - on the player of the match, in the facts and on the hover cards.',
      ],
    },
    de: {
      title: 'Matchseite: mehr Platz',
      items: [
        'Die Matchseite hat wieder eine Spalte: Live-Karte, Feed mit den Bot-Gedanken und Wetten nutzen die ganze Breite.',
        'Traits im Spiel: je Bot und Trait die Zahlen auf einen Blick und jede Episode auf einer Zeitleiste des Spiels – ein Klick zeigt den Moment in der Wiedergabe.',
        'Lange Namen werden nicht mehr abgeschnitten – beim Spieler des Matches, in den Fakten und auf den Hover-Karten.',
      ],
    },
  },
  {
    id: 424,
    date: '2026-12-03',
    en: {
      title: 'The match page as a match centre',
      items: [
        'One scoreboard on top: round and stage (semi final, final …), the live score with clock, the result with the winner. In a best of, a tile per game with map and score.',
        'Before the match: a head to head of both sides in the season (rating, matches won, frags, head to head; Dream Team: team value, cup points, lineups) - and you bet right on the match page.',
        'During and after the match the page has two columns: the live map, momentum and statistics on the left, players, feed and bets on the right. On the phone everything follows in one column.',
        'After the match: the player of the match with three facts (first blood, best spree, longest kill), both sides compared, and where the winner and the loser go next.',
      ],
    },
    de: {
      title: 'Die Matchseite als Match-Center',
      items: [
        'Oben ein Scoreboard: Runde und Stufe (Halbfinale, Finale …), der Live-Stand mit Uhr, das Ergebnis mit dem Sieger. Bei Best of eine Kachel je Spiel mit Map und Stand.',
        'Vor dem Match: ein Duell-Check beider Seiten in der Season (Rating, gewonnene Matches, Frags, direkter Vergleich; Dream Team: Teamwert, Cup-Punkte, Aufstellungen) – und du wettest direkt auf der Matchseite.',
        'Während und nach dem Match zwei Spalten: links Live-Karte, Momentum und Statistik, rechts Spieler, Feed und Wetten. Am Handy folgt alles in einer Spalte.',
        'Nach dem Match: Spieler des Matches mit drei Fakten (First Blood, beste Serie, längster Kill), beide Seiten im Vergleich und wohin Sieger und Verlierer weiterziehen.',
      ],
    },
  },
  {
    id: 423,
    date: '2026-12-02',
    en: {
      title: 'Statistics: tournaments, Dream Team and bets',
      items: [
        'The statistics have three worlds now: Tournaments, Dream Team and Bets. Statistics opens the one you looked at last.',
        'Tournaments: your rating, place and form at the top, the top three, each player’s change in the last 7 days and last five games, a jump to your row. The players table shows sets of columns (overview, combat, Monster Hunt, items) instead of all at once.',
        'Dream Team: the season in numbers, the best bots, every team with league place, cup points and form, records - league, cups and challenges together or apart. A game counts for the team its bots played for then.',
        'Trait meta: which traits win more often than bots of the same skill without them (from 20 games; the AI clubs’ random traits apart).',
      ],
    },
    de: {
      title: 'Statistik: Turniere, Dream Team und Wetten',
      items: [
        'Die Statistik hat jetzt drei Bereiche: Turniere, Dream Team und Wetten. „Statistiken“ öffnet den, den du zuletzt angesehen hast.',
        'Turniere: oben dein Rating, Platz und deine Form, dazu die Top 3, je Spieler die Änderung der letzten 7 Tage und die letzten fünf Spiele, ein Sprung zu deiner Zeile. Die Spieler-Tabelle zeigt Spalten-Sets (Überblick, Kampf, Monster Hunt, Items) statt alles auf einmal.',
        'Dream Team: die Season in Zahlen, die besten Bots, alle Teams mit Liga-Platz, Cup-Punkten und Form, Rekorde - Liga, Cups und Challenges zusammen oder getrennt. Ein Spiel zählt für das Team, für das die Bots damals spielten.',
        'Trait-Meta: welche Traits öfter gewinnen als Bots gleichen Skills ohne sie (ab 20 Spielen; die zufälligen Traits der KI-Clubs getrennt).',
      ],
    },
  },
  {
    id: 422,
    date: '2026-12-02',
    en: {
      title: 'Cups on several servers end again',
      items: [
        'A cup whose last matches ran on an extra server could stay open after the final - no champion, still shown as live. The servers now keep every result in step, and the cup ends with its champion.',
      ],
    },
    de: {
      title: 'Cups auf mehreren Servern enden wieder',
      items: [
        'Ein Cup, dessen letzte Matches auf einem Zusatzserver liefen, konnte nach dem Finale offen bleiben - ohne Sieger und weiter als live angezeigt. Die Server bleiben jetzt bei jedem Ergebnis auf demselben Stand, und der Cup endet mit seinem Sieger.',
      ],
    },
  },
  {
    id: 421,
    date: '2026-12-02',
    mod: '0.32.0',
    en: {
      title: 'Live map: the new stage',
      items: [
        'Shots: the shock and sniper rifle fire single beams that fade at once - one per shot, not a beam as long as the trigger is held. With mod 0.32.0 the servers count every shot.',
        "Full screen, and a settings menu for names, outlines behind walls, what the bots are up to, standing and announcements, minimap. The map's own light is always on.",
        "Over the picture: the standing (Neuro Brawl: the top three, Monster Hunt: time, objectives, deaths, monsters), the last kills and UT's announcements like First Blood, Head Shot and Multi Kill.",
        "Names with health bars in a fixed size, a ring in the side's colour under every figure, bosses with their health, powerups glowing, the traits playing and what each bot is up to.",
        'Cameras: auto now picks the fights (also against monsters and bosses) and says why, shows who killed the one you follow, keeps out of walls; new overview camera. Click a figure, a name, the minimap or a player chip to follow (keys 1-9, Tab, C, F).',
        'Replays: marks for kills, power items, traits and objectives on the time bar, kill before/after, slow motion, and the same shots, weapons and health as live (games from now on). Times in the feed, the trait episodes and the momentum chart jump the replay there; "Share moment" copies a link to it.',
        'Live: replay the last 10 seconds. 2D: signs for the items, zoom with the wheel, trails, a click highlights a player.',
      ],
    },
    de: {
      title: 'Live-Karte: die neue Bühne',
      items: [
        'Schüsse: Schock- und Scharfschützengewehr feuern einzelne Strahlen, die sofort verblassen – einer pro Schuss statt einem Strahl, solange der Abzug gedrückt ist. Mit Mod 0.32.0 zählen die Server jeden Schuss.',
        'Vollbild und ein Menü für Namen, Umrisse hinter Wänden, Bot-Gedanken, Stand und Ansagen, Minimap. Das Licht der Map gilt immer.',
        'Im Bild: der Stand (Neuro Brawl: die ersten drei, Monster Hunt: Zeit, Ziele, Tode, Monster), die letzten Kills und UTs Ansagen wie First Blood, Head Shot und Multi Kill.',
        'Namen mit Lebensbalken in fester Größe, ein Ring in der Seitenfarbe unter jeder Figur, Bosse mit ihrem Leben, leuchtende Powerups, die laufenden Traits und was jeder Bot gerade vorhat.',
        'Kameras: Auto sucht jetzt die Gefechte (auch gegen Monster und Bosse) und sagt warum, zeigt, wer den Verfolgten erwischt hat, und bleibt vor Wänden; neue Kamera „Übersicht“. Figur, Name, Minimap oder Spieler-Chip anklicken = folgen (Tasten 1–9, Tab, C, F).',
        'Wiedergabe: Marker für Kills, Power-Items, Traits und Ziele auf der Zeitleiste, Kill davor/danach, Zeitlupe und dieselben Schüsse, Waffen und Lebenswerte wie live (Spiele ab jetzt). Zeiten im Feed, die Trait-Episoden und der Momentum-Chart springen in der Wiedergabe dorthin; „Moment teilen“ kopiert einen Link dazu.',
        'Live: die letzten 10 Sekunden noch einmal. 2D: Zeichen für die Items, Zoom mit dem Mausrad, Spuren, ein Klick hebt einen Spieler hervor.',
      ],
    },
  },
  {
    id: 413,
    date: '2026-12-02',
    en: {
      title: 'Dream Team cups and lineup',
      items: [
        'A team entered in a cup whose lineup no longer fits its rules - say two bots developed past the cup\'s skill cap and too few may play - now leaves the cup at once instead of holding a place until the draw: the ticket goes back and you get a direct message saying why. With "enter automatically" it enters again once the lineup fits.',
        'The cards of the lineup board are all as tall as the tallest in their row, traits or not.',
      ],
    },
    de: {
      title: 'Dream-Team-Cups und Aufstellung',
      items: [
        'Passt die Aufstellung eines angemeldeten Teams nicht mehr zu den Regeln eines Cups – etwa weil zwei Bots über das Skill-Limit gewachsen sind und zu wenige spielen dürfen –, wird es jetzt sofort abgemeldet, statt bis zur Auslosung einen Platz zu belegen: Das Ticket kommt zurück, und eine Direktnachricht sagt dir, warum. Mit „Automatisch anmelden“ ist es wieder dabei, sobald die Aufstellung passt.',
        'Die Karten der Aufstellung sind in jeder Reihe gleich hoch, ob mit Traits oder ohne.',
      ],
    },
  },
  {
    id: 411,
    date: '2026-12-02',
    en: {
      title: 'Neuro Brawl replay',
      items: [
        'After a Neuro Brawl its page leads to the match: "To the match & replay" under the result shows the live map (2D/3D replay), the feed and the final standing.',
        'The rows of the hall of fame and the calendar entry of a brawl that was played lead there too.',
      ],
    },
    de: {
      title: 'Neuro Brawl zum Nachschauen',
      items: [
        'Nach einem Neuro Brawl führt seine Seite zum Match: „Zum Match & zur Wiedergabe“ unter dem Ergebnis zeigt die Live-Karte (Wiedergabe 2D/3D), den Feed und den Endstand.',
        'Auch die Zeilen der Ruhmeshalle und der Kalendereintrag eines gespielten Brawls führen dorthin.',
      ],
    },
  },
  {
    id: 407,
    date: '2026-12-01',
    en: {
      title: 'Neuro Brawl live in Matches',
      items: [
        "While a Neuro Brawl runs, its tile under Matches shows the standing of all bots instead of a pairing: how many are still in (or the leader's kills) and the three best in the colours of the live map.",
      ],
    },
    de: {
      title: 'Neuro Brawl live unter Matches',
      items: [
        'Während ein Neuro Brawl läuft, zeigt seine Kachel unter Matches den Stand aller Bots statt einer Paarung: wie viele noch im Spiel sind (oder die Kills des Führenden) und die drei Besten in den Farben der Live-Karte.',
      ],
    },
  },
  {
    id: 406,
    date: '2026-12-01',
    en: {
      title: 'Neuro Brawl: its own tournament page, no bets',
      items: [
        "The tournament page of a Neuro Brawl is now the event's: countdown or live state, rules, the field in the colours of the live map, the prizes and, afterwards, the podium with every place. No bracket, table or next matches any more.",
        'The Neuro Brawl takes no bets. Bets that could be placed on it by mistake have been removed: they count neither as a win nor as a loss, the stake is free again.',
      ],
    },
    de: {
      title: 'Neuro Brawl: eigene Turnierseite, keine Wetten',
      items: [
        'Die Turnierseite eines Neuro Brawls ist jetzt die des Events: Countdown oder Live-Zustand, Regeln, das Feld in den Farben der Live-Karte, die Prämien und danach das Podium mit allen Plätzen. Kein Bracket, keine Tabelle, keine nächsten Matches mehr.',
        'Auf den Neuro Brawl gibt es keine Wetten. Wetten, die versehentlich darauf möglich waren, sind entfernt: Sie zählen weder als Gewinn noch als Verlust, der Einsatz ist wieder frei.',
      ],
    },
  },
  {
    id: 405,
    date: '2026-12-01',
    en: {
      title: 'Skill and rating limits for cups',
      items: [
        'Dream Team cups can now limit every bot: highest skill (the number on the bot card) and highest rating (as the match shows it). The cups page shows the limits.',
        'They count at the start with your bots as they are then: a bot developed past the limit after the sign-up does not play - the next one of your lineup or bench takes its place. The bots that fill the bracket keep to the limits too.',
      ],
    },
    de: {
      title: 'Skill- und Rating-Grenzen für Cups',
      items: [
        'Dream-Team-Cups können jetzt jeden Bot begrenzen: höchster Skill (die Zahl auf der Bot-Karte) und höchstes Rating (wie im Match angezeigt). Die Cups-Seite zeigt die Grenzen.',
        'Sie gelten zum Start mit deinen Bots, wie sie dann sind: Ein Bot, der nach der Anmeldung über die Grenze entwickelt wurde, spielt nicht – der Nächste aus Aufstellung oder Bank rückt nach. Auch die Bots, die das Bracket auffüllen, halten sich an die Grenzen.',
      ],
    },
  },
  {
    id: 404,
    date: '2026-12-01',
    en: {
      title: 'Neuro Brawl in Matches',
      items: [
        "The week's Neuro Brawl stands under Up next in Matches as soon as it is planned, in its own volt style; before the field is set the row leads to the event page.",
        'New category Event in Matches and in the archive: it shows the Neuro Brawl; DT cups no longer include it.',
      ],
    },
    de: {
      title: 'Neuro Brawl unter Matches',
      items: [
        'Der Neuro Brawl der Woche steht unter Matches bei „Als Nächstes“, sobald er geplant ist – im eigenen Volt-Stil; bevor das Feld steht, führt die Zeile zur Event-Seite.',
        'Neue Kategorie „Event“ unter Matches und im Archiv: Sie zeigt den Neuro Brawl; DT-Cups enthalten ihn nicht mehr.',
      ],
    },
  },
  {
    id: 403,
    date: '2026-12-01',
    en: {
      title: 'Neuro Brawl: reminders, records, badge',
      items: [
        'Half an hour before the field is set you get a reminder on Discord (with direct messages on); at the lock the channel shows the field, and whoever did not get a place this time hears it directly.',
        "Every bot keeps its Neuro Brawl record on its page: brawls, wins, podiums, best place and the last five. The yearbook lists each season's brawl winners.",
        'In Matches a brawl carries its own volt badge, and Only mine finds it when your bot is in.',
      ],
    },
    de: {
      title: 'Neuro Brawl: Erinnerung, Bilanz, Badge',
      items: [
        'Eine halbe Stunde bevor das Feld steht, erinnert dich Discord (bei aktiven Direktnachrichten); beim Festlegen zeigt der Kanal das Feld, und wer diesmal keinen Platz bekommen hat, erfährt es direkt.',
        'Jeder Bot führt seine Neuro-Brawl-Bilanz auf seiner Seite: Brawls, Siege, Podien, bester Platz und die letzten fünf. Das Jahrbuch listet die Brawl-Sieger der Season.',
        'Unter Matches trägt ein Brawl sein eigenes Volt-Badge, und „Nur meine“ findet ihn, wenn dein Bot dabei ist.',
      ],
    },
  },
  {
    id: 400,
    date: '2026-12-01',
    mod: '0.31.0',
    en: {
      title: 'Neuro Brawl: the weekly free for all',
      items: [
        'Once a week every manager sends one bot into a free for all - deathmatch or last man standing, 8 to 16 bots, about 40 minutes. The time is drawn at the start of the week; you find it under Cups › Neuro Brawl, on the hub, in the calendar and on Discord.',
        'Your team is in automatically with the first bot of its deathmatch lineup; pick another bot or leave until an hour before the start. With more teams than places the places go fairly, AI managers play too, filler bots take the rest (they cannot win).',
        'The three best managers win a big prize that follows the economy (40, 15 and 8 % of the median net worth), braked for the rich; the bots lose 6 stamina and gain experience. No bets.',
        'Watch it live like every match: the standing of every bot with lives or kills, each bot in its own colour on the live map and in the feed, the podium at the end.',
      ],
    },
    de: {
      title: 'Neuro Brawl: das wöchentliche Jeder-gegen-jeden',
      items: [
        'Einmal pro Woche schickt jeder Manager einen Bot in ein Jeder-gegen-jeden – Deathmatch oder Last Man Standing, 8 bis 16 Bots, etwa 40 Minuten. Der Termin wird zu Beginn der Woche gelost; du findest ihn unter Cups › Neuro Brawl, im Hub, im Kalender und in Discord.',
        'Dein Team ist automatisch mit dem ersten Bot seiner Deathmatch-Aufstellung dabei; bis eine Stunde vor dem Start wählst du einen anderen Bot oder meldest dich ab. Bei mehr Teams als Plätzen wird fair vergeben, KI-Manager spielen mit, Füllbots füllen auf (sie können nichts gewinnen).',
        'Die drei besten Manager gewinnen eine große Prämie, die der Wirtschaft folgt (40, 15 und 8 % des Median-Vermögens), für Reiche gebremst; die Bots verlieren 6 Ausdauer und bekommen Erfahrung. Keine Wetten.',
        'Live zuschauen wie bei jedem Match: die Rangliste aller Bots mit Leben oder Kills, jeder Bot in eigener Farbe auf der Live-Karte und im Feed, am Ende das Podium.',
      ],
    },
  },
  {
    id: 394,
    date: '2026-12-01',
    en: {
      title: 'Your standing in full cups',
      items: [
        'Cups with more teams than places show your standing now on the cups page, the tournament page and in Matches: "in, place 3 of 8" or "next in line 2". The round "?" explains how the places are given.',
        'After the start you get a direct message on Discord (if direct messages are on): your team is in, or others had their turn this time - then you are further ahead in the next cup.',
      ],
    },
    de: {
      title: 'Dein Stand in vollen Cups',
      items: [
        'Cups mit mehr Teams als Plätzen zeigen auf der Cups-Seite, der Turnierseite und unter Matches deinen Stand jetzt: „dabei · Platz 3 von 8“ oder „Nachrücker 2“. Das runde „?“ erklärt, wie die Plätze vergeben werden.',
        'Nach dem Start bekommst du eine Direktnachricht in Discord (wenn Direktnachrichten an sind): Dein Team ist dabei – oder diesmal waren andere an der Reihe, dann stehst du beim nächsten Cup weiter vorn.',
      ],
    },
  },
  {
    id: 392,
    date: '2026-11-30',
    en: {
      title: 'Fair places in Dream Team cups',
      items: [
        'More teams may enter a cup than it has places: the places are given at the start. Whoever got fewer cups than their fair share so far comes first, a tie goes by lot. When you enter no longer matters.',
        'Players always come before AI teams. "Enter automatically" works as before, you need to do nothing; a team not drawn this time is further ahead next time.',
      ],
    },
    de: {
      title: 'Faire Plätze in Dream-Team-Cups',
      items: [
        'Es können sich mehr Teams anmelden, als ein Cup Plätze hat: Die Plätze werden beim Start vergeben. Wer bisher weniger Cups bekommen hat, als ihm zusteht, kommt zuerst, bei Gleichstand entscheidet das Los. Wann du dich anmeldest, zählt nicht mehr.',
        'Spieler gehen immer vor KI-Teams. „Automatisch anmelden“ funktioniert wie bisher, du musst nichts tun; wer diesmal nicht ausgelost wird, steht beim nächsten Mal weiter vorn.',
      ],
    },
  },
  {
    id: 391,
    date: '2026-11-30',
    en: {
      title: 'What the values do',
      items: [
        'Bot window and team founding: "What the values do" explains skill, accuracy, strafing and alertness and shows for your bot what a skill step brings compared with all values at 100.',
      ],
    },
    de: {
      title: 'Was die Werte bringen',
      items: [
        'Bot-Fenster und Teamgründung: „Was die Werte bringen“ erklärt Skill, Accuracy, Strafing und Alertness und zeigt für deinen Bot, was ein Skill-Schritt im Vergleich zu allen Werten auf 100 bringt.',
      ],
    },
  },
  {
    id: 390,
    date: '2026-11-30',
    en: {
      title: 'Enter automatically, also later',
      items: [
        'With "enter automatically" your team now also enters cups it could not play when they opened, as soon as it can (enough bots, within the limits). A cup you leave by hand stays left.',
      ],
    },
    de: {
      title: 'Automatisch anmelden, auch später',
      items: [
        'Mit „Automatisch anmelden“ meldet sich dein Team jetzt auch bei Cups an, die es beim Öffnen noch nicht spielen konnte – sobald es geht (genug Bots, innerhalb der Grenzen). Einen Cup, den du selbst verlässt, lässt es aus.',
      ],
    },
  },
  {
    id: 389,
    date: '2026-11-30',
    mod: '0.30.0',
    en: {
      title: 'Items on the live map',
      items: [
        'Live map: taken items fade in 2D; amp, belt, armour and keg show a ring and the seconds until they are back. In 3D the items lie with their UT models and disappear while they are away. Replays show it too.',
      ],
    },
    de: {
      title: 'Items auf der Live-Karte',
      items: [
        'Live-Karte: Genommene Items werden in 2D blass; Amp, Gürtel, Rüstung und Keg zeigen einen Ring und die Sekunden bis zum Respawn. In 3D liegen die Items mit ihren UT-Modellen und fehlen, solange sie weg sind. Auch in der Wiedergabe.',
      ],
    },
  },
  {
    id: 387,
    date: '2026-11-30',
    en: {
      title: 'More challenges against each other',
      items: [
        'Two managers can now play up to 4 challenges against each other per day (before: 2 a week). The day of the start counts.',
      ],
    },
    de: {
      title: 'Mehr Challenges gegeneinander',
      items: [
        'Zwei Manager können jetzt bis zu 4 Challenges pro Tag gegeneinander spielen (vorher 2 pro Woche). Es zählt der Tag des Starts.',
      ],
    },
  },
  {
    id: 386,
    date: '2026-11-30',
    en: {
      title: 'Welcome to the Dream Team',
      items: [
        'New players are welcomed once and led to the Dream Team; the menu marks it until you have founded your team.',
      ],
    },
    de: {
      title: 'Willkommen im Dream Team',
      items: [
        'Neue Spieler werden einmal begrüßt und zum Dream Team geführt; das Menü markiert es, bis du dein Team gegründet hast.',
      ],
    },
  },
  {
    id: 385,
    date: '2026-11-30',
    en: {
      title: 'Pick your bots, analysis in cups',
      items: [
        "Cups and challenges: choose which bots play (Matches, Cups, the cup's page, Challenges). Picked bots play first, tired ones too; free places come from your lineup. One click takes your current lineup.",
        'Matches › Coming up shows which of your bots play each cup you entered.',
        "Analysis room: before every cup match the cup's page shows your next opponent's lineup and both strengths.",
        'Matches: Dream Team cups of teams count the entered teams again.',
      ],
    },
    de: {
      title: 'Bots wählen, Analyse im Cup',
      items: [
        'Cups und Challenges: Wähle, welche Bots spielen (Matches, Cups, Cup-Seite, Challenges). Gewählte Bots spielen zuerst, auch müde; freie Plätze füllt deine Aufstellung. Ein Klick übernimmt deine aktuelle Aufstellung.',
        'Matches › Als Nächstes zeigt bei jedem Cup, in dem du dabei bist, welche deiner Bots spielen.',
        'Analyse-Raum: Vor jedem Cup-Match zeigt die Cup-Seite die Aufstellung deines nächsten Gegners und die Stärke beider Seiten.',
        'Matches: Team-Cups im Dream Team zählen die angemeldeten Teams wieder.',
      ],
    },
  },
  {
    id: 382,
    date: '2026-11-30',
    mod: '0.29.0',
    en: {
      title: 'Live map: deaths and hits',
      items: [
        'Where a player dies the map shows a skull (2D), in 3D the body bursts into gibs with blood.',
        "Hits rise as numbers over the players' heads, big hits in red - live and in replays.",
        'The numbers need the new mod version on the game servers; until then the map shows the deaths only.',
      ],
    },
    de: {
      title: 'Live-Karte: Tode und Treffer',
      items: [
        'Wo ein Spieler stirbt, zeigt die Karte einen Totenschädel (2D), in 3D zerplatzt der Körper mit Blut und Gibs.',
        'Treffer steigen als Zahlen über den Köpfen auf, große Treffer rot – live und in Wiedergaben.',
        'Die Zahlen brauchen die neue Mod-Version auf den Spielservern; bis dahin zeigt die Karte nur die Tode.',
      ],
    },
  },
  {
    id: 380,
    date: '2026-11-30',
    en: {
      title: 'Cup live page, match statistics',
      items: [
        'The box to join the server now sits right under the live match, for every server and with all hints (Linux, token); the second box on the right is gone.',
        'The bets of the match shown get a card of their own under it: full names, the biggest bets first, all of them on demand.',
        'After a game the statistics are a table per team: frags, share, headshots, spree, multi kills and damage; weapon, first blood and items under the name.',
        'My team: the lineup comes first, the stamina right below it.',
      ],
    },
    de: {
      title: 'Cup-Live-Seite, Spielstatistik',
      items: [
        'Der Kasten zum Verbinden steht jetzt direkt unter dem Live-Match, für jeden Server und mit allen Hinweisen (Linux, Token); der zweite Kasten rechts ist weg.',
        'Die Wetten des gezeigten Matches bekommen darunter eine eigene Karte: volle Namen, die größten Einsätze zuerst, alle auf Wunsch.',
        'Nach einem Spiel ist die Statistik eine Tabelle je Team: Frags, Anteil, Headshots, Serie, Multikills und Schaden; Waffe, First Blood und Items unter dem Namen.',
        'Mein Team: Die Aufstellung kommt zuerst, die Ausdauer direkt darunter.',
      ],
    },
  },
  {
    id: 377,
    date: '2026-11-29',
    en: {
      title: 'Download your data, delete your account',
      items: [
        'Account › Your data: download everything the website stores about you as one file.',
        'Want your account deleted? Write to the address there: your personal details are removed and your names become neutral everywhere; results in brackets and tables stay without your name.',
      ],
    },
    de: {
      title: 'Deine Daten herunterladen, Konto löschen lassen',
      items: [
        'Konto › Deine Daten: Lade alles, was die Website über dich speichert, als eine Datei herunter.',
        'Konto löschen lassen? Schreib an die Adresse dort: Deine persönlichen Angaben werden entfernt und deine Namen überall neutral; Ergebnisse in Turnierbäumen und Tabellen bleiben ohne deinen Namen.',
      ],
    },
  },
  {
    id: 375,
    date: '2026-11-29',
    en: {
      title: 'Privacy policy, avatars without Discord',
      items: [
        'The footer links the privacy policy: what the website and the game servers store, why, for how long and what your rights are. It can be read without logging in.',
        'Avatars now come from the website itself: your browser no longer connects to Discord to show them.',
      ],
    },
    de: {
      title: 'Datenschutzerklärung, Profilbilder ohne Discord',
      items: [
        'Im Fußbereich steht jetzt die Datenschutzerklärung: was die Website und die Spielserver speichern, wozu, wie lange und welche Rechte du hast. Sie ist auch ohne Anmeldung lesbar.',
        'Profilbilder kommen jetzt von der Website selbst: dein Browser verbindet sich dafür nicht mehr mit Discord.',
      ],
    },
  },
  {
    id: 373,
    date: '2026-11-29',
    en: {
      title: 'Dream Team: stamina at a glance, rest automatically',
      items: [
        'My team has a Stamina card right above the lineup: every bot with its stamina, the tired limit marked, what it will have at your next game and how many games it stays fit – plus when the next market day brings +30.',
        'Rest one bot or all tired bots at once, up to a target you choose (just fit, 60, 80 or 100) – the price is on the button.',
        'New: Rest automatically. Right before each draw (cup, league game, challenge) tired bots that would play rest up to your target – within a daily limit and never below your rescue floor. Stamina only counts at the draw, so nothing is bought that a market day brings free.',
        'The history shows every change: each game, market day and rest, with the tournament. In the bot details stamina has its own tab.',
      ],
    },
    de: {
      title: 'Dream Team: Ausdauer auf einen Blick, Auto-Erholen',
      items: [
        'Mein Team hat eine Karte Ausdauer direkt über der Aufstellung: jeder Bot mit seiner Ausdauer, die Müdigkeitsgrenze markiert, was er beim nächsten Einsatz hat und wie viele Spiele er fit bleibt – dazu, wann der nächste Markttag +30 bringt.',
        'Einen Bot oder alle müden auf einmal erholen, bis zu einem Ziel deiner Wahl (gerade fit, 60, 80 oder 100) – der Preis steht auf dem Knopf.',
        'Neu: Auto-Erholen. Direkt vor jedem Auslosen (Cup, Ligaspiel, Challenge) erholen sich müde Bots, die spielen würden, bis zu deinem Ziel – im Tageslimit und nie unter deine Rettungsgrenze. Ausdauer zählt nur beim Auslosen, also wird nichts gekauft, was ein Markttag gratis bringt.',
        'Der Verlauf zeigt jede Änderung: jedes Spiel, jeden Markttag, jedes Erholen, mit dem Turnier. In den Bot-Details hat Ausdauer einen eigenen Reiter.',
      ],
    },
  },
  {
    id: 370,
    date: '2026-11-29',
    en: {
      title: 'Live map without the long wait, Xan and Warboss in colour',
      items: [
        'The live map no longer runs 7–8 seconds behind: the positions came in bursts on their way to the browser – they now arrive as they happen.',
        'Xan Mk II and Warboss bots show their textures in the bot preview and on the live map, in their team colours.',
        'In the Eyes view the weapon now only hints at the steps.',
      ],
    },
    de: {
      title: 'Live-Karte ohne lange Verzögerung, Xan und Warboss in Farbe',
      items: [
        'Die Live-Karte läuft nicht mehr 7–8 Sekunden hinterher: Die Positionen kamen auf dem Weg zum Browser in Schüben an – jetzt kommen sie, wie sie passieren.',
        'Bots mit Xan Mk II und Warboss zeigen in der Bot-Vorschau und auf der Live-Karte ihre Texturen, in ihren Teamfarben.',
        'In der Ego-Sicht deutet die Waffe die Schritte nur noch an.',
      ],
    },
  },
  {
    id: 367,
    date: '2026-11-29',
    mod: '0.28.1',
    en: {
      title: 'Live map: bosses as big as in the game',
      items: [
        'Monsters the map maker made special – a boss three times as big, with its own skin – now look like that in 3D, not like any monster of their kind.',
        'In the Eyes view the weapon sways half as much while running.',
      ],
    },
    de: {
      title: 'Live-Karte: Bosse so groß wie im Spiel',
      items: [
        'Monster, die der Mapper besonders gemacht hat – ein Boss dreimal so groß, mit eigenem Skin –, sehen in 3D jetzt auch so aus und nicht wie jedes andere Monster ihrer Art.',
        'In der Ego-Sicht schwingt die Waffe beim Laufen nur noch halb so stark.',
      ],
    },
  },
  {
    id: 365,
    date: '2026-11-29',
    en: {
      title: 'No more freeze at the end of a game, connect per match',
      items: [
        'The website stood still for a few seconds whenever a game ended or a tournament was seeded or started – live maps and pages froze for everybody. It no longer does.',
        'The match page shows the console command for the server that plays the match – also when it runs on an extra server.',
      ],
    },
    de: {
      title: 'Kein Einfrieren mehr am Spielende, Verbinden je Match',
      items: [
        'Die Website stand jedes Mal ein paar Sekunden still, wenn ein Spiel endete oder ein Turnier gesetzt oder gestartet wurde – Live-Karten und Seiten froren für alle ein. Das ist behoben.',
        'Die Match-Seite zeigt den Konsolenbefehl für den Server, auf dem das Match läuft – auch wenn es ein Zusatz-Server ist.',
      ],
    },
  },
  {
    id: 363,
    date: '2026-11-29',
    mod: '0.28.0',
    en: {
      title: 'Live map: health, armour, ammo, traits and the weapon in hand',
      items: [
        'Following a player in 3D you now see their health, armour and the ammo of the weapon held, their powerups and the Dream Team traits active right now – in step with the picture.',
        'In the Eyes view the weapon is held in front of you like in the game, swaying while running and firing with its animation.',
      ],
    },
    de: {
      title: 'Live-Karte: Leben, Rüstung, Munition, Traits und die Waffe vor Augen',
      items: [
        'Wer in 3D einem Spieler folgt, sieht jetzt sein Leben, seine Rüstung und die Munition der Waffe in der Hand, seine Powerups und die Dream-Team-Traits, die gerade wirken – passend zum Bild.',
        'In der Ego-Sicht hält man die Waffe wie im Spiel vor sich – sie schwingt beim Laufen mit und feuert mit ihrer Animation.',
      ],
    },
  },
  {
    id: 360,
    date: '2026-11-29',
    en: {
      title: 'Live map: replay right after the game',
      items: [
        'When a game ends, the live map turns into its replay in the same view – the 3D map keeps its textures and the players their models, no reload needed.',
        'Fire, water and other moving textures show in their colours instead of grey.',
        'On phones the players to follow scroll inside the map card instead of pushing the page wide.',
        'When the connection stalls now and then, the map plays a few seconds behind instead of freezing each time (it says so under the map).',
      ],
    },
    de: {
      title: 'Live-Karte: Wiedergabe direkt nach dem Spiel',
      items: [
        'Endet ein Spiel, wird die Live-Karte in derselben Ansicht zur Wiedergabe – die 3D-Map behält ihre Texturen, die Spieler ihre Modelle, ohne Neuladen.',
        'Feuer, Wasser und andere bewegte Texturen erscheinen in ihren Farben statt grau.',
        'Am Handy lassen sich die Spieler zum Folgen innerhalb der Karte wischen, statt die Seite zu verbreitern.',
        'Stockt die Verbindung zeitweise, läuft die Karte ein paar Sekunden hinterher, statt jedes Mal einzufrieren (der Hinweis steht unter der Karte).',
      ],
    },
  },
  {
    id: 355,
    date: '2026-11-28',
    en: {
      title: 'Live map: shots like in the game',
      items: [
        'Every weapon fires with its own look: the violet shock beam and ball, the green pulse lightning, tracers of minigun and enforcer, rockets and grenades with smoke, glowing flak, spinning ripper blades, bio goo and the redeemer – with explosions where they hit, the shock combo included.',
      ],
    },
    de: {
      title: 'Live-Karte: Schüsse wie im Spiel',
      items: [
        'Jede Waffe schießt mit eigenem Aussehen: der violette Schock-Strahl und -Ball, der grüne Pulse-Blitz, Leuchtspuren von Minigun und Enforcer, Raketen und Granaten mit Rauch, glühende Flak, rotierende Ripper-Klingen, Bio-Schleim und der Redeemer – mit Explosionen beim Einschlag, auch die Shock-Combo.',
      ],
    },
  },
  {
    id: 354,
    date: '2026-11-28',
    mod: '0.27.0',
    en: {
      title: 'Live map 3D: weapons and monsters',
      items: [
        'The box at the top left names the player the camera follows and the weapon they hold; the players carry their weapon in the hand.',
        'Monster Hunt: the monsters show with their real models and skins instead of balls.',
      ],
    },
    de: {
      title: 'Live-Karte 3D: Waffen und Monster',
      items: [
        'Die Leiste oben links nennt den Spieler, dem die Kamera folgt, und die Waffe, die er trägt; die Spieler halten ihre Waffe in der Hand.',
        'Monster Hunt: Die Monster erscheinen mit ihren echten Modellen und Skins statt als Kugeln.',
      ],
    },
  },
  {
    id: 352,
    date: '2026-11-28',
    en: {
      title: 'Xan Mk II and Warboss with their models',
      items: [
        'Bots of the SkeletalChars models (Xan Mk II, Warboss) now wear their real model with skin and animations in the 3D live map and the look preview, instead of a plain figure.',
      ],
    },
    de: {
      title: 'Xan Mk II und Warboss mit ihren Modellen',
      items: [
        'Bots mit den SkeletalChars-Modellen (Xan Mk II, Warboss) tragen in der 3D-Live-Karte und in der Look-Vorschau jetzt ihr echtes Modell mit Skin und Animationen statt einer schlichten Figur.',
      ],
    },
  },
  {
    id: 351,
    date: '2026-11-28',
    en: {
      title: 'Live map: lifts and doors everywhere',
      items: [
        'Lifts and doors now also show on the 2D map, live where they are, and in the replays after a game (2D and 3D).',
      ],
    },
    de: {
      title: 'Live-Karte: Lifte und Türen überall',
      items: [
        'Lifte und Türen erscheinen jetzt auch auf der 2D-Karte, live dort, wo sie gerade sind, und in den Wiedergaben nach einem Spiel (2D und 3D).',
      ],
    },
  },
  {
    id: 350,
    date: '2026-11-28',
    en: {
      title: 'Live map: smoother, steadies itself',
      items: [
        'The live map no longer stutters when the page hangs for a moment (models loading, several tabs): it plays the positions on the server’s clock with a buffer that adapts and catches up by itself – no reload needed. A stream that falls silent is opened again.',
        'Admins: Settings › Bots & live › Diagnostics keeps a file per game with what server, website and the watching browsers measured – download it when the map stutters.',
      ],
    },
    de: {
      title: 'Live-Karte: flüssiger, fängt sich selbst',
      items: [
        'Die Live-Karte ruckelt nicht mehr, wenn die Seite kurz hängt (Modelle laden, mehrere Tabs): Sie spielt die Positionen nach der Uhr des Servers mit einem Puffer, der sich anpasst und selbst nachregelt – ohne Neuladen. Ein verstummter Stream wird neu geöffnet.',
        'Admins: Einstellungen › Bots & Live › Diagnose hält je Spiel eine Datei mit den Messwerten von Server, Website und zuschauenden Browsern – herunterladen, wenn die Karte ruckelt.',
      ],
    },
  },
  {
    id: 349,
    date: '2026-11-28',
    mod: '0.26.0',
    en: {
      title: 'Live map 3D: lifts and doors',
      items: [
        'The 3D view shows lifts and doors where they are and moves them live with the game.',
      ],
    },
    de: {
      title: 'Live-Karte 3D: Lifte und Türen',
      items: [
        'Die 3D-Ansicht zeigt Lifte und Türen dort, wo sie gerade sind, und bewegt sie live mit dem Spiel.',
      ],
    },
  },
  {
    id: 348,
    date: '2026-11-28',
    en: {
      title: 'Spontaneous challenges',
      items: [
        'A challenge can now start the same evening: starts up to 10 minutes away can still be booked (marked dashed). The other team answers until then; AI managers within a few minutes.',
      ],
    },
    de: {
      title: 'Spontane Challenges',
      items: [
        'Eine Challenge kann jetzt noch am selben Abend starten: Termine bis 10 Minuten vorher sind noch buchbar (gestrichelt markiert). Das andere Team antwortet bis dahin, KI-Manager innerhalb weniger Minuten.',
      ],
    },
  },
  {
    id: 347,
    date: '2026-11-28',
    mod: '0.25.0',
    en: {
      title: 'Live map: shots',
      items: [
        "The live map shows shots in 2D and 3D: beams of shock rifle, sniper, minigun, enforcer and pulse gun in the shooter's colour, and rockets, grenades, flak and other projectiles in flight.",
      ],
    },
    de: {
      title: 'Live-Karte: Schüsse',
      items: [
        'Die Live-Karte zeigt Schüsse in 2D und 3D: Strahlen von Shock Rifle, Sniper, Minigun, Enforcer und Pulse Gun in der Farbe des Schützen sowie fliegende Raketen, Granaten, Flak und andere Geschosse.',
      ],
    },
  },
  {
    id: 346,
    date: '2026-11-28',
    en: {
      title: 'Challenges 1 on 1 start',
      items: [
        'In 1-on-1 challenges both bots now come onto the server; before, the match waited on an empty server.',
      ],
    },
    de: {
      title: 'Challenges 1 gegen 1 starten',
      items: [
        'In Challenges 1 gegen 1 kommen beide Bots jetzt auf den Server; vorher wartete das Match auf einem leeren Server.',
      ],
    },
  },
  {
    id: 345,
    date: '2026-11-28',
    en: {
      title: 'Live map 3D: all textures',
      items: [
        'Maps like Nali Village, Grinder or Koos Galleon show their textures in 3D: textures from older Unreal packages, fire and water now load.',
        'Next to strong lights the map no longer burns out to white.',
      ],
    },
    de: {
      title: 'Live-Karte 3D: alle Texturen',
      items: [
        'Maps wie Nali Village, Grinder oder Koos Galleon zeigen in 3D ihre Texturen: Texturen aus älteren Unreal-Paketen, Feuer und Wasser werden jetzt geladen.',
        'Neben starken Lichtern brennt die Map nicht mehr weiß aus.',
      ],
    },
  },
  {
    id: 344,
    date: '2026-11-28',
    en: {
      title: 'Live map 3D: real models',
      items: [
        'In the 3D view the bots wear their Unreal Tournament model and skin (in team games the team skin), players the standard model; whoever moves runs.',
      ],
    },
    de: {
      title: 'Live-Karte 3D: echte Modelle',
      items: [
        'In der 3D-Ansicht tragen die Bots ihr Unreal-Tournament-Modell und ihren Skin (in Teamspielen den Team-Skin), Spieler das Standardmodell; wer sich bewegt, rennt.',
      ],
    },
  },
  {
    id: 343,
    date: '2026-11-28',
    en: {
      title: 'Live map 3D: the light of the map',
      items: [
        'The 3D view lights the map with its own lights and the light of its zones (without shadows); the switch Light: Even gives the plain light from before.',
        'Maps whose textures came slowly or not at all no longer stay black: they show plain surfaces until their textures are there.',
      ],
    },
    de: {
      title: 'Live-Karte 3D: das Licht der Map',
      items: [
        'Die 3D-Ansicht beleuchtet die Map mit ihren eigenen Lichtern und dem Licht ihrer Zonen (ohne Schatten); der Schalter Licht: Gleichmäßig zeigt das schlichte Licht von vorher.',
        'Maps, deren Texturen langsam oder gar nicht kamen, bleiben nicht mehr schwarz: Sie zeigen einfarbige Flächen, bis die Texturen da sind.',
      ],
    },
  },
  {
    id: 342,
    date: '2026-11-28',
    en: {
      title: 'Live map in 3D (experimental)',
      items: [
        'The live map can switch between 2D and 3D: the map with its textures and everybody as a figure in team colours, live and in the replay.',
        'Cameras: Auto follows the action, Follow and Eyes stay with a player you pick, Free lets you fly around the map.',
        'Still simplified: an even light, no lifts and doors, no shots.',
      ],
    },
    de: {
      title: 'Live-Karte in 3D (experimentell)',
      items: [
        'Die Live-Karte lässt sich zwischen 2D und 3D umschalten: die Map mit ihren Texturen und alle Spieler als Figuren in Teamfarben, live und in der Wiedergabe.',
        'Kameras: Auto folgt dem Geschehen, Folgen und Ego bleiben bei einem Spieler deiner Wahl, Frei lässt dich um die Map fliegen.',
        'Noch vereinfacht: gleichmäßiges Licht, keine Lifte und Türen, keine Schüsse.',
      ],
    },
  },
  {
    id: 341,
    date: '2026-11-28',
    mod: '0.24.0',
    en: {
      title: 'Live map (experimental)',
      items: [
        'Once switched on in the settings, the match page shows the map from above with everybody moving on it: team colours, where they look, who fires; in Monster Hunt also the monsters.',
        'Live a few times a second (20 s late while a human plays, like the live state) and after each game as a replay with play, speed and time.',
        'It is new and marked experimental: positions can lag or be missing on some maps.',
      ],
    },
    de: {
      title: 'Live-Karte (experimentell)',
      items: [
        'Sobald sie in den Einstellungen eingeschaltet ist, zeigt die Matchseite die Map von oben mit allen Spielern darauf: Teamfarben, Blickrichtung, wer schießt; im Monster Hunt auch die Monster.',
        'Live mehrmals pro Sekunde (20 s verzögert, solange ein Mensch spielt, wie die Live-Daten) und nach jedem Spiel als Wiedergabe mit Abspielen, Tempo und Zeit.',
        'Sie ist neu und als experimentell markiert: Auf manchen Maps können Positionen hängen oder fehlen.',
      ],
    },
  },
  {
    id: 340,
    date: '2026-11-27',
    en: {
      title: 'Challenge evenings everywhere, Monster Hunt splits',
      items: [
        'Matches: the challenges of a day fold into one challenge evening (with its main fight), live as one tile with all its games.',
        'A challenge’s page shows both teams, the format, the map, the stake and what the winner gets; while it runs, the other challenges of the evening are in the live list and the live bar.',
        'Monster Hunt live: every objective shows the split against the other run (green faster, red slower), and the run shows what is left to beat the season record of the map.',
      ],
    },
    de: {
      title: 'Challenge-Abende überall, Zwischenzeiten im Monster Hunt',
      items: [
        'Matches: Die Challenges eines Tages werden zu einem Challenge-Abend zusammengefasst (mit seinem Hauptkampf), live als eine Kachel mit allen Spielen.',
        'Die Seite einer Challenge zeigt beide Teams, Format, Map, Einsatz und was der Sieger bekommt; während sie läuft, stehen die anderen Challenges des Abends in der Live-Liste und der Live-Leiste.',
        'Monster Hunt live: Jedes Ziel zeigt die Zwischenzeit gegen den anderen Lauf (grün schneller, rot langsamer), und der Lauf zeigt, was zum Season-Rekord der Map fehlt.',
      ],
    },
  },
  {
    id: 339,
    date: '2026-11-27',
    en: {
      title: 'Dream Team: Challenges',
      items: [
        'New area Challenges: challenge another team (or everybody, or your league tier) to a match at a fixed time in the challenge window – deathmatch 1v1, 3v3 or 5v5, best of 1, 3 or 5, a map from the pool or a vote.',
        'Stakes from 0 (a friendly) up to the cap; both stakes are held until the match, the winner takes the pot less a 5 % fee. Answer with yes, no or a counter offer; after the match there is a rematch.',
        'An hour before the start the lineups are fixed and the bets open. Challenges tire your bots like a cup but bring no experience, game money or ranking points.',
        'Monster Hunt is the showcase: 5v5, one race, three difficulties, no fee – and whoever breaks the season record of the map gets the record bonus.',
        'Evenings with their main fight, your record with rivals, the record against a team on its card, the calendar and "For you" show what is on. The AI managers accept and challenge too.',
        'Discord: accepted challenges, bets and results (with upsets and new records) in the channel; a new challenge, the answer, the reminder before the lock and expiries as direct messages.',
        'Admins: Settings › Challenges with the window on the week next to the league evening – an overlap cannot be saved.',
      ],
    },
    de: {
      title: 'Dream Team: Challenges',
      items: [
        'Neuer Bereich Challenges: Fordere ein anderes Team (oder alle, oder deine Liga-Stufe) zu einem Match zu einem festen Termin im Challenge-Zeitraum heraus – Deathmatch 1v1, 3v3 oder 5v5, Best of 1, 3 oder 5, eine Map aus dem Pool oder Abstimmung.',
        'Einsatz von 0 (Freundschaftsspiel) bis zur Obergrenze; beide Einsätze liegen bis zum Match in Treuhand, der Sieger bekommt den Topf abzüglich 5 % Gebühr. Antworten mit Ja, Nein oder Gegenvorschlag; nach dem Match gibt es die Revanche.',
        'Eine Stunde vor dem Start stehen die Aufstellungen fest und die Wetten öffnen. Challenges kosten Ausdauer wie ein Cup, bringen aber keine Erfahrung, kein Spielgeld und keine Ranglistenpunkte.',
        'Monster Hunt ist der Showcase: 5v5, ein Rennen, drei Härtegrade, keine Gebühr – und wer den Season-Rekord der Map bricht, bekommt die Rekordprämie.',
        'Abende mit ihrem Hauptkampf, deine Bilanz mit Rivalen, die Bilanz gegen ein Team auf seiner Karte, der Kalender und „Für dich“ zeigen, was ansteht. Auch die KI-Manager nehmen an und fordern heraus.',
        'Discord: angenommene Challenges, Wetten und Ergebnisse (mit Überraschungen und neuen Rekorden) im Kanal; neue Challenge, Antwort, Erinnerung vor der Sperre und Ablauf als Direktnachricht.',
        'Admins: Einstellungen › Challenges mit dem Zeitraum auf der Woche neben dem Liga-Abend – eine Überschneidung lässt sich nicht speichern.',
      ],
    },
  },
  {
    id: 333,
    date: '2026-11-27',
    en: {
      title: 'Bot library: approvals in sight',
      items: [
        'Academy: a nominated bot says from which day an admin can approve it (the day after the season ends).',
        'Admins: nominations have their own tab in the moderation with a counter in the Administration menu; they stay over the season’s end until an admin decides.',
      ],
    },
    de: {
      title: 'Bot-Bibliothek: Freigaben im Blick',
      items: [
        'Akademie: Ein angemeldeter Bot zeigt, ab welchem Tag ein Admin ihn freigeben kann (der Tag nach dem Season-Ende).',
        'Admins: Nominierungen haben einen eigenen Reiter in der Moderation mit Zähler im Verwaltungsmenü; sie bleiben über das Season-Ende hinaus erhalten, bis ein Admin entscheidet.',
      ],
    },
  },
  {
    id: 332,
    date: '2026-11-27',
    en: {
      title: 'League settings tidied',
      items: [
        'Settings › Dream Team league: how many of the season’s last days the keeper choice is open can now be set (1–14).',
        'Server: "One server" or "Server pool – in parallel"; with the pool you see every server and can put it into the pool or take it out.',
        '"On this page" on the right like in the other tabs; the automatic map pool as chips; money table and cup bonus aligned.',
      ],
    },
    de: {
      title: 'Liga-Einstellungen aufgeräumt',
      items: [
        'Einstellungen › Dream-Team-Liga: An wie vielen letzten Tagen der Season die Keeper-Wahl offen ist, lässt sich jetzt einstellen (1–14).',
        'Server: „Ein Server“ oder „Server-Pool – parallel“; beim Pool siehst du jeden Server und nimmst ihn direkt in den Pool auf oder heraus.',
        '„Auf dieser Seite“ rechts wie in den anderen Reitern; der automatische Map-Pool als Chips; Geld-Tabelle und Cup-Bonus sauber ausgerichtet.',
      ],
    },
  },
  {
    id: 331,
    date: '2026-11-27',
    en: {
      title: 'Team links, potential and the last guides',
      items: [
        'League: team names in the table, on the matchday and in the Final Four lead to the team’s squad; the hub’s league card has "All teams".',
        'Another team’s bot details show its potential (a range until level 5).',
        'The administration pages have their "How it works" guide too.',
        'Page heads: key figures, the season select and the balance stay at the right again.',
      ],
    },
    de: {
      title: 'Team-Links, Potenzial und die letzten Anleitungen',
      items: [
        'Liga: Teamnamen in der Tabelle, am Spieltag und im Final Four führen zum Kader des Teams; die Liga-Karte im Hub hat „Alle Teams“.',
        'Die Bot-Details anderer Teams zeigen das Potenzial (bis Level 5 als Spanne).',
        'Auch die Verwaltungsseiten haben ihre Anleitung „So funktioniert’s“.',
        'Seitenköpfe: Kennzahlen, Season-Auswahl und Guthaben stehen wieder rechts.',
      ],
    },
  },
  {
    id: 328,
    date: '2026-11-27',
    en: {
      title: 'How it works, on the player pages too',
      items: [
        'Matches, tournament, match, calendar, statistics, shop and account now have the "How it works" button as well – in cyan.',
        'The tournament guide explains registering, connecting, how a match runs and betting; "How betting works" in the bets opens it right there.',
      ],
    },
    de: {
      title: 'So funktioniert’s – jetzt auch auf den Spielerseiten',
      items: [
        'Matches, Turnier, Match, Kalender, Statistiken, Shop und Konto haben jetzt auch den Knopf „So funktioniert’s“ – in Cyan.',
        'Die Turnier-Anleitung erklärt Anmelden, Verbinden, den Ablauf eines Matches und das Wetten; „So funktionieren Wetten“ bei den Wetten öffnet sie gleich dort.',
      ],
    },
  },
  {
    id: 327,
    date: '2026-11-27',
    en: {
      title: 'How it works, on every Dream Team page',
      items: [
        'Each Dream Team page has a "How it works" button in its head: one sentence, the key facts, a few steps and details to unfold.',
        'A dot marks a guide you have not opened yet.',
        'Links like "Stamina" on My team or "The rules in detail" on Trades open the guide right at that part.',
      ],
    },
    de: {
      title: 'So funktioniert’s – auf jeder Dream-Team-Seite',
      items: [
        'Jede Dream-Team-Seite hat oben einen Knopf „So funktioniert’s“: ein Satz, die wichtigsten Fakten, ein paar Schritte und Details zum Aufklappen.',
        'Ein Punkt markiert Anleitungen, die du noch nicht geöffnet hast.',
        'Links wie „So funktioniert Ausdauer“ unter Mein Team oder „Die Regeln im Detail“ beim Handel öffnen die Anleitung gleich an der richtigen Stelle.',
      ],
    },
  },
  {
    id: 326,
    date: '2026-11-27',
    en: {
      title: 'Bot details in tabs',
      items: [
        'My team: level, stamina and form stay on top of the bot details, everything else sits in four tabs – Development, Traits, Use, Manage.',
        'A dot shows where something is to do (points to spend, a free trait slot); the details open right there.',
        'Teams: click a bot card of another team to see its details, read only.',
      ],
    },
    de: {
      title: 'Bot-Details mit Reitern',
      items: [
        'Mein Team: Level, Ausdauer und Form stehen in den Bot-Details immer oben, alles andere in vier Reitern – Entwicklung, Traits, Einsatz, Verwalten.',
        'Ein Punkt zeigt, wo etwas zu tun ist (Punkte zu verteilen, ein freier Trait-Platz); die Details öffnen gleich dort.',
        'Teams: Ein Klick auf die Bot-Karte eines anderen Teams zeigt seine Details, nur lesend.',
      ],
    },
  },
  {
    id: 325,
    date: '2026-11-27',
    en: {
      title: 'New tournament, quicker',
      items: [
        'Admins: the form opens with name and date; the other sections show their settings in one line and open with "Change". "All sections open" is remembered.',
        'Date, registration and autostart sit in one row; the kind tiles show whether a season is running.',
        '"Server and tempo": one match after the other or several at once, each with how long the tournament takes at most, and which servers of the pool are online.',
        'Presets: save the settings under a name and apply them with one click; name and date stay. Every admin has their own.',
      ],
    },
    de: {
      title: 'Neues Turnier, schneller angelegt',
      items: [
        'Admins: Das Formular öffnet mit Name und Termin; die übrigen Abschnitte zeigen ihre Einstellungen in einer Zeile und öffnen mit „Ändern“. „Alle Abschnitte offen“ wird gemerkt.',
        'Termin, Anmeldung und automatischer Start stehen in einer Zeile; die Art-Kacheln zeigen, ob eine Season läuft.',
        '„Server und Tempo“: ein Match nach dem anderen oder mehrere gleichzeitig, jeweils mit der längsten Dauer des Turniers, dazu welche Pool-Server online sind.',
        'Vorlagen: Einstellungen unter einem Namen speichern und mit einem Klick übernehmen; Name und Termin bleiben. Jeder Admin hat seine eigenen.',
      ],
    },
  },
  {
    id: 323,
    date: '2026-11-27',
    en: {
      title: 'Trait cards at a glance',
      items: [
        'Packs: inventory, crafting and workshop in one card with tabs instead of three long lists.',
        'Search traits by name or effect, filter by category and rarity, on the crafting tab also by what you can craft now. The page remembers your filter.',
        'Crafting shows why a trait is locked (already in your inventory, scrap missing).',
        'Workshop: pick a card on the left, reroll or upgrade side by side with their costs. "Workshop" on a card in the inventory opens it there.',
        'New cards from a pack, a craft or the workshop are marked "New".',
      ],
    },
    de: {
      title: 'Trait-Karten im Überblick',
      items: [
        'Packs: Inventar, Craften und Werkstatt stehen in einer Karte mit Reitern statt in drei langen Listen.',
        'Traits nach Name oder Wirkung suchen, nach Kategorie und Seltenheit filtern, beim Craften auch nach „jetzt craftbar“. Die Seite merkt sich deinen Filter.',
        'Craften zeigt, warum ein Trait gesperrt ist (schon im Inventar, Schrott fehlt).',
        'Werkstatt: links die Karte wählen, rechts Neu würfeln und Aufwerten nebeneinander mit ihren Kosten. „Werkstatt“ an einer Inventar-Karte öffnet sie dort.',
        'Neue Karten aus Pack, Craften oder Werkstatt sind mit „Neu“ markiert.',
      ],
    },
  },
  {
    id: 322,
    date: '2026-11-27',
    en: {
      title: 'Live matches stay in view',
      items: [
        'Tournament page: the live match and its bets form one row; with many bets they scroll inside their box, names, pools and odds stay on top.',
        'Scroll down and a live bar stays under the header: score, clock, the matches being played to switch between and a way back up.',
        'Playing in the match shown? The live bar has a button that copies your connect command.',
        'Phones: the first bets of each side, all of them with one tap.',
      ],
    },
    de: {
      title: 'Live bleibt im Blick',
      items: [
        'Turnierseite: Live-Match und Wetten stehen in einer Zeile; bei vielen Wetten scrollen sie in ihrer Karte, Namen, Pool und Quoten bleiben oben.',
        'Beim Scrollen bleibt eine Live-Leiste unter dem Kopf: Stand, Uhr, die laufenden Matches zum Umschalten und der Weg zurück nach oben.',
        'Du spielst im gezeigten Match? Die Live-Leiste kopiert dir deinen Connect-Befehl.',
        'Handy: die ersten Wetten jeder Seite, alle mit einem Tipp.',
      ],
    },
  },
  {
    id: 321,
    date: '2026-11-27',
    en: {
      title: 'Packs keep their surprise',
      items: [
        'Opening a pack no longer gives away the result: the inventory, scrap and crafting list change once the cards are face up.',
        'Squads: the bot cards of a row are equally tall, their marks line up.',
      ],
    },
    de: {
      title: 'Packs bleiben spannend',
      items: [
        'Beim Öffnen eines Packs verrät die Seite das Ergebnis nicht mehr vorab: Inventar, Schrott und Crafting-Liste ändern sich erst, wenn die Karten aufgedeckt sind.',
        'Teams: Die Bot-Karten einer Reihe sind gleich hoch, ihre Marken stehen auf einer Linie.',
      ],
    },
  },
  {
    id: 320,
    date: '2026-11-26',
    en: {
      title: 'Hover cards and one way to choose',
      items: [
        'Rest the mouse on a bot or team name: a small card shows rarity, skill, level, team and form of a bot, or the manager and the best bots of a team.',
        'Tabs and choices work the same everywhere: one Tab stop, the arrow keys switch. The league tiers are one switch; filters that act at once are switches.',
        'Admins: the Admin menu starts with an overview of servers, moderation queue, season, tournaments, users and recent problems.',
      ],
    },
    de: {
      title: 'Vorschaukarten und eine Art zu wählen',
      items: [
        'Maus auf einem Bot- oder Teamnamen ruhen lassen: eine kleine Karte zeigt Seltenheit, Skill, Level, Team und Form eines Bots oder Manager und beste Bots eines Teams.',
        'Reiter und Auswahlen funktionieren überall gleich: ein Tab-Stopp, die Pfeiltasten wechseln. Die Liga-Stufen sind ein Umschalter, Filter, die sofort wirken, sind Schalter.',
        'Admins: Das Menü „Verwaltung“ beginnt mit einer Übersicht über Server, Moderation, Season, Turniere, Benutzer und letzte Probleme.',
      ],
    },
  },
  {
    id: 313,
    date: '2026-11-26',
    en: {
      title: 'Quick search',
      items: [
        'Search in the header or press Ctrl+K (Mac: Cmd+K) anywhere: bots, teams, players, tournaments and pages by name. Arrow keys and Enter open a hit, the last ones you opened show first.',
      ],
    },
    de: {
      title: 'Schnellsuche',
      items: [
        'Suchen im Kopf oder Strg+K (Mac: Cmd+K) auf jeder Seite: Bots, Teams, Spieler, Turniere und Seiten nach Namen. Pfeiltasten und Enter öffnen einen Treffer, zuletzt Geöffnetes steht oben.',
      ],
    },
  },
  {
    id: 312,
    date: '2026-11-26',
    en: {
      title: 'The hub tells you what is next',
      items: [
        'Dream Team: "For you" above the hub collects what needs you - a lineup that is not full before a game, trade offers, a cup with sign-up open, points to give, the market day. "Later" hides a card until tomorrow.',
        'New managers get "First steps": five steps from founding the team to the first box, ticked off by themselves. The help stays behind the "?" in the middle of the hub.',
      ],
    },
    de: {
      title: 'Der Hub sagt dir, was als Nächstes dran ist',
      items: [
        'Dream Team: „Für dich“ über dem Hub sammelt, was dich braucht – eine unvollständige Aufstellung vor einem Spiel, Tauschangebote, einen Cup mit offener Anmeldung, offene Punkte, den Markttag. „Später“ blendet eine Karte bis morgen aus.',
        'Neue Manager bekommen „Erste Schritte“: fünf Schritte von der Teamgründung bis zur ersten Box, die sich selbst abhaken. Die Hilfe bleibt hinter dem „?“ in der Mitte des Hubs.',
      ],
    },
  },
  {
    id: 310,
    date: '2026-11-26',
    en: {
      title: 'Your account in one place',
      items: [
        'The profile is now "Account": your name as others see it, in-game name, join token (with Copy), language and Discord messages on one page.',
        'A new join token is only created after you confirm - the old one stops working at once.',
      ],
    },
    de: {
      title: 'Dein Konto an einem Ort',
      items: [
        'Aus dem Profil wird „Konto“: dein Name, wie andere ihn sehen, Ingame-Name, Beitritts-Token (mit Kopieren), Sprache und Discord-Nachrichten auf einer Seite.',
        'Ein neuer Beitritts-Token entsteht erst nach einer Rückfrage - der alte funktioniert sofort nicht mehr.',
      ],
    },
  },
  {
    id: 309,
    date: '2026-11-26',
    en: {
      title: 'League games at a glance',
      items: [
        'Matches: your league game sits in its league evening row ("your game …") instead of a second row.',
        "A league game's page shows a result card - home, score, away - instead of a bracket of two.",
        'Packs: the stage stays slim until you open a box; the calendar shows league evenings as "League MD 8" in full.',
      ],
    },
    de: {
      title: 'Ligaspiele auf einen Blick',
      items: [
        'Matches: Dein Ligaspiel steht in der Zeile seines Liga-Abends („dein Spiel …“) statt in einer zweiten Zeile.',
        'Die Seite eines Ligaspiels zeigt eine Ergebnis-Karte - Heim, Ergebnis, Gast - statt eines Turnierbaums mit zwei Teams.',
        'Packs: Die Bühne bleibt schmal, bis du eine Box öffnest; der Kalender zeigt Liga-Abende vollständig als „Liga ST 8“.',
      ],
    },
  },
  {
    id: 306,
    date: '2026-11-26',
    en: {
      title: 'Small navigation helps',
      items: [
        'On wide screens the shop shows its name in the header.',
        "A bot's page marks the Team tab, so you see where you are.",
      ],
    },
    de: {
      title: 'Kleine Navigationshilfen',
      items: [
        'Auf breiten Bildschirmen steht der Shop mit Namen in der Kopfleiste.',
        'Die Seite eines Bots markiert den Reiter „Team“ - du siehst, wo du bist.',
      ],
    },
  },
  {
    id: 305,
    date: '2026-11-26',
    en: {
      title: 'Dream Team pages tidied up',
      items: [
        'Every Dream Team page starts the same way: a small violet line with the area, the title, one sentence and the key figures - without the big card, so the content starts higher (on phones too).',
        'Long rules (trading, market chart, scouting, mentors) are behind "How it works" - open them once and they stay open.',
        'The club house shows its buildings directly, the next market day reads "tomorrow 04:00".',
      ],
    },
    de: {
      title: 'Dream-Team-Seiten aufgeräumt',
      items: [
        'Jede Dream-Team-Seite beginnt gleich: eine kleine violette Zeile mit dem Bereich, der Titel, ein Satz und die wichtigsten Zahlen - ohne die große Karte, der Inhalt beginnt weiter oben (auch am Handy).',
        'Lange Regeln (Handel, Markt-Kurve, Scouting, Mentoren) stehen hinter „So funktioniert’s“ - einmal geöffnet, bleiben sie offen.',
        'Das Vereinshaus zeigt seine Gebäude direkt, der nächste Markttag liest sich „morgen 04:00“.',
      ],
    },
  },
  {
    id: 302,
    date: '2026-11-26',
    en: {
      title: 'Clearer when something is locked or empty',
      items: [
        'A purchase you cannot afford yet says how much Neuro is missing (shop, club house, packs).',
        'Empty lists point to the next step, e.g. the calendar when no tournament is coming up.',
        'On phones, tab rows fade out where more tabs are - swipe to see them.',
        "Pausing, aborting and renaming ask in the website's own dialog.",
      ],
    },
    de: {
      title: 'Klarer, wenn etwas gesperrt oder leer ist',
      items: [
        'Ein Kauf, den du dir noch nicht leisten kannst, zeigt, wie viel Neuro fehlt (Shop, Vereinshaus, Packs).',
        'Leere Listen zeigen den nächsten Schritt, z. B. den Kalender, wenn kein Turnier ansteht.',
        'Am Handy blenden Reiterleisten aus, wo weitere Reiter kommen - zum Sehen wischen.',
        'Pausieren, Abbrechen und Umbenennen fragen im Dialog der Website.',
      ],
    },
  },
  {
    id: 299,
    date: '2026-11-26',
    en: {
      title: 'Easier to read, clearer to confirm',
      items: [
        'Small labels are a little bigger and the pale grey text has more contrast.',
        'Dates read the same everywhere ("today 18:00", "Sat 05/12", "5 Dec 2026"); the ledger shows when in your local time.',
        'Buying, selling and deleting ask in a dialog of the website instead of the browser; deleting and other steps that cannot be undone have a red button and start on Cancel.',
      ],
    },
    de: {
      title: 'Besser lesbar, klarer bestätigen',
      items: [
        'Kleine Beschriftungen sind etwas größer, der blasse graue Text hat mehr Kontrast.',
        'Daten lesen sich überall gleich („heute 18:00“, „Sa., 05.12.“, „05.12.2026“); das Kontobuch zeigt die Zeit in deiner Ortszeit, die Statistik deutsche Daten.',
        'Kaufen, Verkaufen und Löschen fragen in einem Dialog der Website statt des Browsers; Löschen und andere endgültige Schritte haben einen roten Knopf und starten auf „Abbrechen“.',
      ],
    },
  },
  {
    id: 296,
    date: '2026-11-26',
    en: {
      title: 'Neuro gets its own sign',
      items: [
        'Neuro now has its own coin with an N, and amounts read "1,250 N" - no more € sign that looked like real money.',
        'Clearer words: "Teams" under Transfers lists every team of the season ("Roster" stays your own bots), and texts say "1 day" or "3 days" instead of "day(s)".',
        "Finished cups show your team's place, Dream Team tournaments drop the BOT marks.",
        "Shop titles and colours show their rarity in the Dream Team's colours.",
      ],
    },
    de: {
      title: 'Neuro bekommt ein eigenes Zeichen',
      items: [
        'Neuro hat jetzt eine eigene Münze mit N, Beträge stehen als „1.250 N“ da - kein €-Zeichen mehr, das nach Echtgeld aussah.',
        'Klarere Begriffe: „Teams“ unter Transfers zeigt alle Teams der Season („Kader“ bleiben deine eigenen Bots), und Texte sagen „1 Tag“ oder „3 Tage“ statt „Tag(e)“.',
        'Seltenheiten heißen auf Deutsch Gewöhnlich, Ungewöhnlich, Selten, Episch und Legendär; Shop-Titel und Namensfarben tragen die Farben der Dream-Team-Seltenheiten.',
        'Beendete Cups zeigen den Platz deines Teams, Dream-Team-Turniere ohne BOT-Marken.',
      ],
    },
  },
  {
    id: 294,
    date: '2026-11-26',
    en: {
      title: 'League evenings like parallel matches',
      items: [
        "A league game's page lists the other games of the evening - one click opens them.",
        'The league page and the overview show the games on the server in the same list: server, score, your game marked.',
        '"Matches ● n" in the header now counts the matches being played.',
      ],
    },
    de: {
      title: 'Liga-Abende wie parallele Matches',
      items: [
        'Die Seite eines Ligaspiels listet die anderen Spiele des Abends - ein Klick öffnet sie.',
        'Liga-Seite und Übersicht zeigen die Spiele auf dem Server in derselben Liste: Server, Stand, dein Spiel markiert.',
        '„Matches ● n“ in der Kopfleiste zählt jetzt die laufenden Matches.',
      ],
    },
  },
  {
    id: 293,
    date: '2026-11-26',
    en: {
      title: 'Tournament page tidied up',
      items: [
        'While a tournament runs, everything about the matches being played is at the top: with several at once a list on the left, the chosen match with its bets on the right.',
        'Joining the server, open bets and next matches are in the side column next to the bracket.',
      ],
    },
    de: {
      title: 'Turnierseite aufgeräumt',
      items: [
        'Während ein Turnier läuft, steht alles zu den laufenden Matches oben: bei mehreren gleichzeitig links eine Liste, rechts das gewählte Match mit seinen Wetten.',
        'Auf den Server, offene Wetten und nächste Matches stehen in der Seitenspalte neben dem Turnierbaum.',
      ],
    },
  },
  {
    id: 291,
    date: '2026-11-26',
    en: {
      title: 'Several matches at once',
      items: [
        'Tournaments can play bot matches on several servers at the same time - matches with players stay on the main server.',
        'The tournament page shows one tab per running match; the bracket marks all of them.',
        'Want to watch a bot match? "More servers" in the join box has the connect command of each server.',
      ],
    },
    de: {
      title: 'Mehrere Matches gleichzeitig',
      items: [
        'Turniere können Bot-Matches auf mehreren Servern gleichzeitig spielen - Matches mit Spielern bleiben auf dem Hauptserver.',
        'Die Turnierseite zeigt einen Reiter je laufendem Match; der Turnierbaum markiert alle.',
        'Ein Bot-Match ansehen? Unter „Weitere Server“ im Beitreten-Kasten steht der Befehl für jeden Server.',
      ],
    },
  },
  {
    id: 289,
    date: '2026-11-26',
    en: {
      title: 'Elite packs a little cheaper',
      items: [
        'Elite packs rise a little less with the economy index: 19,820 at index 2.7 and 24,590 at index 5 (before 20,830 and 26,650).',
      ],
    },
    de: {
      title: 'Elite-Packs etwas günstiger',
      items: [
        'Elite-Packs steigen mit dem Wirtschaftsindex noch etwas weniger: 19.820 bei Index 2,7 und 24.590 bei Index 5 (vorher 20.830 und 26.650).',
      ],
    },
  },
  {
    id: 286,
    date: '2026-11-26',
    en: {
      title: 'Cheaper elite packs late in the season, a tidier menu',
      items: [
        'Premium and elite packs rise much less with the economy index: elite costs 14,000 at index 1, 20,830 at 2.7 and 26,650 at 5 (before 10,000 / 27,000 / 50,000). In exchange the base price is a bit higher early in the season.',
        'The menu bar is tidier: profile, language and logout are behind your avatar.',
      ],
    },
    de: {
      title: 'Günstigere Elite-Packs spät in der Season, aufgeräumtes Menü',
      items: [
        'Premium- und Elite-Packs steigen mit dem Wirtschaftsindex viel weniger: Elite kostet bei Index 1 14.000, bei 2,7 20.830 und bei 5 26.650 (vorher 10.000 / 27.000 / 50.000). Dafür ist der Grundpreis früh in der Season etwas höher.',
        'Die Menüleiste ist aufgeräumt: Profil, Sprache und Abmelden liegen hinter deinem Avatar.',
      ],
    },
  },
  {
    id: 283,
    date: '2026-11-25',
    en: {
      title: 'Fair play for names and chat lines',
      items: [
        'Names, team names, bot names and chat lines go through a word filter: insults, hate and sexual words are not allowed.',
        'See something that does not belong here? The small flag next to a player name, a bot or a team reports it to the moderators.',
        'Moderators can reset names and lines and warn or block players who break the rules.',
      ],
    },
    de: {
      title: 'Fair Play für Namen und Chatzeilen',
      items: [
        'Namen, Teamnamen, Botnamen und Chatzeilen laufen durch einen Wortfilter: Beleidigungen, Hetze und sexuelle Begriffe sind nicht erlaubt.',
        'Etwas gesehen, das hier nicht hingehört? Die kleine Fahne neben einem Spielernamen, einem Bot oder einem Team meldet es den Moderatoren.',
        'Moderatoren können Namen und Zeilen zurücksetzen und Spieler verwarnen oder sperren, die gegen die Regeln verstoßen.',
      ],
    },
  },
  {
    id: 282,
    date: '2026-11-25',
    en: {
      title: 'More game servers',
      items: [
        'Several tournaments can run at the same time now: the overview shows a tile per running tournament with its server, the header how many run right now.',
        'League evenings are shorter: the games run side by side on all free servers (your club still plays its games one after another).',
        'You cannot sign up for two tournaments that take place at the same time.',
      ],
    },
    de: {
      title: 'Mehr Gameserver',
      items: [
        'Mehrere Turniere können jetzt gleichzeitig laufen: die Übersicht zeigt eine Kachel je laufendem Turnier mit seinem Server, der Kopf, wie viele gerade laufen.',
        'Liga-Abende werden kürzer: die Spiele laufen gleichzeitig auf allen freien Servern (dein Club spielt seine Spiele weiter nacheinander).',
        'Du kannst dich nicht mehr für zwei Turniere anmelden, die zur selben Zeit stattfinden.',
      ],
    },
  },
  {
    id: 280,
    date: '2026-11-25',
    en: {
      title: 'Small fix',
      items: [
        'Cards show prestige stars as ★3 instead of a row of stars, so the prestige chip no longer breaks on small cards.',
      ],
    },
    de: {
      title: 'Kleine Korrektur',
      items: [
        'Karten zeigen Prestige-Sterne als ★3 statt als Sternreihe, damit die Prestige-Leiste auf kleinen Karten nicht mehr umbricht.',
      ],
    },
  },
  {
    id: 279,
    date: '2026-11-22',
    en: {
      title: 'Prestige in the yearbook',
      items: [
        'The yearbook shows the prestige stage a bot reached in its season (Mature, Godlike, Godlike+ with stars), the hall of fame the highest one of its seasons.',
      ],
    },
    de: {
      title: 'Prestige im Jahrbuch',
      items: [
        'Das Jahrbuch zeigt die Prestige-Endstufe, die ein Bot in seiner Season erreicht hat (Ausgereift, Godlike, Godlike+ mit Sternen), die Ruhmeshalle die höchste seiner Seasons.',
      ],
    },
  },
  {
    id: 278,
    date: '2026-11-22',
    mod: '0.23.0',
    en: {
      title: 'Seven more traits',
      items: [
        'Uncommon: belt runner (knows when shield belts, armour and the keg come back, faster on the way), escape artist (faster and dodges more on the retreat when hurt), close quarters (more damage up close).',
        'Rare: Hitscan Sniper (better aim with shock beam, sniper rifle, enforcer and minigun), power surge (more damage for 10 s after a power item).',
        'Epic: focus fire (team games: the whole team goes for the enemy a team mate is hitting). Legendary: last stand (once per life below 30 health: 4 s of much better aim and less damage taken).',
        'The match page shows what the new traits did in the trait log.',
      ],
    },
    de: {
      title: 'Sieben weitere Traits',
      items: [
        'Uncommon: Belt runner (kennt die Respawn-Zeiten von Gürteln, Rüstung und Keg, auf dem Weg schneller), Escape artist (schneller und mehr Ausweichen auf dem Rückzug, wenn angeschlagen), Close quarters (mehr Schaden aus der Nähe).',
        'Rare: Hitscan Sniper (besser zielen mit Shock-Strahl, Sniper Rifle, Enforcer und Minigun), Power surge (mehr Schaden für 10 s nach einem Power-Item).',
        'Epic: Focus fire (Teamspiele: das ganze Team nimmt den Gegner, den ein Teamkollege gerade trifft). Legendary: Last stand (einmal pro Leben unter 30 Leben: 4 s viel besser zielen und weniger Schaden nehmen).',
        'Die Match-Seite zeigt im Trait-Log, was die neuen Traits getan haben.',
      ],
    },
  },
  {
    id: 276,
    date: '2026-11-21',
    mod: '0.22.0',
    en: {
      title: 'Nine new traits',
      items: [
        'Common: cool head (better aim for 6 s after a spawn), quick draw (better aim against a new enemy), spawn guard (half the damage for 2 s after a spawn).',
        'Uncommon: fast hands (another weapon before the last shots). Rare: clutch (more damage and better aim while its side is behind), quartermaster (fetches ammo when it runs low, more ammo from pickups).',
        'Epic: momentum (better aim with every kill of a life), trigger discipline (keeps its weapon in a fight and never fires splash up close). Legendary: arsenal (a full flak cannon or rocket launcher at every spawn, a refill once per life).',
        'The match page shows what the new traits did in the trait log.',
      ],
    },
    de: {
      title: 'Neun neue Traits',
      items: [
        'Common: Cool head (besser zielen für 6 s nach dem Spawn), Quick draw (besser zielen gegen einen neuen Gegner), Spawn guard (halber Schaden für 2 s nach dem Spawn).',
        'Uncommon: Fast hands (wechselt vor den letzten Schüssen). Rare: Clutch (mehr Schaden und besser zielen, solange seine Seite hinten liegt), Quartermaster (holt Munition, wenn sie knapp wird, mehr Munition aus Pickups).',
        'Epic: Momentum (besser zielen mit jedem Kill eines Lebens), Trigger discipline (bleibt im Kampf bei seiner Waffe und schießt nie Flächenschaden aus der Nähe). Legendary: Arsenal (volle Flak oder Rocket Launcher bei jedem Spawn, einmal pro Leben nachgefüllt).',
        'Die Match-Seite zeigt im Trait-Log, was die neuen Traits getan haben.',
      ],
    },
  },
  {
    id: 274,
    date: '2026-11-21',
    mod: '0.21.0',
    en: {
      title: 'Market: signatures, loans, settling in',
      items: [
        'Library bots with a career (2 seasons, career level 10) earn a signature: an effect of their own from their statistics - signature weapon, marksman, streak killer, clean-up, comeback kid, early starter or home map. It stays with the bot, needs no trait slot and gets stronger (★) from career level 20. A mentor passes it on to its apprentice with 25 % for the season.',
        "Loan a bot of the day's offers for 7 market days for 15 % of its value, without salary (one at a time). Buying it meanwhile costs the price less the fee.",
        'Bought bots settle in after 10 Dream Team games for your team and get 2 prestige points.',
        "Prestige points count 4 % each against a cup's team value cap.",
      ],
    },
    de: {
      title: 'Markt: Signaturen, Leihe, Eingewöhnung',
      items: [
        'Bibliotheks-Bots mit Karriere (2 Seasons, Karriere-Level 10) bekommen eine Signatur: einen eigenen Effekt aus ihrer Statistik – Leibwaffe, Präzisionsschütze, Serienkiller, Abräumer, Stehaufmann, Frühstarter oder Lieblings-Map. Sie bleibt beim Bot, braucht keinen Trait-Slot und wird ab Karriere-Level 20 stärker (★). Ein Mentor gibt sie mit 25 % für die Season an seinen Lehrling weiter.',
        'Leihe einen Bot aus dem Tagesangebot für 7 Markttage für 15 % seines Werts, ohne Gehalt (eine Leihe gleichzeitig). Kaufen während der Leihe kostet den Preis minus Leihgebühr.',
        'Gekaufte Bots sind nach 10 Dream-Team-Spielen für dein Team eingewöhnt und bekommen 2 Prestige-Punkte.',
        'Prestige-Punkte zählen mit je 4 % zur Teamwert-Grenze eines Cups.',
      ],
    },
  },
  {
    id: 268,
    date: '2026-11-21',
    en: {
      title: 'Club house and scouting',
      items: [
        'New page Club house (My team): ten buildings for the season, some in three levels - training ground, physio, scouting office, analysis room, boarding school, workshop, fan shop, mentor wing, sports psychologist and trophy room.',
        "Analysis room: before a league game My team shows the opponent's lineup with values, traits and prestige, both sides' strength and your record per map with a recommended home map.",
        "Trophy room: pick a crest - it shows next to your team name in the league, the hub and My team - and see your trophy wall with titles, cup wins and your bots' final stages.",
        'Scouting reworked: talents are rough diamonds (skill 2-3, high potential) that learn 30 % faster until they reach it, their licence costs half, and some carry a hidden trait that comes free at level 10. As keepers they lose no skill.',
        'Development points: the buttons are tiles now, with the value before and after and a bar.',
      ],
    },
    de: {
      title: 'Vereinshaus und Scouting',
      items: [
        'Neue Seite Vereinshaus (Mein Team): zehn Gebäude für die Season, einige in drei Stufen – Trainingsplatz, Physio, Scouting-Büro, Analyse-Raum, Jugendinternat, Werkstatt, Fanshop, Mentoren-Flügel, Sportpsychologe und Trophäenraum.',
        'Analyse-Raum: Vor einem Ligaspiel zeigt „Mein Team“ die Aufstellung des Gegners mit Werten, Traits und Prestige, die Stärke beider Seiten und deine Bilanz je Map mit einer empfohlenen Heim-Map.',
        'Trophäenraum: Wähle ein Wappen – es steht neben deinem Teamnamen in der Liga, im Hub und bei „Mein Team“ – und sieh deine Trophäenwand mit Titeln, Cup-Siegen und den Endstufen deiner Bots.',
        'Scouting überarbeitet: Talente sind Rohdiamanten (Skill 2–3, hohes Potenzial), lernen bis dahin 30 % schneller, ihre Lizenz kostet die Hälfte, und manche tragen eine verborgene Anlage, die mit Level 10 frei wird. Als Keeper verlieren sie keinen Skill.',
        'Entwicklungspunkte: Die Knöpfe sind jetzt Kacheln mit dem Wert vorher und nachher und einem Balken.',
      ],
    },
  },
  {
    id: 265,
    date: '2026-11-21',
    mod: '0.20.0',
    en: {
      title: 'Prestige',
      items: [
        'Own bots at the end of their development get prestige points: mature bots up to 4, Godlike up to 6, Godlike+ after the ascension up to 11 with stars.',
        'Points come from left-over level points (2 = 1) or for Neuro; place them on nine stats (precision, reflex, evasion, overview, toughness, firepower, plating, sprint, supply), at most 3 each. Resetting costs a little.',
        'Prestige lasts the season like traits; the stage stays as a mark. AI managers and AI clubs use it too.',
      ],
    },
    de: {
      title: 'Prestige',
      items: [
        'Eigene Bots am Ende ihrer Entwicklung bekommen Prestige-Punkte: ausgereifte bis 4, Godlike bis 6, Godlike+ nach dem Aufstieg mit Sternen bis 11.',
        'Punkte kommen aus übrigen Level-Punkten (je 2 = 1) oder gegen Neuro; verteile sie auf neun Werte (Präzision, Reflex, Ausweichen, Übersicht, Zähigkeit, Feuerkraft, Panzerung, Sprint, Vorrat), je höchstens 3. Umverteilen kostet etwas.',
        'Prestige gilt die Season wie Traits; die Endstufe bleibt als Marke. KI-Manager und KI-Clubs nutzen es auch.',
      ],
    },
  },
  {
    id: 263,
    date: '2026-11-21',
    en: {
      title: 'AI clubs play with their traits',
      items: [
        'League AI clubs now play real games with their own values and traits (before, the game left them out). The self-regulating band adjusts their strength to the results.',
        'AI managers will use prestige like you once it is there.',
      ],
    },
    de: {
      title: 'KI-Clubs spielen mit ihren Traits',
      items: [
        'KI-Clubs der Liga spielen echte Spiele jetzt mit ihren eigenen Werten und Traits (bisher ließ das Spiel sie weg). Das selbstregelnde Gummiband passt ihre Stärke an die Ergebnisse an.',
        'KI-Manager nutzen Prestige wie du, sobald es da ist.',
      ],
    },
  },
  {
    id: 262,
    date: '2026-11-21',
    en: {
      title: 'Breakthrough from level 15',
      items: [
        'A breakthrough now needs level 15 (was 10): development lasts a little longer. Next comes prestige - bots at the end of their development get small strength boosts.',
      ],
    },
    de: {
      title: 'Durchbruch ab Level 15',
      items: [
        'Ein Durchbruch braucht jetzt Level 15 (statt 10): Die Entwicklung dauert etwas länger. Als Nächstes kommt Prestige – Bots am Ende ihrer Entwicklung bekommen kleine Stärke-Boni.',
      ],
    },
  },
  {
    id: 259,
    date: '2026-11-21',
    mod: '0.19.2',
    en: {
      title: 'Smarter bots and reworked traits (mod 0.19.2)',
      items: [
        'Base AI by level: higher levels now and then keep safe distances with splash weapons, switch weapons less in fights, change weapon before their last shot, are pushed into pits less often and head for power items shortly before they are back.',
        'Light feet: +12 % speed only on the way to items and on the retreat, normal speed in a fight.',
        "Sniper's nest: only with the sniper rifle and a hitscan weapon in hand, shorter stays, a hit ends it. Assassin: only +25 % damage from behind, no more hunting of hurt enemies.",
        'Stronger: thick skin −15 %, regeneration after 3 s, counter-attacker 5 s, health hound below 85 health, team player joins fights from further away.',
        'A little weaker: overload every 6th kill, vampire 11 %, weapon master aim error −20 %.',
      ],
    },
    de: {
      title: 'Klügere Bots und überarbeitete Traits (Mod 0.19.2)',
      items: [
        'Grund-KI nach Stufe: Höhere Stufen halten mit Splash-Waffen öfter Abstand, wechseln im Kampf seltener die Waffe, wechseln vor dem letzten Schuss, werden seltener in Abgründe gestoßen und laufen kurz vor dem Respawn zu Power-Items.',
        'Light feet: +12 % Tempo nur auf dem Weg zu Items und auf dem Rückzug, im Kampf normales Tempo.',
        "Sniper's nest: nur mit Scharfschützengewehr und Hitscan-Waffe in der Hand, kürzer, ein Treffer beendet es. Assassin: nur noch +25 % Schaden von hinten, keine Jagd auf angeschlagene Gegner mehr.",
        'Stärker: Thick skin −15 %, Regeneration nach 3 s, Counter-attacker 5 s, Health hound unter 85 Leben, Team player hilft aus größerer Entfernung.',
        'Etwas schwächer: Overload jeder 6. Kill, Vampire 11 %, Weapon master Zielfehler −20 %.',
      ],
    },
  },
  {
    id: 256,
    date: '2026-11-21',
    en: {
      title: 'Fully developed bots',
      items: [
        'A bot that is fully developed (skill at its potential, every value at 100, breakthrough done) no longer counts as having development points to give - the hub and My team stop asking. Its further level points are kept for prestige later.',
      ],
    },
    de: {
      title: 'Voll entwickelte Bots',
      items: [
        'Ein voll entwickelter Bot (Skill am Potenzial, alle Werte bei 100, Durchbruch erledigt) hat keine Entwicklungspunkte mehr zu vergeben – Hub und Mein Team melden sich dafür nicht mehr. Seine weiteren Level-Punkte werden für das spätere Prestige aufbewahrt.',
      ],
    },
  },
  {
    id: 255,
    date: '2026-11-20',
    en: {
      title: 'Cheaper basics, new ways to spend Neuro',
      items: [
        'Salaries, standard packs and creation licences now follow the economy index only with its square root (at index 5 about ×2.2 instead of ×5). Premium and elite packs and the market stay as they are.',
        'Training camp: in the bot details a bot gains +60 XP once a day for a little Neuro - good for bots that play little.',
        'Trait workshop on the packs page: reroll a trait card into another trait of its rarity, or upgrade it into a random trait one rarity higher - for Neuro and scrap.',
      ],
    },
    de: {
      title: 'Günstigere Grundkosten, neue Wege, Neuro auszugeben',
      items: [
        'Gehälter, Standard-Packs und Lizenzen folgen dem Wirtschaftsindex jetzt nur noch mit seiner Wurzel (bei Index 5 etwa ×2,2 statt ×5). Premium- und Elite-Packs und der Markt bleiben, wie sie sind.',
        'Trainingslager: In den Bot-Details bekommt ein Bot einmal am Tag +60 XP für ein paar Neuro – gut für Bots, die wenig spielen.',
        'Trait-Werkstatt auf der Packs-Seite: Würfle eine Trait-Karte zu einem anderen Trait ihrer Seltenheit neu oder werte sie zu einem zufälligen Trait eine Seltenheit höher auf – gegen Neuro und Schrott.',
      ],
    },
  },
  {
    id: 252,
    date: '2026-11-20',
    en: {
      title: 'League: stronger AI clubs that keep pace',
      items: [
        'AI clubs now play with traits - as many per bot as a typical human manager of their tier has (at most 4 in the Pro Series down to 1 in the lowest tier).',
        "Your bots' traits now count when the league works out how strong the AI clubs should be. Last season the AI clubs ignored them and lost almost every game.",
        "The AI clubs' strength regulates itself: after every league evening it rises a little when the humans win more than 70 % of their games against AI clubs and falls when they win less than 55 %. Good teams should win about two of three games against AI clubs.",
      ],
    },
    de: {
      title: 'Liga: stärkere KI-Clubs, die mithalten',
      items: [
        'KI-Clubs spielen jetzt mit Traits – so vielen pro Bot, wie ein typischer menschlicher Manager ihrer Liga hat (höchstens 4 in der Pro Series bis 1 in der untersten Liga).',
        'Die Traits deiner Bots zählen jetzt mit, wenn die Liga berechnet, wie stark die KI-Clubs sein sollen. In der letzten Season haben die KI-Clubs sie ignoriert und fast jedes Spiel verloren.',
        'Die Stärke der KI-Clubs regelt sich selbst: Nach jedem Ligaabend steigt sie etwas, wenn die Menschen mehr als 70 % ihrer Spiele gegen KI-Clubs gewinnen, und sinkt, wenn sie weniger als 55 % gewinnen. Gute Teams sollen etwa zwei von drei Spielen gegen KI-Clubs gewinnen.',
      ],
    },
  },
  {
    id: 250,
    date: '2026-11-20',
    en: {
      title: 'AI managers in the league, smarter AI managers',
      items: [
        'AI managers now have their own club in the Dream Team league from the next league start. Your games against them are played on the server, their games against AI clubs are simulated. They get table money like you; the cup bonus stays with the human managers. An AI manager can become champion.',
        'AI managers develop their bots up to the potential first, swap weak bought bots for clearly better ones, open more packs from their savings and build their blueprints.',
      ],
    },
    de: {
      title: 'KI-Manager in der Liga, klügere KI-Manager',
      items: [
        'KI-Manager haben ab dem nächsten Ligastart einen eigenen Club in der Dream Team Liga. Deine Spiele gegen sie laufen auf dem Server, ihre Spiele gegen KI-Clubs werden simuliert. Sie bekommen Tabellengeld wie du; der Cup-Bonus bleibt bei den menschlichen Managern. Auch ein KI-Manager kann Meister werden.',
        'KI-Manager entwickeln ihre Bots zuerst bis zum Potenzial, tauschen schwache gekaufte Bots gegen deutlich bessere, öffnen von ihren Ersparnissen mehr Packs und bauen ihre Baupläne.',
      ],
    },
  },
  {
    id: 245,
    date: '2026-11-20',
    en: {
      title: 'Feedback and the season survey',
      items: [
        'New in the footer: "Feedback" - tell the admins what you like, what bugs you or what you wish for, any time.',
        'At the end of a season every Dream Team manager gets a short survey (fun, money, prices, salaries, bot development, league). It takes two minutes and you can change your answers while it is open.',
      ],
    },
    de: {
      title: 'Feedback und Season-Umfrage',
      items: [
        'Neu im Footer: „Feedback“ – sag den Admins jederzeit, was dir gefällt, was dich stört oder was du dir wünschst.',
        'Am Ende einer Season bekommt jeder Dream-Team-Manager eine kurze Umfrage (Spaß, Geld, Preise, Gehälter, Bot-Entwicklung, Liga). Sie dauert zwei Minuten, und solange sie offen ist, kannst du deine Antworten ändern.',
      ],
    },
  },
  {
    id: 243,
    date: '2026-10-31',
    en: {
      title: 'Patch notes',
      items: [
        'After an update the website now shows what changed - once per update.',
        'All patch notes can be opened again any time from the footer ("Patch notes").',
      ],
    },
    de: {
      title: 'Patchnotes',
      items: [
        'Nach einem Update zeigt die Website jetzt, was sich geändert hat – einmal pro Update.',
        'Alle Patchnotes lassen sich jederzeit über den Footer („Patchnotes“) wieder öffnen.',
      ],
    },
  },
  {
    id: 242,
    date: '2026-10-31',
    mod: '0.18.0',
    en: {
      title: 'Dream Team: 29 new traits',
      items: [
        'Every rarity gets new traits (62 in all): body traits like light feet, second wind, regeneration, juggernaut and overload, behaviour traits like scavenger, health hound, counter-attacker and assassin.',
        'Weapon master (epic): pick a favourite weapon like the gun nut - it aims better with it. One favourite weapon trait per bot.',
        'Legendary: deemer dream (a redeemer once per game), rewind (once per game back where it died), hivemind (the whole team helps out in fights), monster whisperer and dynasty (a keeper without the skill loss).',
        'Monster Hunt traits: monster bane, titan slayer, pathfinder, warden (draws the monsters to itself) and monster whisperer.',
        'Manager traits: thrifty (resting 25 % cheaper), talent scout (cheaper scout reports with four talents), loyal, captain, showman, fan mail and franchise player.',
        'Bouncer: no more hopping around all the time - it now reacts faster and dodges more often.',
        'The match page shows what the new traits did in every game (trait log).',
      ],
    },
    de: {
      title: 'Dream Team: 29 neue Traits',
      items: [
        'Jede Seltenheit bekommt neue Traits (insgesamt 62): Körper-Traits wie Light feet, Second wind, Regeneration, Juggernaut und Overload, Verhaltens-Traits wie Scavenger, Health hound, Counter-attacker und Assassin.',
        'Weapon master (Epic): Lieblingswaffe wählen wie beim Gun nut – damit zielt der Bot besser. Pro Bot ein Lieblingswaffen-Trait.',
        'Legendär: Deemer dream (einmal pro Spiel ein Redeemer), Rewind (einmal pro Spiel zurück am Todesort), Hivemind (das ganze Team hilft in Kämpfen aus), Monster whisperer und Dynasty (Keeper ohne Skill-Verlust).',
        'Monster-Hunt-Traits: Monster bane, Titan slayer, Pathfinder, Warden (zieht die Monster auf sich) und Monster whisperer.',
        'Manager-Traits: Thrifty (Erholen 25 % günstiger), Talent scout (günstigere Scout-Berichte mit vier Talenten), Loyal, Captain, Showman, Fan mail und Franchise player.',
        'Bouncer: hüpft nicht mehr ständig herum – reagiert jetzt schneller und weicht öfter aus.',
        'Die Matchseite zeigt, was die neuen Traits in jedem Spiel getan haben (Trait-Log).',
      ],
    },
  },
  {
    id: 241,
    date: '2026-10-31',
    en: {
      title: 'Crafting in order, Monster Hunt focus per bot',
      items: [
        'Packs page: the crafting list and your trait inventory are sorted by category and rarity.',
        'Monster Hunt focus per bot (bot details on My team) instead of one for the whole lineup - e.g. a hunter that clears the way and a sprinter.',
        "Trait report for admins with the bot's skill and its trait combination.",
      ],
    },
    de: {
      title: 'Crafting sortiert, Monster-Hunt-Fokus pro Bot',
      items: [
        'Packs-Seite: Crafting-Liste und Trait-Inventar sind nach Kategorie und Seltenheit sortiert.',
        'Monster-Hunt-Fokus pro Bot (Bot-Details auf Mein Team) statt für die ganze Aufstellung – z. B. ein Jäger, der den Weg freiräumt, und ein Sprinter.',
        'Trait-Report für Admins mit dem Skill des Bots und seiner Trait-Kombination.',
      ],
    },
  },
  {
    id: 238,
    date: '2026-10-31',
    mod: '0.17.0',
    en: {
      title: 'Blueprints, Monster Hunt, league and bets',
      items: [
        'Blueprints are never scrapped automatically any more: with a full inventory packs wait until you scrap or build one. Every manager got a legendary blueprint as an apology.',
        "Monster Hunt: the board counts monster kills, the running time includes penalty time, the run panel shows the map's objectives; map records count all season games including Dream Team.",
        'League games have their own page (home vs away, matchday, lineups) without sign-up.',
        'Betting bots bet in different styles - some tipsy, some chasing odds, some loyal to the underdog.',
        'Traits: new rarities for watchdog, starter armour, daredevil, berserker and revenant; the match page shows what every trait did (trait log).',
      ],
    },
    de: {
      title: 'Blueprints, Monster Hunt, Liga und Wetten',
      items: [
        'Blueprints werden nicht mehr automatisch verschrottet: Bei vollem Inventar warten Packs, bis du einen verschrottest oder baust. Jeder Manager hat als Entschuldigung einen legendären Blueprint bekommen.',
        'Monster Hunt: Die Tabelle zählt Monster-Kills, die Laufzeit enthält die Strafzeit, das Run-Panel zeigt die Ziele der Map; Map-Rekorde zählen alle Season-Spiele inklusive Dream Team.',
        'Ligaspiele haben eine eigene Seite (Heim gegen Gast, Spieltag, Aufstellungen) ohne Anmeldung.',
        'Wett-Bots wetten in verschiedenen Stilen – manche angeheitert, manche jagen Quoten, manche halten zum Außenseiter.',
        'Traits: neue Seltenheiten für Watchdog, Starter armour, Daredevil, Berserker und Revenant; die Matchseite zeigt, was jeder Trait getan hat (Trait-Log).',
      ],
    },
  },
];

/** The newest patch note's id (0: none). */
export const LATEST_PATCH = PATCH_NOTES[0]?.id ?? 0;
