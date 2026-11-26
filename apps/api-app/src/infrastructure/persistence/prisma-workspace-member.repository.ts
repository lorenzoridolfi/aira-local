import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { WorkspaceMember, WorkspaceMemberRole, type WorkspaceMemberRepository } from '../../domain/workspace-member';

@Injectable()
export class PrismaWorkspaceMemberRepository implements WorkspaceMemberRepository {
  constructor(private readonly prisma: PrismaService) {}

  async add(member: WorkspaceMember): Promise<void> {
    const props = member.toProps();
    await this.prisma.workspaceMember.create({
      data: {
        id: props.id,
        tenantId: props.tenantId,
        workspaceId: props.workspaceId,
        userId: props.userId,
        role: props.role,
      },
    });
  }

  async findByWorkspaceAndUser(workspaceId: string, userId: string, tenantId: string): Promise<WorkspaceMember | null> {
    const row = await this.prisma.workspaceMember.findFirst({
      where: { workspaceId, userId, tenantId },
    });
    if (!row) return null;

    return WorkspaceMember.reconstitute({
      id: row.id,
      tenantId: row.tenantId,
      workspaceId: row.workspaceId,
      userId: row.userId,
      role: row.role as WorkspaceMemberRole,
      createdAt: row.createdAt,
    });
  }

  async findAllByWorkspace(workspaceId: string, tenantId: string): Promise<WorkspaceMember[]> {
    const rows = await this.prisma.workspaceMember.findMany({
      where: { workspaceId, tenantId },
      orderBy: { createdAt: 'asc' },
    });

    return rows.map((row) =>
      WorkspaceMember.reconstitute({
        id: row.id,
        tenantId: row.tenantId,
        workspaceId: row.workspaceId,
        userId: row.userId,
        role: row.role as WorkspaceMemberRole,
        createdAt: row.createdAt,
      })
    );
  }

  async updateRole(member: WorkspaceMember): Promise<void> {
    await this.prisma.workspaceMember.update({
      where: { id: member.id },
      data: { role: member.role },
    });
  }

  async remove(workspaceId: string, userId: string, tenantId: string): Promise<void> {
    await this.prisma.workspaceMember.deleteMany({
      where: { workspaceId, userId, tenantId },
    });
  }
}
