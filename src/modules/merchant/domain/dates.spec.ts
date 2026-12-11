import { describe, expect, it } from 'vitest';
import { addDays, formatDateTime, formatDay, saoPauloInstant, todayInSaoPaulo } from './dates.js';

describe('datas no fuso de São Paulo', () => {
  it('o dia vira em São Paulo, não em UTC', () => {
    expect(todayInSaoPaulo(new Date('2026-12-08T02:30:00Z'))).toBe('2026-12-07');
    expect(todayInSaoPaulo(new Date('2026-12-08T03:30:00Z'))).toBe('2026-12-08');
  });
  it('soma dias atravessando mês e ano', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-12-07', 30)).toBe('2027-01-06');
  });
  it('formata dia e instante', () => {
    expect(formatDay('2026-12-07')).toBe('07/12/2026');
    expect(formatDateTime(saoPauloInstant('2026-12-07', '16:48'))).toBe('07/12/2026 16:48');
  });
});
