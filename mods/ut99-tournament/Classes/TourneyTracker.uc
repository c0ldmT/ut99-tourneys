//=============================================================================
// TourneyTracker
// Mod 0.24.0, experimental live map on the website: where the players and bots of the game in
// progress are, a few times a second (pp), and in Monster Hunt the monsters near the action
// (mp). TourneyCore spawns it only while the bridge asks for it (line "spec"); without that
// line nothing of this runs and nothing is sent.
// Mod 0.25.0: shots. A firing pawn sends its weapon and, with an instant hit weapon, where its
// aim hits (traced from the eyes); flying projectiles go out in pj lines.
//=============================================================================
class TourneyTracker extends Info;

const MAXMON = 24;   // monster lines per sample
const MAXPROJ = 16;  // projectiles per sample
const PULSEBEAM = 810; // reach of the pulse gun's beam (10 bolts of 81 units)
const PROJTEXT = 180; // characters of projectiles per pj line (the line stays below 255 bytes)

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
	SendProjectiles();
}

// Position (Unreal units), view (yaw and pitch, 0-255 for a full turn), velocity and flags:
// 1 falling, 2 swimming, 4 firing, 8 ducking.
function SendPawn(int i, Pawn P)
{
	local rotator R;
	local int F;
	local Weapon W;
	local bool bBeam;
	local float Reach;
	local vector HitLoc, HitNorm, StartPt, EndPt;
	local Actor Other;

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
	W = P.Weapon;
	if ((F & 4) != 0 && W != None)
	{
		Msg.AddStr("w", WeaponCode(W));
		// instant hit: where the aim hits now (the rifles' alt fire only zooms; InstaGib's alt
		// fire is a beam too); the pulse gun's beam as far as it reaches
		Reach = 10000;
		bBeam = P.bFire != 0 && W.bInstantHit;
		if (P.bAltFire != 0 && (W.bAltInstantHit || W.IsA('SuperShockRifle'))
			&& !W.IsA('SniperRifle') && !W.IsA('Rifle'))
			bBeam = True;
		if (P.bAltFire != 0 && W.IsA('PulseGun'))
		{
			bBeam = True;
			Reach = PULSEBEAM;
		}
		if (bBeam)
		{
			StartPt = P.Location;
			StartPt.Z += P.EyeHeight;
			EndPt = StartPt + Reach * vector(R);
			// as the weapons trace (skips what a shot passes, a pawn's hit point adjusted)
			Other = P.TraceShot(HitLoc, HitNorm, EndPt, StartPt);
			if (Other == None)
				HitLoc = EndPt;
			Msg.AddInt("hx", int(HitLoc.X));
			Msg.AddInt("hy", int(HitLoc.Y));
			Msg.AddInt("hz", int(HitLoc.Z));
		}
	}
	Core.Link.SendLine(Msg.Finish());
}

// One letter per weapon family (UT and Unreal weapons), "o" for any other.
function string WeaponCode(Weapon W)
{
	if (W.IsA('ShockRifle') || W.IsA('ASMD'))
		return "s";
	if (W.IsA('SniperRifle') || W.IsA('Rifle'))
		return "n";
	if (W.IsA('minigun2') || W.IsA('Minigun'))
		return "m";
	if (W.IsA('enforcer') || W.IsA('AutoMag'))
		return "e";
	if (W.IsA('PulseGun') || W.IsA('Stinger'))
		return "p";
	if (W.IsA('ripper') || W.IsA('Razorjack'))
		return "d";
	if (W.IsA('UT_FlakCannon') || W.IsA('FlakCannon'))
		return "f";
	if (W.IsA('UT_Eightball') || W.IsA('Eightball'))
		return "r";
	if (W.IsA('ut_biorifle') || W.IsA('GESBioRifle'))
		return "b";
	if (W.IsA('WarheadLauncher'))
		return "x";
	if (W.IsA('ImpactHammer'))
		return "h";
	if (W.IsA('ChainSaw'))
		return "c";
	if (W.IsA('Translocator'))
		return "t";
	return "o";
}

