import { WorkspaceMemberInvalidRoleError } from '../errors/workspace-member-errors';

export enum WorkspaceMemberRole {
  OWNER = 'owner',
  ADMIN = 'admin',
  MEMBER = 'member',
}

const VALID_ROLES = Object.values(WorkspaceMemberRole);

export interface WorkspaceMemberProps {
  id: string;
  tenantId: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceMemberRole;
  createdAt: Date;
}

export class WorkspaceMember {
  private constructor(private readonly props: WorkspaceMemberProps) {}

  static create(input: {
    id: string;
    tenantId: string;
    workspaceId: string;
    userId: string;
    role: string;
  }): WorkspaceMember {
    WorkspaceMember.validateRole(input.role);

    return new WorkspaceMember({
      id: input.id,
      tenantId: input.tenantId,
      workspaceId: input.workspaceId,
      userId: input.userId,
      role: input.role as WorkspaceMemberRole,
      createdAt: new Date(),
    });
  }

  static reconstitute(props: WorkspaceMemberProps): WorkspaceMember {
    return new WorkspaceMember(props);
  }

  get id(): string { return this.props.id; }
  get tenantId(): string { return this.props.tenantId; }
  get workspaceId(): string { return this.props.workspaceId; }
  get userId(): string { return this.props.userId; }
  get role(): WorkspaceMemberRole { return this.props.role; }
  get createdAt(): Date { return this.props.createdAt; }

  changeRole(newRole: string): void {
    WorkspaceMember.validateRole(newRole);
    this.props.role = newRole as WorkspaceMemberRole;
  }

  toProps(): WorkspaceMemberProps {
    return { ...this.props };
  }

  private static validateRole(role: string): void {
    if (!VALID_ROLES.includes(role as WorkspaceMemberRole)) {
      throw new WorkspaceMemberInvalidRoleError(
        `role inválida: ${role}. Valores permitidos: ${VALID_ROLES.join(', ')}`
      );
    }
  }
}
