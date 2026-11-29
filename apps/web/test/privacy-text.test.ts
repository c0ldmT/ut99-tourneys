import { describe, expect, it } from 'vitest';
import { linkParts, privacySections, type LegalFacts } from '../src/app/core/privacy-text';

const FACTS: LegalFacts = {
  site: 'Neuro Arena',
  name: 'Max Muster',
  email: 'max@example.org',
  address: [],
  hoster: '',
  sessionDays: 30,
  discordGuild: false,
};

const text = (lang: 'en' | 'de', f: LegalFacts) =>
  privacySections(lang, f)
    .flatMap((s) => [s.h, ...s.body.flat()])
    .join('\n');

describe('privacy policy (decision 374)', () => {
  it('has the same sections in English and German', () => {
    const ids = (lang: 'en' | 'de') => privacySections(lang, FACTS).map((s) => s.id);
    expect(ids('de')).toEqual(ids('en'));
    const sizes = (lang: 'en' | 'de') =>
      privacySections(lang, { ...FACTS, discordGuild: true, hoster: 'H', address: ['A'] }).map(
        (s) => s.body.map((p) => (Array.isArray(p) ? p.length : 1)),
      );
    expect(sizes('de')).toEqual(sizes('en'));
  });

  it('fills every placeholder', () => {
    for (const lang of ['en', 'de'] as const) {
      const t = text(lang, { ...FACTS, hoster: 'Host GmbH', address: ['Street 1'] });
      expect(t).not.toMatch(/\{\w+\}/);
      expect(t).toContain('Max Muster');
      expect(t).toContain('max@example.org');
      expect(t).toContain('Host GmbH');
      expect(t).toContain('Street 1');
      expect(t).toContain('30');
    }
  });

  it('shows the optional parts only with their settings', () => {
    const de = text('de', FACTS);
    expect(de).not.toContain('Liste deiner Discord-Server');
    expect(de).not.toContain('Rechenzentrum');
    expect(de).not.toContain('Postanschrift');
    expect(de).not.toContain('noch nicht eingetragen');
    expect(text('de', { ...FACTS, discordGuild: true })).toContain('Liste deiner Discord-Server');
    const none = text('de', { ...FACTS, name: '', email: '' });
    expect(none).toContain('noch nicht eingetragen');
    expect(none).not.toContain('E-Mail: ');
  });

  it('turns web and e-mail addresses into links', () => {
    expect(linkParts('Mail max@example.org or see https://discord.com/privacy.')).toEqual([
      { t: 'Mail ' },
      { t: 'max@example.org', href: 'mailto:max@example.org' },
      { t: ' or see ' },
      { t: 'https://discord.com/privacy', href: 'https://discord.com/privacy' },
      { t: '.' },
    ]);
  });
});
