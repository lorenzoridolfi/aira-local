import { describe, it, expect, beforeEach } from 'vitest';
import { ListMjvMembersUseCase } from '../list-mjv-members.usecase';
import type {
  MjvMemberRepository,
  ListInternalMembersFilter,
  PaginatedMjvMembers,
} from '../../../domain/mjv-assignment/mjv-member.repository';
import type { MjvMemberProps } from '../../../domain/mjv-assignment/mjv-member.types';

class InMemoryMemberRepository implements MjvMemberRepository {
  lastFilter: ListInternalMembersFilter | null = null;
  result: PaginatedMjvMembers = { data: [], total: 0 };

  async findAll(filter: ListInternalMembersFilter): Promise<PaginatedMjvMembers> {
    this.lastFilter = filter;
    return this.result;
  }

  async findById(id: string): Promise<MjvMemberProps | null> {
    return this.result.data.find((m) => m.id === id) ?? null;
  }

  async findKeycloakId(_id: string): Promise<string | null> { return null; }
  async updateRole(_id: string, _role: string): Promise<MjvMemberProps> { return this.result.data[0]!; }
  async countByRole(_role: string): Promise<number> { return 0; }
  async disable(_id: string): Promise<MjvMemberProps> { return this.result.data[0]!; }
  async enable(_id: string): Promise<MjvMemberProps> { return this.result.data[0]!; }
  async findByEmail(email: string): Promise<MjvMemberProps | null> {
    return this.result.data.find((m) => m.email === email) ?? null;
  }
}

describe('ListMjvMembersUseCase', () => {
  let useCase: ListMjvMembersUseCase;
  let repo: InMemoryMemberRepository;

  beforeEach(() => {
    repo = new InMemoryMemberRepository();
    useCase = new ListMjvMembersUseCase(repo);
  });

  it("mapeia role 'admin' para appRole 'mjv-admin' no filtro do repo", async () => {
    await useCase.execute({ page: 1, limit: 10, role: 'admin' });

    expect(repo.lastFilter?.appRole).toBe('mjv-admin');
  });

  it("mapeia role 'member' para appRole 'mjv-member' no filtro do repo", async () => {
    await useCase.execute({ page: 1, limit: 10, role: 'member' });

    expect(repo.lastFilter?.appRole).toBe('mjv-member');
  });

  it('mapeia role undefined para appRole undefined no filtro do repo', async () => {
    await useCase.execute({ page: 1, limit: 10 });

    expect(repo.lastFilter?.appRole).toBeUndefined();
  });

  it('repassa search para o repo', async () => {
    await useCase.execute({ page: 2, limit: 5, search: 'ana' });

    expect(repo.lastFilter?.search).toBe('ana');
    expect(repo.lastFilter?.page).toBe(2);
    expect(repo.lastFilter?.limit).toBe(5);
  });

  it('monta envelope ecoando page/limit do input e data/total do repo', async () => {
    const members: MjvMemberProps[] = [
      {
        id: 'mjv-1',
        email: 'a@mjv.com',
        name: 'Ana',
        appRole: 'mjv-admin',
        status: 'active',
        createdAt: new Date(),
        lastAccessAt: null,
      },
    ];
    repo.result = { data: members, total: 42 };

    const output = await useCase.execute({ page: 3, limit: 20 });

    expect(output).toEqual({
      data: members,
      total: 42,
      page: 3,
      limit: 20,
    });
  });
});
