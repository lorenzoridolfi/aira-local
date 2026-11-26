/**
 * O que a camada do cliente grava hoje, recurso por recurso (01/11). A aba do cliente foi
 * desenhada sobre o motor antigo, que guardava também as pastas de dossiê do cliente, o
 * complemento (e a cópia) de cada documento do acervo, a política de busca na web e a
 * tarefa do cliente por fase e agente. A v4 ainda não tem esses quatro: as rotas dão 404, e
 * a cópia do documento do acervo só existia em memória, sem chegar ao motor.
 *
 * Até o porte completo (diagnóstico da Flint, item 7.1), a tela não oferece o que o servidor
 * não guarda. Quando um recurso ganhar backend na v4, ligue-o aqui; os testes da versão
 * completa ligam todos com `vi.mock` deste módulo.
 */
export interface RecursosDaCamada {
  /** Criar, renomear, excluir e mover documentos entre pastas de dossiê do cliente. */
  dossiesDoCliente: boolean;
  /** O complemento do cliente e a cópia editável de um documento do acervo. */
  personalizarAcervo: boolean;
  /** Os sites de pesquisa do cliente, o ponto de partida dos squads novos dele. */
  buscaNaWeb: boolean;
  /** A tarefa e a busca do cliente em cada célula (fase × agente) da grade do processo. */
  comportamentos: boolean;
}

export const RECURSOS_DA_CAMADA: RecursosDaCamada = {
  dossiesDoCliente: false,
  personalizarAcervo: false,
  buscaNaWeb: false,
  comportamentos: false,
};
