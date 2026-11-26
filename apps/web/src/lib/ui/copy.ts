/**
 * Microcopy compartilhada — padrão PT-BR, sentence case, sem jargão.
 * Estrutura de erro: [o que falhou]. [por quê]. [o que fazer].
 *
 * Helpers de sucesso aceitam `{ feminine?, plural? }` para resolver
 * concordância de gênero/número em PT-BR. Default: masculino singular.
 */

interface NounForm {
  /** Substantivo feminino (ex: "persona", "conversa"). */
  feminine?: boolean;
  /** Substantivo plural (ex: "5 personas"). */
  plural?: boolean;
}

const agree = (
  masculineSingular: string,
  { feminine, plural }: NounForm = {},
): string => {
  // Varia a última vogal: -o (m) / -a (f) e sufixa -s no plural.
  const base = masculineSingular.slice(0, -1);
  const vowel = feminine ? "a" : "o";
  return `${base}${vowel}${plural ? "s" : ""}`;
};

export const COPY = {
  errors: {
    generic: "Não foi possível completar a ação. Tente novamente.",
    network: "Sem conexão. Verifique sua internet e tente novamente.",
    upload: "Falha no envio. Confira o arquivo e tente novamente.",
    save: "Não foi possível salvar. Tente novamente.",
    load: "Não foi possível carregar o conteúdo. Atualize a página.",
    delete: "Não foi possível excluir. Tente novamente.",
    fileTooLarge: (maxMB: number) =>
      `Arquivo maior que ${maxMB} MB. Escolha um menor.`,
    fileType: (accepted: string) => `Formato não aceito. Use ${accepted}.`,
    emailInvalid: "Verifique o e-mail. Use o formato nome@empresa.com.",
    required: (field: string) => `Preencha ${field}.`,
    password: {
      tooShort: "Use pelo menos 8 caracteres.",
      noUppercase: "Inclua pelo menos uma letra maiúscula.",
      noNumber: "Inclua pelo menos um número.",
      mismatch: "As senhas não coincidem.",
    },
  },
  success: {
    saved: "Alterações salvas",
    created: (what: string, form?: NounForm) =>
      `${what} ${agree("criado", form)}`,
    updated: (what: string, form?: NounForm) =>
      `${what} ${agree("atualizado", form)}`,
    removed: (what: string, form?: NounForm) =>
      `${what} ${agree("removido", form)}`,
    invited: (email: string) => `Convite enviado para ${email}`,
    passwordReset: "Pedido recebido",
    passwordChanged: "Senha redefinida",
  },
  loading: {
    generating: "Gerando personas…",
    creatingQuestionnaire: "Criando questionário…",
    interviewing: "Entrevistando personas…",
    synthesizing: "Sintetizando respostas…",
    executiveSynthesis: "Gerando síntese executiva…",
    running: "Rodando pesquisa…",
    uploading: (name: string) => `Enviando ${name}…`,
    saving: "Salvando…",
  },
  empty: {
    noResults: {
      title: "Nenhum resultado",
      body: "Tente ajustar os filtros ou a busca.",
    },
    noPersonas: {
      title: "Nenhuma persona ainda",
      body: "Crie seu primeiro grupo para começar.",
      cta: "Criar personas",
    },
    noInvoices: {
      title: "Nenhuma fatura",
      body: "As faturas aparecem aqui quando houver cobranças.",
    },
    noMembersSearch: (term: string) => ({
      title: "Nenhum usuário encontrado",
      body: `Nenhum resultado para "${term}". Tente outro nome ou e-mail.`,
    }),
    noParticipants: {
      title: "Nenhum participante ainda",
      body: "Adicione participantes em Personas para começar.",
      cta: "Adicionar em Personas",
    },
    noAttributes: (kind: string) => ({
      title: `Nenhum atributo ${kind}`,
      body: "Edite os atributos do grupo para defini-los.",
    }),
  },
  destructive: {
    deletePersona: {
      title: "Excluir esta persona?",
      description:
        "A persona será excluída permanentemente e não pode ser recuperada.",
      confirm: "Excluir",
    },
    clearChat: {
      title: "Apagar esta conversa?",
      description:
        "O histórico será perdido. Esta ação não pode ser desfeita.",
      confirm: "Apagar conversa",
    },
    deleteResearch: {
      title: "Excluir esta pesquisa?",
      description:
        "Você perderá o acesso à síntese e às respostas coletadas.",
      confirm: "Excluir",
    },
    deletePlan: {
      title: (planTitle: string) => `Excluir o plano ${planTitle}?`,
      description:
        "Todos os clientes neste plano perderão acesso imediato. Esta ação não pode ser desfeita.",
      confirm: "Excluir plano",
    },
  },

  // Tool revogada pelo admin: a entrada do menu fica desabilitada e o motivo
  // vai no tooltip — ela nunca some, senão o usuário perde o caminho da tela.
  revoked: {
    workspaces: "Espaços desativados pelo admin",
    aiSquad: "AI Squads desativados pelo admin",
    personas: "Personas Sintéticas desativadas pelo admin",
    // Plano liberado e tool do usuário desligada: a área abre, o fluxo de criar não.
    personasReadOnly: "Seu acesso a Personas Sintéticas é somente leitura",
    // A Quali não some: os botões ficam desabilitados e este é o tooltip deles.
    quali: "Pesquisa Quali desativada pelo admin",
  },
} as const;

// Normaliza travessões (em-dash) para pontuação leve — evita "—" solto em
// microcopy gerada. Ex.: "e-mail — obrigatório" → "e-mail, obrigatório".
const DASH_REPL: [string, string][] = [
  [" —, ", ", "],
  ["—, ", ", "],
  [" — ", ", "],
  ["— ", ", "],
  [" —", ", "],
  ["—", ", "],
];

export function cleanDash(text: string): string {
  let s = (text ?? "").replaceAll("―", "—");
  if (!s.includes("—")) return text ?? "";
  for (const [a, b] of DASH_REPL) s = s.split(a).join(b);
  return s.replaceAll(/ {2}/g, " ");
}
