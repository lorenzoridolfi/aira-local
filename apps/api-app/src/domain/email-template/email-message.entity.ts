export type EmailLocale = 'pt-BR' | 'en' | 'es';
export const VALID_LOCALES: readonly EmailLocale[] = ['pt-BR', 'en', 'es'];

export interface EmailMessageProps {
  scenarioId: string;
  locale: EmailLocale;
  subject: string;
  bodyHtml: string;
  ctaLabel: string;
  updatedAt: Date;
}

export class EmailMessage {
  private constructor(private readonly props: EmailMessageProps) {}

  static create(input: Omit<EmailMessageProps, 'updatedAt'>): EmailMessage {
    return new EmailMessage({ ...input, updatedAt: new Date() });
  }

  static reconstitute(props: EmailMessageProps): EmailMessage {
    return new EmailMessage({ ...props });
  }

  get scenarioId(): string { return this.props.scenarioId; }
  get locale(): EmailLocale { return this.props.locale; }
  get subject(): string { return this.props.subject; }
  get bodyHtml(): string { return this.props.bodyHtml; }
  get ctaLabel(): string { return this.props.ctaLabel; }
  get updatedAt(): Date { return this.props.updatedAt; }

  toProps(): EmailMessageProps { return { ...this.props }; }
}
