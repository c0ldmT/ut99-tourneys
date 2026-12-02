//=============================================================================
// TourneyTracker
// Mod 0.24.0, experimental live map on the website: where the players and bots of the game in
// progress are, a few times a second (pp), and in Monster Hunt the monsters near the action
// (mp). TourneyCore spawns it only while the bridge asks for it (line "spec"); without that
// line nothing of this runs and nothing is sent.
// Mod 0.25.0: shots. A firing pawn sends its weapon and, with an instant hit weapon, where its
// aim hits (traced from the eyes); flying projectiles go out in pj lines.
// Mod 0.26.0: movers (lifts, doors) that moved since they were last sent go out in mv lines,
// and every 5 s those away from their first key again (for viewers who just came).
// Mod 0.27.0: every pp line carries the weapon held (not only while firing); a monster class
// is described once (ml: mesh, skins, size) before its first mp line, again every 30 s.
// Mod 0.28.1: looks of single monsters (a mapper's own skin, size or mesh, like a boss three
// times as big) go out as looks of their own (ml and mp with l, 1-31); the first look of a
// class seen has no l. The looks keep their numbers for the whole game (run).
// Mod 0.29.0: damage. A pawn's pp line carries d, what it lost of health and armour since
// its line of the sample before (hits as numbers over its head on the website); nothing in the
// first sample of a life.
// Mod 0.30.0: items. The level's items (weapons, ammo, health, armour, powerups as they lie at the
// start) are listed once a game (run); when one goes away (taken, respawns later) or comes back
// it goes out in an it line with its location and the tenths of a second until it is back (0
// there, -1 gone for good), and every 5 s those that are away again (for viewers who just came).
// Mod 0.32.0: single shots. The shock rifle (also InstaGib's) and the sniper rifle fire once per
// fire animation, however long the trigger is held. The tracker watches the weapon's animation
// every tick (a new fire sequence or one that started over is a shot), counts the shots between
// two samples and keeps where the last one hit; a pawn with such a weapon sends sh (0-15) in
// every pp line, with shots hx/hy/hz are the last shot's hit point.
//=============================================================================
class TourneyTracker extends Info;

const MAXMON = 24;   // monster lines per sample
const MAXPROJ = 16;  // projectiles per sample
const PULSEBEAM = 810; // reach of the pulse gun's beam (10 bolts of 81 units)
const MAXMOVERS = 128; // movers followed in a level
const MAXMV = 24;      // mover entries per sample
const PROJTEXT = 180; // characters of projectiles per pj line (the line stays below 255 bytes)
const MAXLOOKS = 32;  // monster looks described per game (run)
const MAXITEMS = 128; // items followed in a level
const MAXIT = 32;     // item entries per sample

var TourneyCore Core;
var TourneyMsg Msg;   // own line builder (the core's is not touched)
var int Samples;
var int SampleHz;     // samples a second (the timer restarts only when it changes)
var Mover MvActor[128];
var int MvX[128];     // each mover's pose as it was last sent (rounded as on the line)
var int MvY[128];
var int MvZ[128];
var int MvP[128];
var int MvW[128];
var int MvR[128];
var int MvCount;
var int MvTick;
var int MvNext;       // where the next sample goes on (more than MAXMV movers moving)
var bool bMvRefresh;
var bool bMoversListed;
var name MlClass[32]; // monster looks known this game (run): class, mesh, skin, multi skins,
var Mesh MlMesh[32];  // draw scale x 100, number within the class (0 = the first seen) and
var Texture MlSkin[32]; // whether its ml line went out since the last refresh
var Texture MlMs[256];
var int MlScale[32];
var int MlVar[32];
var byte MlSent[32];
var int MlCount;
var int MlTick;
var int MlGame;       // game and run the descriptions were sent for
var Pawn HpPawn[32];  // mod 0.29.0: health plus armour per slot as last sent, and of whom
var int HpLast[32];
var int HpDeaths[32]; // its deaths then: a respawn between two samples (1-2 a second) is a new life
var int HpGame;
var Inventory ItActor[128]; // mod 0.30.0: the level's items, where they lie, their state as last
var int ItX[128];           // sent (0 there, 1 away, 2 gone for good, 3 not sent yet) and since
var int ItY[128];           // when (game seconds) it is away
var int ItZ[128];
var int ItSent[128];
var float ItAway[128];
var int ItCount;
var int ItNext;       // where the next sample goes on (more than MAXIT items to send)
var int ItRefreshLeft; // items the refresh has still to look at
var int ItTick;
var int ItGame;       // game and run the items were listed for
var bool bItRefresh;
var Pawn ShPawn[32];     // mod 0.32.0: per slot the pawn, its weapon, the weapon's animation and
var Weapon ShWeapon[32]; // frame and whether it fired its beam at the last tick, the shots counted
var name ShSeq[32];      // since the last pp line and where the last one hit
var float ShFrame[32];
var byte ShFiring[32];
var int ShCount[32];
var vector ShHit[32];

