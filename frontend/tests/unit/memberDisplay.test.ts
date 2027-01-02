import { describe, expect, it } from 'vitest';
import { actorLabel, memberDisplayName, memberLabelWithLogin } from '../../src/utils/memberDisplay';

describe('memberDisplay', () => {
  const names = { ux_partner: 'Андрей', ux_blank: '   ' };

  it('returns trimmed display name or falls back to login', () => {
    expect(memberDisplayName('ux_partner', names)).toBe('Андрей');
    expect(memberDisplayName('ux_blank', names)).toBe('ux_blank');
    expect(memberDisplayName('unknown', names)).toBe('unknown');
    expect(memberDisplayName(null, names)).toBe('');
  });

  it('formats full name with login when distinct', () => {
    expect(memberLabelWithLogin('ux_daughter', 'Ольга')).toBe('Ольга (ux_daughter)');
    expect(memberLabelWithLogin('olga', 'olga')).toBe('olga');
    expect(memberLabelWithLogin('ux_daughter', '')).toBe('ux_daughter');
  });

  it('returns Вы for current user and display name for others', () => {
    expect(actorLabel('ux_elena', 'ux_elena', names)).toBe('Вы');
    expect(actorLabel('ux_partner', 'ux_elena', names)).toBe('Андрей');
    expect(actorLabel('other', 'ux_elena', names)).toBe('other');
  });
});
