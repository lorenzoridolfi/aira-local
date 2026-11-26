/**
 * Nomes de exibição dos times do motor.
 *
 * O mapa hub→motor que vivia aqui (`ENGINE_SQUAD_BY_HUB` + `DEFAULT_ENGINE_SQUAD` +
 * `engineSquadFor`) FOI REMOVIDO: o `engineSlug` de cada time vem do catálogo no
 * backend, e o time a executar vem da sugestão da LLM ou da escolha do usuário.
 * O default era o ponto onde um time não escolhido por ninguém entrava na execução —
 * qualquer id desconhecido virava `innovation-crew-v3` em silêncio.
 *
 * O que sobrou é só apresentação: traduzir o rótulo gravado na sessão para o nome
 * canônico atual. Nada aqui escolhe time.
 */

/** Normaliza o rótulo de exibição do squad vindo do motor para o nome canônico
    do catálogo. Cobre slugs técnicos, nomes PT-BR legados e variantes com versão. */
const SQUAD_DISPLAY_NAMES: Record<string, string> = {
  // Slugs atuais do motor. Os slugs são estáveis e não derivam do nome de
  // exibição — renomear o catálogo mexe só no valor, nunca na chave.
  "innovation-crew-v3": "Sprint de conceito",
  "opportunity-committee": "Ranking de oportunidades",
  "comite-de-crise-comportamento-do-consumidor": "Cenários do cliente",
  "comite-de-crise-risco": "Cenários de risco",
  "comite-de-crise-pensadores": "Cenários de ruptura",
  "squad-inteligencia-estrategica-claro": "Inteligência estratégica",
  // Slugs/receitas legados que ficaram gravados no campo squad
  "ideation-workshop-v3": "Sprint de conceito",
  "ideation-workshop-v2": "Sprint de conceito",
  "ideation-workshop": "Sprint de conceito",
  "innovation-crew-v2": "Sprint de conceito",
  // Nomes PT-BR legados de sessões mais antigas
  "Innovation squad": "Sprint de conceito",
  "Inovação v3": "Sprint de conceito",
  "Inovação v2": "Sprint de conceito",
  // Nomes anteriores do catálogo, para sessões gravadas antes da renomeação
  // exibirem o nome atual. Os três de cenário eram "Comitê de Crise: …".
  "Innovation Crew": "Sprint de conceito",
  "Comitê de Oportunidades": "Ranking de oportunidades",
  "Comitê de Crise: Comportamento do Consumidor": "Cenários do cliente",
  "Comitê de Crise: Risco": "Cenários de risco",
  "Comitê de Crise: Pensadores": "Cenários de ruptura",
  "Squad de Inteligência Estratégica Claro": "Inteligência estratégica",
};

export function displaySquadName(name: string | undefined): string | undefined {
  if (!name) return name;
  return SQUAD_DISPLAY_NAMES[name] ?? name;
}