function Init(TourneyCore C, int Hz)
{
	Core = C;
	if (Msg == None)
		Msg = Spawn(class'TourneyMsg');
	Hz = Clamp(Hz, 1, 10);
	// (re)connected: the monster looks go out again (lines sent while the link was down are lost),
	// and the items that are away
	MlUnsent();
	bItRefresh = True;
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
	// a new game (run): nobody's health is known
	if (HpGame != Core.GameNo * 10 + Core.LiveRun())
	{
		HpGame = Core.GameNo * 10 + Core.LiveRun();
		for (i = 0; i < 32; i++)
		{
			HpPawn[i] = None;
			ShCount[i] = 0;
		}
	}
	// The slots of the live data (their lr line went out first); dead pawns are not sent.
	for (i = 0; i < Core.StCount && i < 32; i++)
	{
		P = Core.StPawn[i];
		if (P == None || P.bDeleteMe || Core.StListed[i] == 0 || P.Health <= 0 || P.IsInState('Dying'))
		{
			// dead: the next life starts without a number (and without the last life's shots)
			HpPawn[i] = None;
			ShCount[i] = 0;
			continue;
		}
		SendPawn(i, P);
	}
	// Monster Hunt (the live lines carry the run): monsters every second sample; their looks
	// are described again every 30 s (same numbers) for viewers who just came, anew each game
	MlTick++;
	if (MlGame != Core.GameNo * 10 + Core.LiveRun())
	{
		MlTick = 0;
		MlCount = 0;
		MlGame = Core.GameNo * 10 + Core.LiveRun();
	}
	else if (MlTick >= Max(1, 30 * SampleHz))
	{
		MlTick = 0;
		MlUnsent();
	}
	if (Core.LiveRun() > 0 && (Samples & 1) == 0)
		SendMonsters();
	SendProjectiles();
	SendMovers();
	SendItems();
}

