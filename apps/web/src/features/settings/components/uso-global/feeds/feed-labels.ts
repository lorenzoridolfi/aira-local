type FeedKind = 'cobranca' | 'auditoria' | 'erros';

export const FEED_LABELS: Record<FeedKind, { title: string; description: string }> = {
  cobranca: {
    title: 'Pagamento',
    description: 'Faturas vencidas e renovações próximas',
  },
  auditoria: {
    title: 'Atividades recentes',
    description: 'Ações sensíveis em todos os clientes',
  },
  erros: {
    title: 'Erros de sistema',
    description: 'Falhas recentes em todos os clientes',
  },
};
