import { describe, expect, it } from 'vitest';
import { clock, seconds, toCyrillic, translator } from './i18n';

describe('translator', () => {
  it('speaks Serbian by default, and English and Cyrillic when the page says so', () => {
    expect(translator('sr')('youAreIt')).toBe('Ti si šuga!');
    expect(translator('xx')('youAreIt')).toBe('Ti si šuga!');
    expect(translator('en')('youAreIt')).toBe('You are it!');
    expect(translator('sr-Cyrl')('youAreIt')).toBe('Ти си шуга!');
  });

  it('fills in names and keys after the conversion, as they are', () => {
    expect(translator('sr-Cyrl')('isIt', 'nikola')).toBe('nikola је шуга');
    expect(translator('sr-Cyrl')('hint', 'WASD')).toContain('Стрелице или WASD,');
  });
});

describe('toCyrillic', () => {
  it('takes the two-letter sounds as one', () => {
    expect(toCyrillic('Ljubav njiva Džep')).toBe('Љубав њива Џеп');
  });
});

describe('numbers', () => {
  it('writes seconds with one decimal and a clock in minutes', () => {
    expect(seconds(4250, 'en')).toBe('4.3');
    expect(seconds(4250, 'sr')).toBe('4,3');
    expect(clock(61_000)).toBe('1:01');
    expect(clock(59_001)).toBe('1:00');
    expect(clock(0)).toBe('0:00');
  });
});
