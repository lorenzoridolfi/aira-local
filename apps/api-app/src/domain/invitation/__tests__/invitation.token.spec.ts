import { describe, it, expect } from 'vitest';
import { gerarToken, hashToken } from '../invitation.token';

describe('invitation.token', () => {
  describe('gerarToken', () => {
    it('devolve 32 bytes em base64url — 43 chars, sem padding', () => {
      const token = gerarToken();

      expect(token).toHaveLength(43);
      expect(token).not.toContain('=');
      // base64url: nada de '+' nem '/', que quebrariam o token dentro de uma URL.
      expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(token, 'base64url')).toHaveLength(32);
    });

    it('não se repete', () => {
      const tokens = new Set(Array.from({ length: 500 }, () => gerarToken()));

      expect(tokens.size).toBe(500);
    });

    it('não tem formato de UUID — não dá para reconhecer nem enumerar como tal', () => {
      expect(gerarToken()).not.toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
      );
    });
  });

  describe('hashToken', () => {
    it('é determinístico — é o que permite o lookup indexado', () => {
      const token = gerarToken();

      expect(hashToken(token)).toBe(hashToken(token));
    });

    it('devolve SHA-256 em hex (64 chars)', () => {
      const hash = hashToken(gerarToken());

      expect(hash).toMatch(/^[0-9a-f]{64}$/);
    });

    it('bate com o SHA-256 conhecido de uma entrada fixa', () => {
      // Vetor de referência público: se alguém trocar o algoritmo, os tokens já
      // emitidos param de validar em silêncio. Este caso quebra antes.
      expect(hashToken('abc')).toBe(
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
      );
    });

    it('tokens distintos produzem hashes distintos', () => {
      expect(hashToken(gerarToken())).not.toBe(hashToken(gerarToken()));
    });

    it('o token não é derivável do hash — o hash não o contém', () => {
      const token = gerarToken();

      expect(hashToken(token)).not.toContain(token);
      expect(hashToken(token)).not.toBe(token);
    });

    it('o hash sintético dos legados nunca colide com um hash real', () => {
      // O backfill grava `'legacy:' || uuid` (43 chars, com ':'), justamente
      // para não existir token que valide contra aquelas linhas.
      const hash = hashToken(gerarToken());

      expect(hash.startsWith('legacy:')).toBe(false);
      expect(hash).toHaveLength(64);
    });
  });
});
