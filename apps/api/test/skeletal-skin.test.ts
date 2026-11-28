import { describe, expect, it } from 'vitest';
import { skeletalSkin } from '../src/bots/look-preview.service.js';

describe('SkeletalChars skins (decision 352)', () => {
  it('puts on the skin of the team as their own code does, other classes none', () => {
    expect(skeletalSkin('SkeletalChars.XanMk2Bot', 0)).toBe('SkeletalChars.XanBlue');
    expect(skeletalSkin('SkeletalChars.XanMk2Bot', 1)).toBe('SkeletalChars.XanRed');
    expect(skeletalSkin('skeletalchars.xanmk2', null)).toBe('SkeletalChars.XanTitanium');
    expect(skeletalSkin('SkeletalChars.WarBossBot', 0)).toBe('SkeletalChars.WarRed');
    expect(skeletalSkin('SkeletalChars.WarBossBot', null)).toBe('SkeletalChars.WarBlue');
    expect(skeletalSkin('Botpack.TMale1Bot', 0)).toBe('');
  });
});
