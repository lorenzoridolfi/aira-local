import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { Workspace, type WorkspaceRepository, type PaginatedResult } from '../../domain/workspace';

@Injectable()
export class PrismaWorkspaceRepository implements WorkspaceRepository {
  constructor(private readonly prisma: PrismaService) {}

  async create(workspace: Workspace): Promise<void> {
    const props = workspace.toProps();
    await this.prisma.workspace.create({
      data: {
        id: props.id,
        tenantId: props.tenantId,
        name: props.name,
        icon: props.icon,
        color: props.color,
        context: props.context,
      },
    });
  }

  async findByIdAndTenant(id: string, tenantId: string): Promise<Workspace | null> {
    const row = await this.prisma.workspace.findFirst({
      where: { id, tenantId },
    });
    if (!row) return null;

    return Workspace.reconstitute({
      id: row.id,
      tenantId: row.tenantId,
      name: row.name,
      icon: row.icon,
      color: row.color,
      context: row.context,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    });
  }

  async findAllByTenant(tenantId: string, page: number, limit: number): Promise<PaginatedResult<Workspace>> {
    const skip = (page - 1) * limit;

    const [rows, total] = await Promise.all([
      this.prisma.workspace.findMany({
        where: { tenantId },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.workspace.count({ where: { tenantId } }),
    ]);

    const data = rows.map((row) =>
      Workspace.reconstitute({
        id: row.id,
        tenantId: row.tenantId,
        name: row.name,
        icon: row.icon,
        color: row.color,
        context: row.context,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      })
    );

    return { data, total };
  }

  async update(workspace: Workspace): Promise<void> {
    const props = workspace.toProps();
    await this.prisma.workspace.update({
      where: { id: props.id },
      data: {
        name: props.name,
        icon: props.icon,
        color: props.color,
        context: props.context,
        updatedAt: props.updatedAt,
      },
    });
  }

  async delete(id: string, tenantId: string): Promise<void> {
    await this.prisma.workspace.deleteMany({
      where: { id, tenantId },
    });
  }
}