// Position (Unreal units), view (yaw and pitch, 0-255 for a full turn), velocity and flags:
// 1 falling, 2 swimming, 4 firing, 8 ducking.
function SendPawn(int i, Pawn P)
{
	local rotator R;
	local int F, Hp, Deaths;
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
	// the weapon held, also when not firing (0.27.0: the website shows it)
	if (W != None)
		Msg.AddStr("w", WeaponCode(W));
	// mod 0.29.0: health and armour lost since the sample before (pickups in between count
	// against it; a gain sends nothing)
	Hp = P.Health + ArmorOf(P);
	Deaths = -1;
	if (P.PlayerReplicationInfo != None)
		Deaths = int(P.PlayerReplicationInfo.Deaths);
	if (HpPawn[i] == P && HpDeaths[i] == Deaths && HpLast[i] > Hp)
		Msg.AddInt("d", HpLast[i] - Hp);
	HpPawn[i] = P;
	HpLast[i] = Hp;
	HpDeaths[i] = Deaths;
	// mod 0.32.0: single shots since the line before (also when the weapon changed since), the
	// last one's hit point; with such a weapon in the hand sh is always sent (0: none)
	if (i < 32 && (ShCount[i] > 0 || (W != None && SingleShotWeapon(W))))
	{
		Msg.AddInt("sh", ShCount[i]);
		if (ShCount[i] > 0)
		{
			Msg.AddInt("hx", int(ShHit[i].X));
			Msg.AddInt("hy", int(ShHit[i].Y));
			Msg.AddInt("hz", int(ShHit[i].Z));
		}
		ShCount[i] = 0;
		Core.Link.SendLine(Msg.Finish());
		return;
	}
	if ((F & 4) != 0 && W != None)
	{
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

// Mod 0.32.0: weapons whose beam the website draws as single shots (shock and sniper rifles).
function bool SingleShotWeapon(Weapon W)
{
	return W.IsA('ShockRifle') || W.IsA('ASMD') || W.IsA('SniperRifle') || W.IsA('Rifle');
}

// Mod 0.32.0: a shot of a single shot weapon is a fire animation that began (a new sequence) or
// started over (its frame went back) while the weapon fires its beam: the primary fire, and the
// alternate fire of InstaGib's rifle (a beam too). Counted per slot until the next pp line.
event Tick(float DeltaTime)
{
	local int i;
	local Pawn P;
	local Weapon W;
	local bool bBeamFire, bNew;

	if (Core == None || Core.Game == None || !Core.bGameLive || Core.bTourneyPaused)
		return;
	for (i = 0; i < Core.StCount && i < 32; i++)
	{
		P = Core.StPawn[i];
		// another pawn in the slot: the shots counted were the one before's
		if (P != ShPawn[i])
		{
			ShPawn[i] = P;
			ShCount[i] = 0;
			ShWeapon[i] = None;
		}
		if (P == None || P.bDeleteMe || P.Health <= 0)
		{
			ShWeapon[i] = None;
			continue;
		}
		W = P.Weapon;
		if (W == None || (W != ShWeapon[i] && !SingleShotWeapon(W)))
		{
			ShWeapon[i] = None;
			ShFiring[i] = 0;
			continue;
		}
		bBeamFire = W.IsInState('NormalFire');
		if (W.IsInState('AltFiring') && W.IsA('SuperShockRifle'))
			bBeamFire = True;
		bNew = False;
		if (bBeamFire)
		{
			// a fire animation that began or started over, or the beam fire that began (a
			// shot right after the trigger was let go may not restart a looping animation)
			if (W != ShWeapon[i] || W.AnimSequence != ShSeq[i] || ShFiring[i] == 0)
				bNew = True;
			else if (W.AnimFrame < ShFrame[i] - 0.01)
				bNew = True;
		}
		ShWeapon[i] = W;
		ShSeq[i] = W.AnimSequence;
		ShFrame[i] = W.AnimFrame;
		ShFiring[i] = 0;
		if (bBeamFire)
			ShFiring[i] = 1;
		if (bNew && ShCount[i] < 15)
		{
			ShCount[i]++;
			ShHit[i] = AimHit(P, W);
		}
	}
}

// Where a shot hits, traced from the eyes along the weapon's aim of that shot (AdjustedAim, set by
// its TraceFire with the bot's aim error and the player's autoaim) as the weapons trace (0.32.0).
function vector AimHit(Pawn P, Weapon W)
{
	local rotator R;
	local vector HitLoc, HitNorm, StartPt, EndPt;
	local Actor Other;

	R = W.AdjustedAim;
	StartPt = P.Location;
	StartPt.Z += P.EyeHeight;
	EndPt = StartPt + 10000 * vector(R);
	Other = P.TraceShot(HitLoc, HitNorm, EndPt, StartPt);
	if (Other == None)
		HitLoc = EndPt;
	return HitLoc;
}

// All armour charges of a pawn, as the HUD (and the st line) adds them.
function int ArmorOf(Pawn P)
{
	local Inventory Inv;
	local int Sum, n;

	for (Inv = P.Inventory; Inv != None && n < 100; Inv = Inv.Inventory)
	{
		n++;
		if (Inv.bIsAnArmor)
			Sum += Inv.Charge;
	}
	return Max(Sum, 0);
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

// The level's movers, once: hidden ones left out (the server moved them out of the way), and
// those whose name does not fit the line. As sent: their first key, which is where the website
// draws them (the game starts most there; the others go out with the first sample).
function ListMovers()
{
	local Mover M;
	local vector L;
	local rotator R;

	bMoversListed = True;
	MvCount = 0;
	foreach AllActors(class'Mover', M)
	{
		if (MvCount >= MAXMOVERS)
			break;
		if ((M.bHidden && !M.bCollideActors) || !NameOk(string(M.Name)))
			continue;
		MvActor[MvCount] = M;
		L = M.BasePos + M.KeyPos[0];
		R = M.BaseRot + M.KeyRot[0];
		MvX[MvCount] = int(L.X);
		MvY[MvCount] = int(L.Y);
		MvZ[MvCount] = int(L.Z);
		MvP[MvCount] = R.Pitch & 65535;
		MvW[MvCount] = R.Yaw & 65535;
		MvR[MvCount] = R.Roll & 65535;
		MvCount++;
	}
}

// Letters, digits, "_", "." and "-" only, at most 32 (the line's format, one byte each).
function bool NameOk(string S)
{
	local int i, A;

	if (S == "" || Len(S) > 32)
		return false;
	for (i = 0; i < Len(S); i++)
	{
		A = Asc(Mid(S, i, 1));
		if ((A >= 48 && A <= 57) || (A >= 65 && A <= 90) || (A >= 97 && A <= 122))
			continue;
		if (A != 95 && A != 46 && A != 45)
			return false;
	}
	return true;
}

// Movers whose pose (rounded as sent) changed since they were last sent, at most MAXMV a
// sample, taking turns from where the last sample stopped; every 5 s (until a sample got
// round all of them) also those away from their first key. Each: actor name, location,
// rotation 0-65535; several mv lines per sample (k counts them). Nothing while the link is
// down (a line lost there would never be repaired).
function SendMovers()
{
	local Mover M;
	local int i, j, Sent, k, Px, Py, Pz, Rp, Ry, Rr;
	local string Text, One;
	local vector L;
	local rotator B;

	if (!bMoversListed)
		ListMovers();
	if (MvCount == 0 || !Core.Link.bOpen)
		return;
	MvTick++;
	if (MvTick >= Max(1, 5 * SampleHz))
	{
		MvTick = 0;
		bMvRefresh = True;
	}
	for (j = 0; j < MvCount; j++)
	{
		if (Sent >= MAXMV)
			break;
		i = MvNext + j;
		if (i >= MvCount)
			i -= MvCount;
		M = MvActor[i];
		if (M == None || M.bDeleteMe)
			continue;
		Px = int(M.Location.X);
		Py = int(M.Location.Y);
		Pz = int(M.Location.Z);
		Rp = M.Rotation.Pitch & 65535;
		Ry = M.Rotation.Yaw & 65535;
		Rr = M.Rotation.Roll & 65535;
		if (Px == MvX[i] && Py == MvY[i] && Pz == MvZ[i] && Rp == MvP[i] && Ry == MvW[i] && Rr == MvR[i])
		{
			if (!bMvRefresh)
				continue;
			L = M.BasePos + M.KeyPos[0];
			B = M.BaseRot + M.KeyRot[0];
			if (Px == int(L.X) && Py == int(L.Y) && Pz == int(L.Z) && Rp == (B.Pitch & 65535)
				&& Ry == (B.Yaw & 65535) && Rr == (B.Roll & 65535))
				continue;
		}
		One = string(M.Name) @ Px @ Py @ Pz @ Rp @ Ry @ Rr;
		if (Text != "" && Len(Text) + Len(One) + 1 > PROJTEXT)
		{
			SendMoverLine(k, Text);
			k++;
			Text = "";
		}
		if (Text == "")
			Text = One;
		else
			Text = Text $ ";" $ One;
		MvX[i] = Px;
		MvY[i] = Py;
		MvZ[i] = Pz;
		MvP[i] = Rp;
		MvW[i] = Ry;
		MvR[i] = Rr;
		Sent++;
	}
	if (j < MvCount)
	{
		// the next sample goes on from here
		MvNext = MvNext + j;
		if (MvNext >= MvCount)
			MvNext -= MvCount;
	}
	else
		bMvRefresh = False;
	if (Text != "")
		SendMoverLine(k, Text);
}

function SendMoverLine(int k, string Text)
{
	Msg.Begin("mv");
	Msg.AddStr("mid", Core.MatchId);
	Msg.AddInt("g", Core.GameNo);
	Msg.AddInt("n", Core.LiveRun());
	Msg.AddInt("k", k);
	Msg.AddStr("m", Text);
	Core.Link.SendLine(Msg.Finish());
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

// All known monster looks go out again before their next mp line.
function MlUnsent()
{
	local int i;

	for (i = 0; i < MAXLOOKS; i++)
		MlSent[i] = 0;
}

// The monster's look among those known this game (-1 none): its own mesh, skin, multi skins and
// size, a new one while there is room (numbered within its class), else its class's first.
function int LookOf(ScriptedPawn M)
{
	local int i, j, Sc, Nr, First;
	local Mesh Me;
	local bool bSame;

	Me = M.Mesh;
	if (Me == None)
		Me = M.default.Mesh;
	Sc = Clamp(int(M.DrawScale * 100), 1, 9999);
	Nr = 0;
	First = -1;
	for (i = 0; i < MlCount; i++)
	{
		if (MlClass[i] != M.Class.Name)
			continue;
		if (First < 0)
			First = i;
		Nr++;
		if (MlMesh[i] != Me || MlSkin[i] != M.Skin || MlScale[i] != Sc)
			continue;
		bSame = true;
		for (j = 0; j < 8 && bSame; j++)
			if (MlMs[i * 8 + j] != M.MultiSkins[j])
				bSame = false;
		if (bSame)
			return i;
	}
	if (MlCount >= MAXLOOKS || Nr > 31)
		return First;
	i = MlCount;
	MlCount++;
	MlClass[i] = M.Class.Name;
	MlMesh[i] = Me;
	MlSkin[i] = M.Skin;
	MlScale[i] = Sc;
	for (j = 0; j < 8; j++)
		MlMs[i * 8 + j] = M.MultiSkins[j];
	MlVar[i] = Nr;
	MlSent[i] = 0;
	return i;
}

// A monster: its actor name (unique in the level), class, position, yaw, boss, health and its
// look if it is not the first of its class. The look is described first if it was not lately.
function SendMonster(ScriptedPawn M)
{
	local int k;

	k = LookOf(M);
	if (k >= 0 && MlSent[k] == 0)
	{
		MlSent[k] = 1;
		SendMonsterLook(k);
	}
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
	if (k >= 0 && MlVar[k] > 0)
		Msg.AddInt("l", MlVar[k]);
	Core.Link.SendLine(Msg.Finish());
}

// How a monster look k looks: mesh, skin, multi skins (";" between them, empty slots too), draw
// scale x 100, its number within the class if not the first. Before 0.28.1 the class defaults;
// now a single big or recoloured monster has a look of its own and does not change its class.
// Names that do not fit the line whole are left out (with l at most 250 bytes: multi skins
// up to 50 characters).
function SendMonsterLook(int k)
{
	local string Multi, One;
	local int i, Last;
	local Mesh Me;
	local Texture Sk;

	Me = MlMesh[k];
	if (Me == None || Len(string(Me)) > 40)
		return;
	Last = -1;
	for (i = 0; i < 8; i++)
		if (MlMs[k * 8 + i] != None)
			Last = i;
	for (i = 0; i <= Last; i++)
	{
		One = "";
		if (MlMs[k * 8 + i] != None)
			One = string(MlMs[k * 8 + i]);
		if (Len(Multi) + Len(One) + 1 > 50)
			break;
		if (i > 0)
			Multi = Multi $ ";";
		Multi = Multi $ One;
	}
	Sk = MlSkin[k];
	Msg.Begin("ml");
	Msg.AddStr("mid", Core.MatchId);
	Msg.AddInt("g", Core.GameNo);
	Msg.AddInt("n", Core.LiveRun());
	Msg.AddStr("c", Msg.FitWire(string(MlClass[k]), 24));
	Msg.AddStr("m", string(Me));
	if (Sk != None && Len(string(Sk)) <= 40)
		Msg.AddStr("s", string(Sk));
	if (Multi != "")
		Msg.AddStr("ms", Msg.FitWire(Multi, 50));
	Msg.AddInt("d", MlScale[k]);
	if (MlVar[k] > 0)
		Msg.AddInt("l", MlVar[k]);
	Core.Link.SendLine(Msg.Finish());
}

// The level's items as they lie: not held, not thrown out (a dropped weapon goes away for
// good), waiting to be picked up or to respawn, and where (they do not move). Anew each game
// (run).
function ListItems()
{
	local Inventory Inv;

	ItCount = 0;
	ItTick = 0;
	ItNext = 0;
	ItRefreshLeft = 0;
	foreach AllActors(class'Inventory', Inv)
	{
		if (ItCount >= MAXITEMS)
			break;
		// a held item put down (a mutator's replacement without an inventory spot is one too,
		// lying still) is listed; one falling from a corpse is not
		if (Inv.bDeleteMe || Inv.Owner != None || Inv.bTossedOut)
			continue;
		if (Inv.bHeldItem && Inv.Physics == PHYS_Falling)
			continue;
		if (!Inv.IsInState('Pickup') && !Inv.IsInState('Sleeping'))
			continue;
		ItActor[ItCount] = Inv;
		ItX[ItCount] = int(Inv.Location.X);
		ItY[ItCount] = int(Inv.Location.Y);
		ItZ[ItCount] = int(Inv.Location.Z);
		ItSent[ItCount] = 3;
		ItAway[ItCount] = Level.TimeSeconds;
		// there, as the website assumes: nothing to send
		if (ItemState(ItCount) == 0)
			ItSent[ItCount] = 0;
		ItCount++;
	}
}

// 0 there, 1 away (respawns), 2 gone for good (picked up without a respawn, destroyed, hidden).
function int ItemState(int i)
{
	local Inventory Inv;

	Inv = ItActor[i];
	if (Inv == None || Inv.bDeleteMe || Inv.Owner != None)
		return 2;
	if (Inv.IsInState('Sleeping'))
		return 1;
	if (Inv.bHidden)
		return 2;
	return 0;
}

// Items that went away or came back since they were last sent, and every 5 s those away; at
// most MAXIT a sample, taking turns from where the last sample stopped. Each: location, tenths
// of a second until it is back (real time: the respawn counts in game time), 0 there, -1 gone.
// Several it lines per sample (k counts them). Nothing while the link is down (a line lost
// there would not be repaired).
function SendItems()
{
	local int i, j, k, St, R, Sent;
	local float Rest;
	local string Text, One;
	local Inventory Inv;
	local bool bSend;

	if (ItGame != Core.GameNo * 10 + Core.LiveRun())
	{
		ItGame = Core.GameNo * 10 + Core.LiveRun();
		ListItems();
	}
	if (ItCount == 0 || !Core.Link.bOpen)
		return;
	ItTick++;
	if (ItTick >= Max(1, 5 * SampleHz))
	{
		ItTick = 0;
		bItRefresh = True;
	}
	if (bItRefresh && ItRefreshLeft <= 0)
		ItRefreshLeft = ItCount;
	for (j = 0; j < ItCount; j++)
	{
		if (Sent >= MAXIT)
			break;
		i = ItNext + j;
		if (i >= ItCount)
			i -= ItCount;
		St = ItemState(i);
		Inv = ItActor[i];
		bSend = St != ItSent[i] || (bItRefresh && St != 0);
		if (St == 1)
		{
			if (ItSent[i] != 1)
				ItAway[i] = Level.TimeSeconds;
			// still asleep after its time: taken again the moment it came back (as often as that)
			else if (Level.TimeSeconds - ItAway[i] > Inv.RespawnTime + 2.0)
			{
				while (ItAway[i] + Inv.RespawnTime + 0.3 <= Level.TimeSeconds)
					ItAway[i] += Inv.RespawnTime + 0.3;
				bSend = True;
			}
		}
		if (!bSend)
			continue;
		R = 0;
		if (St == 2)
			R = -1;
		else if (St == 1)
		{
			// UT plays the respawn effect 0.3 s before it is there
			Rest = Inv.RespawnTime + 0.3 - (Level.TimeSeconds - ItAway[i]);
			R = Max(1, int(10.0 * Rest / FMax(Level.TimeDilation, 0.1) + 0.5));
		}
		One = string(ItX[i]) @ ItY[i] @ ItZ[i] @ R;
		if (Text != "" && Len(Text) + Len(One) + 1 > PROJTEXT)
		{
			SendItemLine(k, Text);
			k++;
			Text = "";
		}
		if (Text == "")
			Text = One;
		else
			Text = Text $ ";" $ One;
		ItSent[i] = St;
		Sent++;
	}
	// the next sample goes on from here; the refresh ends when it got round all of them
	ItNext = ItNext + j;
	if (ItNext >= ItCount)
		ItNext -= ItCount;
	if (bItRefresh)
	{
		ItRefreshLeft -= j;
		if (ItRefreshLeft <= 0)
			bItRefresh = False;
	}
	if (Text != "")
		SendItemLine(k, Text);
}

function SendItemLine(int k, string Text)
{
	Msg.Begin("it");
	Msg.AddStr("mid", Core.MatchId);
	Msg.AddInt("g", Core.GameNo);
	Msg.AddInt("n", Core.LiveRun());
	Msg.AddInt("k", k);
	Msg.AddStr("i", Text);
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
	ItGame=-1
}
