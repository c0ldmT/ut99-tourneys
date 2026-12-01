//=============================================================================
// TournamentLMS
// Last man standing for the Neuro Brawl (mod 0.31.0): UT's LastManStanding
// (lives = frag limit, no pickups, every weapon and armour at each spawn) with
// the forwards of TournamentDM to the tournament core. CheckEndGame is our own:
// UT's raises every bot's aggressiveness by 5 at each kill once no human is
// left (here: always), which would undo the skill curve; and it ends the game
// only while the tournament game is live.
//=============================================================================
class TournamentLMS extends LastManStanding;

var TourneyCore Core;
var class<TourneyCore> CoreClass;
var bool bInLogin;                 // set around Super.Login, see TournamentTDM.ChangeTeam
var byte LoginTeam;                // team of the player logging in (255 = spectator)
var Pawn LastVictim;               // the last pawn killed (two falling at once: it wins)

function EnsureCore()
{
	if (Core != None)
		return;
	Core = Spawn(CoreClass);
	if (Core == None)
	{
		Log("could not spawn the tournament core" @ CoreClass, 'UTTourney');
		return;
	}
	Core.Game = self;
}

event InitGame(string Options, out string Error)
{
	bTournament = false;
	Super.InitGame(Options, Error);
	EnsureCore();
	if (Core != None)
		Core.OnInitGame();
}

function PostBeginPlay()
{
	Super.PostBeginPlay();
	EnsureCore();
	if (Core != None)
		Core.OnPostBeginPlay();
}

event PreLogin(string Options, string Address, out string Error, out string FailCode)
{
	Super.PreLogin(Options, Address, Error, FailCode);
	if (Error == "" && Core != None)
		Core.CheckPreLogin(Options, Address, Error, FailCode);
}

event playerpawn Login(string Portal, string Options, out string Error, class<playerpawn> SpawnClass)
{
	local string Tok, SRole;
	local PlayerPawn P;

	if (Core == None)
	{
		Error = "The tournament is not ready (server error, see the server log).";
		return None;
	}
	if (!Core.BeginLogin(Options, Error, SpawnClass, Tok, SRole))
		return None;
	LoginTeam = Core.TeamOfRole(SRole);
	bInLogin = true;
	P = Super.Login(Portal, Options, Error, SpawnClass);
	bInLogin = false;
	return Core.EndLogin(P, Tok, SRole);
}

event PostLogin(PlayerPawn NewPlayer)
{
	Super.PostLogin(NewPlayer);
	if (Core != None)
		Core.OnPostLogin(NewPlayer);
}

function Logout(Pawn Exiting)
{
	if (Core != None)
		Core.OnLogout(Exiting);
	Super.Logout(Exiting);
}

function bool RestartPlayer(Pawn aPlayer)
{
	if (Core != None && !Core.MayRestart(aPlayer))
		return false;
	return Super.RestartPlayer(aPlayer);
}

// Bots are spawned by the tournament only. DeathMatchPlus would remove every bot above MinPlayers
// (which is 0 here) as soon as it respawns, so tell it there are never too many.
function bool TooManyBots()
{
	return false;
}

function Timer()
{
	if (Core != None && Core.TimerStep() == 1)
	{
		Super.Timer();
		Core.LiveTick();
	}
	else
		Super(GameInfo).Timer(); // the game clock stands still before the start and in a pause
}

// Statistics: the core counts kills, deaths and more per player (before the scoring).
function Killed(Pawn Killer, Pawn Other, name DamageType)
{
	if (Core != None)
		Core.OnKilled(Killer, Other, DamageType);
	LastVictim = Other;
	Super.Killed(Killer, Other, DamageType);
}

// A bot that lost its last life is out at once (its place counts from now, not from its respawn).
function ScoreKill(Pawn Killer, Pawn Other)
{
	Super.ScoreKill(Killer, Other);
	if (Core != None && Other != None && Other.PlayerReplicationInfo != None && Other.PlayerReplicationInfo.Score < 1)
		Core.MarkOut(Other);
}

// Only the lives: UT adds a random camping rate here, which would undo the website's play style.
function ModifyBehaviour(Bot NewBot)
{
	NewBot.PlayerReplicationInfo.Score = Lives;
}

// The weapons and armour once per life: the core's respawns (start, pause) would stack armour.
function AddDefaultInventory(Pawn PlayerPawn)
{
	if (PlayerPawn.Inventory != None)
		return;
	Super.AddDefaultInventory(PlayerPawn);
}

// Up to 32 bots: UT waits NumBots x FRand() seconds before a bot respawns, at most 2 s here.
function float SpawnWait(Bot B)
{
	return FMin(Super.SpawnWait(B), 2.0);
}

function EndGame(string Reason)
{
	local bool bWasOvertime;
	bWasOvertime = bOverTime;
	Super.EndGame(Reason);
	if (Core != None)
		Core.OnEndGame(Reason, bWasOvertime);
}

// Website bots prefer their rivals as targets (see TourneyCore.RivalThreat), Dream Team
// revenants their last killer and bounty hunters the leader (BehaviourThreat).
function float GameThreatAdd(Bot aBot, Pawn Other)
{
	local float F;
	F = Super.GameThreatAdd(aBot, Other);
	if (Core != None)
		F += Core.RivalThreat(aBot, Other);
	if (Core != None)
		F += Core.BehaviourThreat(aBot, Other);
	return F;
}

// UT's end check without the aggressiveness boost: one left standing ends the game. Nothing ends
// before the tournament game is live (bots are held until then, a spectator may log out).
function CheckEndGame()
{
	local Pawn P;
	local int Still;

	if (bGameEnded || Core == None || !Core.bGameLive)
		return;
	NumGhosts = 0;
	for (P = Level.PawnList; P != None; P = P.NextPawn)
		if (P.bIsPlayer && P.PlayerReplicationInfo != None && !P.PlayerReplicationInfo.bIsSpectator)
		{
			if (P.PlayerReplicationInfo.Score < 1)
				NumGhosts++;
			else
				Still++;
		}
		else if (P.bIsPlayer && !P.IsA('Spectator') && P.PlayerReplicationInfo != None
			&& P.PlayerReplicationInfo.Score < 1)
			NumGhosts++;
	// The last two fell at once: the last one killed wins (SetEndCams needs one best score).
	if (Still == 0 && LastVictim != None && LastVictim.PlayerReplicationInfo != None)
		LastVictim.PlayerReplicationInfo.Score = 0.5;
	if (Still < 2)
		EndGame("lastmanstanding");
}

// Never restart or rotate maps on our own: the bridge sends the next map.
function RestartGame()
{
}

defaultproperties
{
	CoreClass=Class'TourneyCore'
	GameName="Tournament Last Man Standing"
	MapPrefix="DM"
	BeaconName="TLMS"
	bTournament=False
	MinPlayers=0
	MaxPlayers=4
	FragLimit=10
	TimeLimit=60
}
