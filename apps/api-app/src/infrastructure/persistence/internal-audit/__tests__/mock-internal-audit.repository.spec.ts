import { describe, it, expect, beforeEach } from 'vitest';
import { MockInternalAuditRepository } from '../mock-internal-audit.repository';
import { InternalAudit } from '../../../../domain/internal-audit/internal-audit.entity';

// Repositório de mock, mas NÃO é código morto: é ele que serve a tela de auditoria
// interna enquanto o Prisma não tem os models. Os testes travam as três regras que ele
// implementa e que a tela depende:
//
//  1. `findPaginated` só devolve ator INTERNO (`actorRole` começando em `mjv-`). É o
//     filtro que separa auditoria interna de auditoria de cliente;
//  2. as três buscas ordenam do mais recente para o mais antigo e paginam por fatia;
//  3. `save` é upsert por id — evento reeditado substitui, evento novo entra no topo.
//
// ⚠️ Cada instância recria seu próprio `store` a partir da constante de módulo, então um
// teste não contamina o outro. O `beforeEach` abaixo depende disso.

function makeEvento(over: Partial<Record<string, unknown>> = {}) {
  return InternalAudit.reconstitute({
    id: 'novo-1',
    event: 'Evento de teste',
    actor: 'Ana Silva (MJV)',
    actorRole: 'mjv-admin',
    detail: null,
    severity: 'info',
    timestamp: new Date('2026-06-01T00:00:00Z'),
    createdAt: new Date('2026-06-01T00:00:00Z'),
    ...over,
  } as never);
}

describe('MockInternalAuditRepository', () => {
  let repo: MockInternalAuditRepository;

  beforeEach(() => {
    repo = new MockInternalAuditRepository();
  });

  it('parte de um acervo não vazio (a tela nunca abre em branco)', async () => {
    const pagina = await repo.findPaginated(1, 100);

    expect(pagina.total).toBeGreaterThan(0);
  });

  describe('findPaginated', () => {
    it('devolve APENAS atores internos (actorRole começando em mjv-)', async () => {
      const pagina = await repo.findPaginated(1, 100);

      expect(pagina.items.length).toBeGreaterThan(0);
      for (const item of pagina.items) {
        expect(item.actorRole.startsWith('mjv-')).toBe(true);
      }
    });

    it('exclui o evento de ator desconhecido do acervo semeado', async () => {
      const pagina = await repo.findPaginated(1, 100);

      expect(pagina.items.some((e) => e.actorRole === 'unknown')).toBe(false);
    });

    it('ordena do mais recente para o mais antigo', async () => {
      const { items } = await repo.findPaginated(1, 100);

      const tempos = items.map((e) => e.createdAt.getTime());
      expect(tempos).toEqual([...tempos].sort((a, b) => b - a));
    });

    it('pagina por fatia e mantém page/limit na resposta', async () => {
      const primeira = await repo.findPaginated(1, 3);
      const segunda = await repo.findPaginated(2, 3);

      expect(primeira.items).toHaveLength(3);
      expect(primeira.page).toBe(1);
      expect(primeira.limit).toBe(3);
      expect(segunda.page).toBe(2);
      expect(segunda.items[0]!.id).not.toBe(primeira.items[0]!.id);
    });

    it('o total é do conjunto FILTRADO, não da página', async () => {
      const pagina = await repo.findPaginated(1, 2);

      expect(pagina.items).toHaveLength(2);
      expect(pagina.total).toBeGreaterThan(2);
    });

    it('devolve página vazia além do fim, sem estourar', async () => {
      const pagina = await repo.findPaginated(999, 10);

      expect(pagina.items).toEqual([]);
      expect(pagina.total).toBeGreaterThan(0);
    });
  });

  describe('findByActors', () => {
    it('devolve só os eventos dos atores pedidos', async () => {
      const pagina = await repo.findByActors(['Ana Silva (MJV)'], 1, 100);

      expect(pagina.items.length).toBeGreaterThan(0);
      for (const item of pagina.items) {
        expect(item.actor).toBe('Ana Silva (MJV)');
      }
    });

    it('aceita vários atores de uma vez', async () => {
      const pagina = await repo.findByActors(['Ana Silva (MJV)', 'Bruno Lima (MJV)'], 1, 100);
      const atores = new Set(pagina.items.map((e) => e.actor));

      expect(atores).toEqual(new Set(['Ana Silva (MJV)', 'Bruno Lima (MJV)']));
    });

    it('NÃO aplica o filtro de ator interno — aqui a lista de atores manda', async () => {
      // `findPaginated` esconde o ator `unknown`; `findByActors` não. A diferença é
      // intencional: quem pede um ator explicitamente quer ver o que ele fez.
      const pagina = await repo.findByActors(['desconhecido'], 1, 100);

      expect(pagina.items.length).toBeGreaterThan(0);
      expect(pagina.items[0]!.actorRole).toBe('unknown');
    });

    it('devolve vazio para ator inexistente', async () => {
      const pagina = await repo.findByActors(['Ninguém'], 1, 100);

      expect(pagina.items).toEqual([]);
      expect(pagina.total).toBe(0);
    });

    it('ordena do mais recente para o mais antigo', async () => {
      const { items } = await repo.findByActors(['Ana Silva (MJV)'], 1, 100);

      const tempos = items.map((e) => e.createdAt.getTime());
      expect(tempos).toEqual([...tempos].sort((a, b) => b - a));
    });
  });

  describe('findByTenantId', () => {
    it('devolve vazio quando nenhum evento tem tenant (o acervo semeado é global)', async () => {
      const pagina = await repo.findByTenantId('tenant-1', 1, 100);

      expect(pagina.items).toEqual([]);
      expect(pagina.total).toBe(0);
    });

    it('encontra o evento gravado com o tenant pedido', async () => {
      await repo.save(makeEvento({ id: 'iau-tenant', tenantId: 'tenant-1' }));

      const pagina = await repo.findByTenantId('tenant-1', 1, 100);

      expect(pagina.items).toHaveLength(1);
      expect(pagina.items[0]!.id).toBe('iau-tenant');
    });

    it('não devolve evento de outro tenant', async () => {
      await repo.save(makeEvento({ id: 'iau-tenant', tenantId: 'tenant-1' }));

      const pagina = await repo.findByTenantId('outro-tenant', 1, 100);

      expect(pagina.items).toEqual([]);
    });
  });

  describe('save', () => {
    it('insere evento novo no topo do acervo', async () => {
      await repo.save(makeEvento({ id: 'iau-novo' }));

      const pagina = await repo.findByActors(['Ana Silva (MJV)'], 1, 100);
      expect(pagina.items.some((e) => e.id === 'iau-novo')).toBe(true);
    });

    it('substitui o evento existente em vez de duplicar', async () => {
      const antes = await repo.findPaginated(1, 100);

      await repo.save(makeEvento({ id: 'iau-1', event: 'Texto reescrito' }));

      const depois = await repo.findPaginated(1, 100);
      expect(depois.total).toBe(antes.total);
      expect(depois.items.find((e) => e.id === 'iau-1')!.event).toBe('Texto reescrito');
    });

    it('não vaza estado entre instâncias', async () => {
      await repo.save(makeEvento({ id: 'iau-so-desta-instancia' }));

      const outra = new MockInternalAuditRepository();
      const pagina = await outra.findPaginated(1, 100);

      expect(pagina.items.some((e) => e.id === 'iau-so-desta-instancia')).toBe(false);
    });
  });
});
