import { WorkspaceValidationError } from '../errors/workspace-errors';

export interface WorkspaceProps {
  id: string;
  tenantId: string;
  name: string;
  icon: string | null;
  color: string | null;
  context: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const NAME_MAX_LENGTH = 120;
const COLOR_HEX_REGEX = /^#[0-9a-fA-F]{6}$/;

export class Workspace {
  private constructor(private readonly props: WorkspaceProps) {}

  static create(input: {
    id: string;
    tenantId: string;
    name: string;
    icon?: string | null;
    color?: string | null;
    context?: string | null;
  }): Workspace {
    const name = input.name.trim();
    Workspace.validateName(name);

    if (input.color) {
      Workspace.validateColor(input.color);
    }

    const now = new Date();
    return new Workspace({
      id: input.id,
      tenantId: input.tenantId,
      name,
      icon: input.icon ?? null,
      color: input.color ?? null,
      context: input.context ?? null,
      createdAt: now,
      updatedAt: now,
    });
  }

  static reconstitute(props: WorkspaceProps): Workspace {
    return new Workspace(props);
  }

  get id(): string { return this.props.id; }
  get tenantId(): string { return this.props.tenantId; }
  get name(): string { return this.props.name; }
  get icon(): string | null { return this.props.icon; }
  get color(): string | null { return this.props.color; }
  get context(): string | null { return this.props.context; }
  get createdAt(): Date { return this.props.createdAt; }
  get updatedAt(): Date { return this.props.updatedAt; }

  rename(newName: string): void {
    const name = newName.trim();
    Workspace.validateName(name);
    this.props.name = name;
    this.props.updatedAt = new Date();
  }

  updateAppearance(icon: string | null, color: string | null): void {
    if (color) Workspace.validateColor(color);
    this.props.icon = icon;
    this.props.color = color;
    this.props.updatedAt = new Date();
  }

  updateContext(context: string | null): void {
    this.props.context = context;
    this.props.updatedAt = new Date();
  }

  toProps(): WorkspaceProps {
    return { ...this.props };
  }

  private static validateName(name: string): void {
    if (name.length === 0) {
      throw new WorkspaceValidationError('nome do workspace não pode ser vazio');
    }
    if (name.length > NAME_MAX_LENGTH) {
      throw new WorkspaceValidationError(`nome do workspace excede ${NAME_MAX_LENGTH} caracteres`);
    }
  }

  private static validateColor(color: string): void {
    if (!COLOR_HEX_REGEX.test(color)) {
      throw new WorkspaceValidationError('cor deve ser um hexadecimal válido (ex: #6366f1)');
    }
  }
}
