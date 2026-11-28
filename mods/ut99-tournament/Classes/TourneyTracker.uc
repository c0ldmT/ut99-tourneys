//=============================================================================
// TourneyTracker
// Mod 0.24.0, experimental live map on the website: where the players and bots of the game in
// progress are, a few times a second (pp), and in Monster Hunt the monsters near the action
// (mp). TourneyCore spawns it only while the bridge asks for it (line "spec"); without that
// line nothing of this runs and nothing is sent.
//=============================================================================
class TourneyTracker extends Info;

const MAXMON = 24; // monster lines per sample

var TourneyCore Core;
var TourneyMsg Msg;   // own line builder (the core's is not touched)
var int Samples;
var int SampleHz;     // samples a second (the timer restarts only when it changes)

function Init(TourneyCore C, int Hz)
{
	Core = C;
	if (Msg == None)
		Msg = Spawn(class'TourneyMsg');
	Hz = Clamp(Hz, 1, 10);
	if (Hz == SampleHz)
		return;
	SampleHz = Hz;
	// game time: with a time dilation (hardcore) the timer would fire more often
	SetTimer(Level.TimeDilation / float(Hz), true);
}

event Timer()
{
	local int i;
	local Pawn P;

	if (Core == None || Core.Link == None || Msg == None || Core.Game == None)
		return;
	if (!Core.bGameLive || Core.bEndReported || Core.bTourneyPaused || Core.Game.bGameEnded)
		return;
	Samples++;
	// The slots of the live data (their lr line went out first); dead pawns are not sent.
	for (i = 0; i < Core.StCount; i++)
	{
		P = Core.StPawn[i];
		if (P == None || P.bDeleteMe || Core.StListed[i] == 0 || P.Health <= 0 || P.IsInState('Dying'))
			continue;
		SendPawn(i, P);
	}
	// Monster Hunt (the live lines carry the run): monsters every second sample.
	if (Core.LiveRun() > 0 && (Samples & 1) == 0)
		SendMonsters();
}

// Position (Unreal units), view (yaw and pitch, 0-255 for a full turn), velocity and flags:
// 1 falling, 2 swimming, 4 firing, 8 ducking.
function SendPawn(int i, Pawn P)
{
	local rotator R;
	local int F;

	// players aim with ViewRotation, bots too while they fire (else their body turns to the aim)
	if (PlayerPawn(P) != None || P.bFire != 0 || P.bAltFire != 0)
		R = P.ViewRotation;
	else
		R = P.Rotation;
	if (P.Physics == PHYS_Falling)
		F = F | 1;
	if (P.Physics == PHYS_Swimming)
		F = F | 2;
	if (P.bFire != 0 || P.bAltFire != 0)
		F = F | 4;
	if (P.bDuck != 0)
		F = F | 8;
	Msg.Begin("pp");
	Msg.AddStr("mid", Core.MatchId);
	Msg.AddInt("g", Core.GameNo);
	Msg.AddInt("n", Core.LiveRun());
	Msg.AddInt("i", i);
	Msg.AddInt("x", int(P.Location.X));
	Msg.AddInt("y", int(P.Location.Y));
	Msg.AddInt("z", int(P.Location.Z));
	Msg.AddInt("yw", (R.Yaw & 65535) / 256);
	Msg.AddInt("pi", (R.Pitch & 65535) / 256);
	Msg.AddInt("vx", int(P.Velocity.X));
	Msg.AddInt("vy", int(P.Velocity.Y));
	Msg.AddInt("vz", int(P.Velocity.Z));
	Msg.AddInt("f", F);
	Core.Link.SendLine(Msg.Finish());
}

// Monsters with an enemy and bosses first, then the others, at most MAXMON per sample.
// Friendly and following creatures (Nali, cows) are left out, as in the monster count.
function SendMonsters()
{
	local Pawn P;
	local ScriptedPawn M;
	local int Sent, Pass;
	local bool bFront;

	for (Pass = 0; Pass < 2 && Sent < MAXMON; Pass++)
	{
		for (P = Level.PawnList; P != None && Sent < MAXMON; P = P.NextPawn)
		{
			M = ScriptedPawn(P);
			if (M == None || M.bDeleteMe || M.Health <= 0 || M.IsInState('Dying'))
				continue;
			if (int(M.AttitudeToPlayer) >= 5 || M.IsA('Nali') || M.IsA('Cow'))
				continue;
			bFront = M.Enemy != None || M.bIsBoss;
			if ((Pass == 0 && !bFront) || (Pass == 1 && bFront))
				continue;
			SendMonster(M);
			Sent++;
		}
	}
}

// A monster: its actor name (unique in the level), class, position, yaw, boss, health.
function SendMonster(ScriptedPawn M)
{
	Msg.Begin("mp");
	Msg.AddStr("mid", Core.MatchId);
	Msg.AddInt("g", Core.GameNo);
	Msg.AddInt("n", Core.LiveRun());
	Msg.AddStr("id", Msg.FitWire(string(M.Name), 32));
	Msg.AddStr("c", Msg.FitWire(string(M.Class.Name), 24));
	Msg.AddInt("x", int(M.Location.X));
	Msg.AddInt("y", int(M.Location.Y));
	Msg.AddInt("z", int(M.Location.Z));
	Msg.AddInt("yw", (M.Rotation.Yaw & 65535) / 256);
	Msg.AddBool("b", M.bIsBoss);
	Msg.AddInt("h", M.Health);
	Core.Link.SendLine(Msg.Finish());
}

event Destroyed()
{
	if (Msg != None)
		Msg.Destroy();
	Msg = None;
	Super.Destroyed();
}

defaultproperties
{
	bHidden=True
	RemoteRole=ROLE_None
}
