import { describe, expect, it } from 'vitest';
import { newProtocol } from './protocol.js';

describe('protocolo do chamado', () => {
  it('usa a data de São Paulo e sufixo de 6 caracteres', () => {
    expect(newProtocol(new Date('2026-12-08T02:00:00Z'))).toMatch(/^GN-20261207-[A-Z2-9]{6}$/);
  });
  it('não repete em sequência', () => {
    const set = new Set(Array.from({ length: 200 }, () => newProtocol()));
    expect(set.size).toBe(200);
  });
});
