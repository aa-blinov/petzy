import { describe, expect, it } from 'vitest';
import { classifyTransition, routeTransitionKey } from '../../src/utils/routeTransition';

describe('routeTransitionKey', () => {
  it('collapses medical card section anchors to the same card key', () => {
    expect(routeTransitionKey('/pets/p1/medical-card/vaccines')).toBe('/pets/p1/medical-card');
    expect(routeTransitionKey('/pets/p1/medical-card/weight')).toBe('/pets/p1/medical-card');
    expect(routeTransitionKey('/pets/p1/medical-card')).toBe('/pets/p1/medical-card');
  });

  it('leaves unrelated routes distinct', () => {
    expect(routeTransitionKey('/pets/p1/edit')).toBe('/pets/p1/edit');
    expect(routeTransitionKey('/pets/p1/medical-profile')).toBe('/pets/p1/medical-profile');
  });
});

describe('classifyTransition', () => {
  it('returns none on initial mount and identical keys', () => {
    expect(classifyTransition(null, '/', 'PUSH')).toBe('none');
    expect(classifyTransition('/pets/p1/medical-card', '/pets/p1/medical-card/weight', 'PUSH')).toBe('none');
  });

  it('classifies switches between main tabs as tab', () => {
    expect(classifyTransition('/', '/medications', 'PUSH')).toBe('tab');
    expect(classifyTransition('/documents', '/pets/p1/medical-card', 'PUSH')).toBe('tab');
    expect(classifyTransition('/settings', '/', 'POP')).toBe('tab');
  });

  it('classifies forward non-tab navigations as push and back/replace as pop', () => {
    expect(classifyTransition('/', '/form/weight', 'PUSH')).toBe('push');
    expect(classifyTransition('/settings', '/pets', 'PUSH')).toBe('push');
    expect(classifyTransition('/form/weight', '/', 'POP')).toBe('pop');
    expect(classifyTransition('/medications/new', '/medications', 'REPLACE')).toBe('pop');
  });

  it('classifies cross-section jumps from a sub-screen to another main tab as tab', () => {
    expect(classifyTransition('/form/weight', '/medications', 'PUSH')).toBe('tab');
    expect(classifyTransition('/pets/p1/edit', '/documents', 'PUSH')).toBe('tab');
    expect(classifyTransition('/medications/new', '/medications', 'PUSH')).toBe('push');
  });
});
