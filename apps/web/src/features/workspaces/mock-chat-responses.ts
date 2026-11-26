// @mock — respostas canned por workspace (demo MJV).
// Quando o workspaceId tem entrada aqui, o chat ignora o backend e simula
// streaming da resposta fixa.

import type { SourceUsed } from "./types";

interface MockChatResponse {
  text: string;
  /** Fontes referenciadas (renderizam no SourceFootprint abaixo da resposta). */
  sources?: SourceUsed[];
}

const HOME_CHAT_RESPONSE = `A jornada tradicional ainda é marcada pela assimetria de informação e fricção logística. Ao mesmo tempo, as tendências mostram que o consumidor atual valoriza conveniência extrema e sustentabilidade. As principais oportunidades são:

- **Transparência Radical (Visual Tech):** Eliminar a "ansiedade do balcão" enviando orçamentos via vídeo ou fotos em tempo real, detalhando a necessidade de cada troca. Se o cliente vê o desgaste, a barreira do preço cai. [Report Jornadas CX]
- **Agendamento Dinâmico e "Check-in" Digital:** Acabar com as esperas na recepção. O cliente deve ser capaz de realizar o pré-diagnóstico via app e agendar janelas precisas de entrega (estilo check-in de aeroporto). [Report Jornadas CX]
- **Serviços de Concierge e Unidades Móveis:** A oficina vai até o cliente. Com o tempo sendo o recurso mais escasso, o pick-up & delivery ou a manutenção leve (óleo, filtros, baterias) feita no condomínio do cliente é o novo padrão de luxo. [Flint Insights Vibra]

A jornada vencedora é aquela que transforma a manutenção em um evento invisível (concierge), justificável (transparência visual) e antecipado (dados).`;

/** Mock de chat usado pelo PromptBar da Home (/chat). */
export const HOME_MOCK_CHAT: MockChatResponse = {
  text: HOME_CHAT_RESPONSE,
  sources: [
    {
      ref_id: "home-doc-1",
      kind: "file",
      name: "Report Jornadas CX",
      origin: "source",
    },
    {
      ref_id: "home-doc-2",
      kind: "file",
      name: "Flint Insights Vibra",
      origin: "source",
    },
  ],
};

const JORNADA_CX_RESPONSE = `Com base nos relatórios de diagnóstico, aqui está uma síntese das principais dores identificadas nas jornadas atuais:

### Jornada B2C (Revenda/Postos)

O foco das dores no B2C está na falta de autonomia digital e na incerteza logística.

- **Logística "Caixa Preta":** Ausência de rastreio em tempo real; o cliente não sabe onde o caminhão está e sofre com atrasos sem aviso prévio.
- **Dependência do EV:** O Executivo de Vendas é sobrecarregado como único canal para resolver problemas operacionais, preços e dúvidas.
- **Opacidade no Pricing:** Dificuldade em visualizar condições comerciais e preços de forma clara e rápida antes da compra.
- **Acesso Financeiro:** Burocracia para emissão de 2ª via de boletos e demora na liberação de crédito após o pagamento.

### Jornada B2B (Grandes Consumidores/Indústria)

No B2B, as dores concentram-se na complexidade operacional e na falta de integração sistêmica.

- **Rigidez Contratual:** Dificuldade em ajustar pedidos ou negociar volumes fora do padrão sem longos fluxos de aprovação.
- **Atrito no Onboarding:** Processo de cadastro lento e manual, o que retarda o início do abastecimento em novos contratos.
- **Falha de Previsibilidade:** Para indústrias, o atraso na entrega impacta diretamente a linha de produção; a falta de informação proativa é crítica.
- **Baixa Integração:** Necessidade de redigitação de pedidos em múltiplos sistemas, aumentando o risco de erros humanos e retrabalho.`;

export const WORKSPACE_MOCK_CHAT: Record<string, MockChatResponse> = {
  "mjv-jornada-cx": {
    text: JORNADA_CX_RESPONSE,
    sources: [
      {
        ref_id: "mjv-doc-1",
        kind: "file",
        name: "Projeto Mapeamento de Jornada_MJV_Relatório Final.md",
        origin: "source",
      },
      {
        ref_id: "mjv-doc-3",
        kind: "file",
        name: "Consolidado da Jornada AS IS e Ideias de Solução_B2B.md",
        origin: "source",
      },
      {
        ref_id: "mjv-doc-4",
        kind: "file",
        name: "Matriz Dor vs. Oportunidade de Valor por Perfil.md",
        origin: "source",
      },
    ],
  },
};

export function workspaceHasMockChat(workspaceId: string | undefined): boolean {
  if (!workspaceId) return false;
  return Boolean(WORKSPACE_MOCK_CHAT[workspaceId]);
}

/**
 * Simula streaming de um texto: emite chunks de ~12 caracteres com delay
 * curto até totalizar ~1.6s independente do tamanho.
 */
export async function streamMockText(
  text: string,
  onChunk: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const totalMs = 1600;
  const chunkSize = 12;
  const chunkCount = Math.ceil(text.length / chunkSize);
  const delay = Math.max(8, Math.floor(totalMs / chunkCount));

  for (let i = 0; i < text.length; i += chunkSize) {
    if (signal?.aborted) return text.slice(0, i);
    onChunk(text.slice(i, i + chunkSize));
    await new Promise((r) => setTimeout(r, delay));
  }
  return text;
}

export async function streamMockResponse(
  workspaceId: string,
  onChunk: (chunk: string) => void,
  signal?: AbortSignal
): Promise<string> {
  const mock = WORKSPACE_MOCK_CHAT[workspaceId];
  if (!mock) return "";
  return streamMockText(mock.text, onChunk, signal);
}