// One letter per projectile family, "" for those not shown: the translocator disc, the pulse
// beam's bolts (the shooter's line carries the beam), shell cases and fragments of broken
// decorations, bio gel stuck to a wall.
function string ProjCode(Projectile Pj)
{
	if (Pj.IsA('WarShell'))
		return "x";
	if (Pj.IsA('RocketMk2') || Pj.IsA('Rocket'))
		return "r";
	if (Pj.IsA('UT_Grenade') || Pj.IsA('Grenade'))
		return "g";
	if (Pj.IsA('ShockProj'))
		return "s";
	if (Pj.IsA('PlasmaSphere') || Pj.IsA('StingerProjectile'))
		return "p";
	if (Pj.IsA('PBolt'))
		return "";
	if (Pj.IsA('UT_BioGel') || Pj.IsA('BioGel'))
	{
		if (Pj.Physics == PHYS_None)
			return "";
		return "b";
	}
	if (Pj.IsA('Razor2') || Pj.IsA('RazorBlade'))
		return "d";
	if (Pj.IsA('flakslug') || Pj.IsA('FlakShell'))
		return "k";
	if (Pj.IsA('UTChunk') || Pj.IsA('Chunk'))
		return "f";
	if (Pj.IsA('TranslocatorTarget') || Pj.IsA('UT_ShellCase') || Pj.IsA('ShellCase'))
		return "";
	if (Pj.IsA('Fragment'))
		return "";
	return "o";
}

// The slot of a pawn in the live data, -1 for none (monsters, players not listed).
function int SlotOf(Pawn P)
{
	local int i;

	if (P == None)
		return -1;
	for (i = 0; i < Core.StCount; i++)
		if (Core.StPawn[i] == P && Core.StListed[i] != 0)
			return i;
	return -1;
}

// Flying projectiles, at most MAXPROJ: the big ones first (redeemer, rockets, grenades, shock
// balls), then plasma, blades and flak slugs, then chunks, gel and the rest. Each: code,
// shooter's slot, position, velocity / 10; several pj lines per sample (k counts them).
function SendProjectiles()
{
	local Projectile Pj;
	local string Code, Text, One;
	local int Sent, Pass, k, Rank;

	for (Pass = 0; Pass < 3 && Sent < MAXPROJ; Pass++)
	{
		foreach AllActors(class'Projectile', Pj)
		{
			if (Sent >= MAXPROJ)
				break;
			if (Pj.bDeleteMe)
				continue;
			Code = ProjCode(Pj);
			if (Code == "")
				continue;
			Rank = 2;
			if (Code == "x" || Code == "r" || Code == "g" || Code == "s")
				Rank = 0;
			else if (Code == "p" || Code == "d" || Code == "k")
				Rank = 1;
			if (Rank != Pass)
				continue;
			One = Code @ SlotOf(Pj.Instigator) @ int(Pj.Location.X) @ int(Pj.Location.Y)
				@ int(Pj.Location.Z) @ Clamp(int(Pj.Velocity.X / 10), -999, 999)
				@ Clamp(int(Pj.Velocity.Y / 10), -999, 999) @ Clamp(int(Pj.Velocity.Z / 10), -999, 999);
			if (Text != "" && Len(Text) + Len(One) + 1 > PROJTEXT)
			{
				SendProjLine(k, Text);
				k++;
				Text = "";
			}
			if (Text == "")
				Text = One;
			else
				Text = Text $ ";" $ One;
			Sent++;
		}
	}
	if (Text != "")
		SendProjLine(k, Text);
}

function SendProjLine(int k, string Text)
{
	Msg.Begin("pj");
	Msg.AddStr("mid", Core.MatchId);
	Msg.AddInt("g", Core.GameNo);
	Msg.AddInt("n", Core.LiveRun());
	Msg.AddInt("k", k);
	Msg.AddStr("p", Text);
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
