import { describe, expect, it } from 'vitest';
import { skeletalLook, skeletalSkin } from '../src/bots/look-preview.service.js';
import { lookSlots } from '../src/bots/models.js';

describe('SkeletalChars skins (decision 352)', () => {
  it('puts on the skin of the team as their own code does, other classes none', () => {
    expect(skeletalSkin('SkeletalChars.XanMk2Bot', 0)).toBe('SkeletalChars.XanBlue');
    expect(skeletalSkin('SkeletalChars.XanMk2Bot', 1)).toBe('SkeletalChars.XanRed');
    expect(skeletalSkin('skeletalchars.xanmk2', null)).toBe('SkeletalChars.XanTitanium');
    expect(skeletalSkin('SkeletalChars.WarBossBot', 0)).toBe('SkeletalChars.WarRed');
    expect(skeletalSkin('SkeletalChars.WarBossBot', null)).toBe('SkeletalChars.WarBlue');
    expect(skeletalSkin('Botpack.TMale1Bot', 0)).toBe('');
  });

  it('keeps a skin of their own, else the team one; the model gets it in every slot (decision 370)', () => {
    expect(skeletalLook('SkeletalChars.XanMk2Bot', 'skeletalchars.xanred', null)).toBe(
      'SkeletalChars.XanRed',
    );
    // UT's default skin of the parent class or a skin of another model: the team's
    expect(skeletalLook('SkeletalChars.XanMk2Bot', 'CommandoSkins.cmdo', 0)).toBe(
      'SkeletalChars.XanBlue',
    );
    expect(skeletalLook('Botpack.TMale1Bot', '', 0)).toBe('');
    const base = {
      defaultSkin: 'CommandoSkins.cmdo',
      meshTextures: [],
      face: '',
      team: null,
      known: new Set(['skeletalchars.xantitanium']),
      listed: new Set(['skeletalchars']),
    };
    const skin = skeletalLook('SkeletalChars.XanMk2Bot', '', null);
    // as a multi-skinned class (what the mod reports) the model had no texture at all
    expect(lookSlots({ ...base, multi: true, skin }).slots.every((s) => !s)).toBe(true);
    expect(lookSlots({ ...base, multi: false, skin }).slots[0]).toBe('SkeletalChars.XanTitanium');
  });
});
