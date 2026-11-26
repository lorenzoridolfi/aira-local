/**
 * Validação de composição no CLIENT — espelho de UX de
 * `corpus.conformidade.validar_manifesto`, nunca a autoridade (§3.6 do plano:
 * `blocked` é decisão do servidor quando a rota real existir; até lá, este
 * módulo é o que dá à tela 6 os achados de uma vez, com âncora).
 *
 * Regras de ERRO (bloqueiam o save, como F1):
 *  - lotação por assento: assento sem ninguém é erro (as fases que o citam
 *    falariam com ninguém); com alguém sentado, o `minCount` conta a MESA
 *    inteira e o `maxCount` conta o assento. `minCount`/`maxCount` nulos valem 1/∞. Agente escolhido à mão
 *    ganha assento próprio (`assentoNovo`), então o mínimo do template ("panelist
 *    ≥ 3") contado só no assento acusava falta com 3 agentes na mesa (usuário,
 *    07/10: a mesa é a soma dos sugeridos com os escolhidos);
 *  - agente escalado existe no corpus; dossiê opcional idem;
 *  - `inject.prior` referencia `phaseId` que existe (ints no YAML de autoria,
 *    strings no doc — comparação por String());
 *  - `inject.lens` referencia ASSENTO da receita (não fase — conferido no
 *    corpus: lens lista roleIds);
 *  - verificação ligada (`enabled === true`) exige rubrica.
 *
 * Regras de RECOMENDAÇÃO (avisam sem bloquear, F2):
 *  - nenhuma fase tem participação sua (nem `hitl`, nem `participation` além
 *    de "none") — "o squad roda inteiro sem você";
 *  - fricção proporcional (§4.4 do PRD de 01/09; Onda A3 do plano-absorcao-n2):
 *    fase `consolidate: synthesize` com grau EXPLÍCITO observe/none — quem
 *    fecha o entregável herda o risco de todas as fases, o ponto de partida
 *    ali é gate. A outra metade da régua ("alimenta o readout do núcleo")
 *    precisa da semântica do template e fica no servidor, como as demais.
 *
 * Regras do ENTREGÁVEL (07/09, só com `universe.modulos`):
 *  - ERRO: componente escolhido que ninguém do elenco traz (o entregável não
 *    existiria — é a guarda 2 do motor, e lá também é erro);
 *  - RECOMENDAÇÃO (23/09): componente do TEMPLATE, sem escolha declarada, que
 *    ninguém do elenco traz — a lista é default, não escolha (no motor é erro;
 *    o porquê da diferença está no bloco do entregável, abaixo);
 *  - RECOMENDAÇÃO: componente escolhido que nenhuma fase alimenta.
 *
 * As outras recomendações do wireframe (lentes sobrepostas) precisam da
 * semântica do servidor — ficam no contrato (§11), não aqui.
 *
 * `fieldPath` segue o vocabulário de `field-anchor.ts` — todo achado ancora.
 */

import { achadoDeCapacidade } from "./capacidade";
import {
  blocosNomeados,
  fasesQueAlimentam,
  modulosDisponiveis,
  modulosEscolhidos,
  type ModulosCorpus,
} from "./modulos";
import { templateDoSquad } from "./templates";
import {
  registraPorParticipante,
  type Achado,
  type Resultado,
  type StudioAgent,
  type StudioRecipe,
  type StudioSquad,
} from "./studio-types";

export interface ValidationUniverse {
  /** Os agentes que existem. **`undefined` = ainda não se sabe** — desde
      `studio-agentes-sem-mock` o acervo vem de rota (`GET /squad/v1/agents`) e pode não
      ter chegado, ou ter falhado. Nesse caso a regra do assento NÃO roda, pela mesma
      razão do `dossierSlugs`: acusar um agente de não existir porque a listagem não
      voltou bloquearia o publicar por um problema de rede. */
  agentSlugs?: Set<string>;
  /** Os dossiês que existem. **`undefined` = ainda não se sabe** — o acervo vem de
      rota (`GET /squad/v1/dossiers`) e pode não ter chegado, ou ter falhado.
      Nesse caso a regra do vínculo NÃO roda: acusar um dossiê de não existir porque a
      listagem não voltou bloquearia o publicar por um problema de rede. */
  dossierSlugs?: Set<string>;
  /** Os componentes do entregável e os agentes com repertório (07/09). Sem
      isto as regras do entregável não rodam — o universo de quem só confere
      elenco e fases continua válido. */
  modulos?: { corpus: ModulosCorpus; agents: readonly StudioAgent[] };
}

function erro(origin: string, fieldPath: string, message: string): Achado {
  return { severity: "error", origin, fieldPath, message };
}

function aviso(origin: string, fieldPath: string, message: string): Achado {
  return { severity: "warning", origin, fieldPath, message };
}

export function validateComposition(
  squad: StudioSquad,
  recipe: StudioRecipe,
  universe: ValidationUniverse,
): Resultado {
  const achados: Achado[] = [];
  const origin = squad.slug;

  // ── Elenco: lotação por assento ──────────────────────────────────────────
  const naMesa = squad.members.length;
  for (const role of recipe.roles) {
    const ocupantes = squad.members.filter((m) => m.role === role.roleId);
    const min = role.minCount ?? 1;
    const max = role.maxCount ?? Number.POSITIVE_INFINITY;
    if (ocupantes.length === 0 && min > 0) {
      achados.push(
        erro(
          origin,
          `elenco.${role.roleId}`,
          `O assento ${role.roleId} está sem agente. O processo exige pelo menos ${min}. · Escale um agente no elenco`,
        ),
      );
    } else if (naMesa < min) {
      achados.push(
        erro(
          origin,
          `elenco.${role.roleId}`,
          `A mesa tem ${naMesa} ${naMesa === 1 ? "agente" : "agentes"} e o assento ${role.roleId} exige pelo menos ${min}. · Escale mais agentes no elenco`,
        ),
      );
    } else if (ocupantes.length > max) {
      achados.push(
        erro(
          origin,
          `elenco.${role.roleId}`,
          `O assento ${role.roleId} tem ${ocupantes.length} agentes e o processo aceita até ${max}. · Remova agentes do assento`,
        ),
      );
    }
  }

  // ── Elenco: referências fecham no corpus ─────────────────────────────────
  const assentosDoProcesso = new Set(recipe.roles.map((r) => r.roleId));
  for (const membro of squad.members) {
    /* Trocar de processo mantém a mesa (`use-studio-draft.ts::switchRecipe`) e
       o `SwitchRecipeDialog` promete que quem ficar sem assento "fica apontado
       na revisão". O laço acima não o alcança: ele percorre os assentos
       DECLARADOS, e um membro órfão não pertence a nenhum. Ancora no GRUPO do
       elenco, e não em `elenco.<roleId>`: `cast:<roleId>` seria um nó que a
       árvore não desenha, justamente porque o assento não existe. */
    if (!assentosDoProcesso.has(membro.role)) {
      achados.push(
        erro(
          origin,
          "elenco",
          `O agente ${membro.agentSlug} ocupa o assento ${membro.role}, que o processo não declara. · Escolha um assento do processo ou tire o agente da mesa`,
        ),
      );
    }
    if (universe.agentSlugs && !universe.agentSlugs.has(membro.agentSlug)) {
      achados.push(
        erro(
          origin,
          `elenco.${membro.role}.agente`,
          `O agente ${membro.agentSlug} não existe no corpus. · Escolha um agente da estante`,
        ),
      );
    }
    if (
      membro.dossierSlug &&
      universe.dossierSlugs &&
      !universe.dossierSlugs.has(membro.dossierSlug)
    ) {
      achados.push(
        erro(
          origin,
          `elenco.${membro.role}.dossie`,
          `O dossiê ${membro.dossierSlug} não existe no corpus. · Escolha um dossiê da estante ou remova o vínculo`,
        ),
      );
    }
  }

  // ── Processo: existe ─────────────────────────────────────────────────────
  // Um squad sem fases não roda; é a guarda do motor dita aqui, antes de
  // publicar. Não bloqueia editar: a única gravação da tela é publicar. Até
  // 2026-09-08 isso era só um texto vermelho na WorkflowBand.
  if (recipe.phases.length === 0) {
    achados.push(
      erro(
        origin,
        "processo",
        "O processo não tem fases. · Escolha um processo ou crie a primeira fase",
      ),
    );
  }

  // ── Dados que o squad exige para rodar (24/09) ───────────────
  // O que o catálogo e o motor leem e a tela deixa em branco: o nome do squad
  // (o card e o seletor), alguém na mesa (um processo sem assentos passa pela
  // lotação acima sem erro) e o nome de cada fase (o sumário e o entregável). A
  // descrição fica de fora de propósito: ela não se edita no Workflows, e o erro
  // não teria saída ali. É o que separa o Salvar squad do Salvar rascunho.
  if (!squad.name.trim()) {
    achados.push(erro(origin, "identidade.nome", "O squad está sem nome. · Dê um nome ao squad"));
  }
  if (squad.members.length === 0) {
    achados.push(erro(origin, "elenco", "O squad não tem agentes. · Escale um agente na mesa"));
  }
  // O número é a posição na ordem do `ordinal`, a mesma da fila do bloco 3: o
  // ordinal vem de 0 ou de 1 conforme a origem do processo.
  [...recipe.phases]
    .sort((a, b) => a.ordinal - b.ordinal)
    .forEach((phase, i) => {
      if (!phase.spec.name?.trim()) {
        achados.push(
          erro(
            origin,
            `fases.${phase.phaseId}.nome`,
            `A fase ${i + 1} está sem nome. · Dê um nome à fase`,
          ),
        );
      }
    });

  // ── Fases: inject.prior → fase existente; inject.lens → assento da receita ─
  const phaseIds = new Set(recipe.phases.map((p) => String(p.phaseId)));
  const roleIds = new Set(recipe.roles.map((r) => r.roleId));
  for (const phase of recipe.phases) {
    const inject = phase.spec.inject;
    if (!inject) continue;
    for (const ref of inject.prior) {
      if (!phaseIds.has(String(ref))) {
        achados.push(
          erro(
            origin,
            `fases.${phase.phaseId}.inject.prior`,
            `A fase ${phase.spec.name || phase.phaseId} injeta a fase ${String(ref)}, que não existe. · Aponte para uma fase do processo`,
          ),
        );
      }
    }
    if (Array.isArray(inject.lens)) {
      for (const ref of inject.lens) {
        if (typeof ref === "string" && !roleIds.has(ref)) {
          achados.push(
            erro(
              origin,
              `fases.${phase.phaseId}.inject.lens`,
              `A fase ${phase.spec.name || phase.phaseId} pede a lente de quem senta no assento ${ref}, que o processo não declara. · Use um assento do processo`,
            ),
          );
        }
      }
    }
  }

  // ── Fase que cita assento vago ───────────────────────────────────────────
  /* 22/10: o motor procura quem senta em cada assento da fase e, sem ninguém, só registra
     no log e pula — a sessão roda sem aquela lente e ninguém fica sabendo. O rascunho
     pode ter assento vago enquanto se monta, por isso é aviso, não erro. */
  const ocupados = new Set(squad.members.flatMap((m) => [m.role, m.agentSlug]));
  for (const phase of recipe.phases) {
    const vagos = phase.spec.participants.filter((p) => p !== "all" && !ocupados.has(p));
    if (vagos.length > 0) {
      achados.push(
        aviso(
          origin,
          `fases.${phase.phaseId}.participantes`,
          `A fase ${phase.spec.name || phase.phaseId} cita ${vagos.length === 1 ? "um assento vago" : `${vagos.length} assentos vagos`}: quem não tem agente não roda. · Escale um agente ou tire o assento da fase`,
        ),
      );
    }
  }

  // ── Verificação final ────────────────────────────────────────────────────
  /* Sem rubrica, o juiz confere as seis dimensões padrão (22/10): a rubrica do motor é um
     complemento (`judge.py`, `rubric: str | None`). Até aqui "Dimensões padrão" era
     oferecido como válido e recusado aqui. O que não roda é a verificação sem template: o
     juiz mora na montagem do entregável, que só existe com template (DLV-01, QG-01). */
  if (squad.qualityGate.enabled === true && !templateDoSquad(squad, recipe)) {
    achados.push(
      aviso(
        origin,
        "verificacao.criterio",
        "A verificação confere o entregável da estrutura, e este squad não tem estrutura: ela não vai rodar. · Desligue a verificação, ou use o Sugerir squad do bloco 1 para partir de uma estrutura",
      ),
    );
  }

  // ── Recomendação: fricção proporcional (§4.4) ────────────────────────────
  // Só dispara em escolha EXPLÍCITA (observe/none): grau ausente já cai na
  // recomendação de participação abaixo, e o default segue decisão da N2.
  for (const phase of recipe.phases) {
    const grau = phase.spec.participation;
    if (
      phase.spec.consolidate === "synthesize" &&
      (grau === "observe" || grau === "none")
    ) {
      achados.push(
        aviso(
          origin,
          `fases.${phase.phaseId}.participacao`,
          `A fase ${phase.spec.name || phase.phaseId} fecha o entregável sem parada sua. · Considere o grau gate`,
        ),
      );
    }
  }

  // ── Recomendação: o squad roda inteiro sem você ──────────────────────────
  const temParticipacao = recipe.phases.some(
    (p) => p.spec.hitl || (p.spec.participation && p.spec.participation !== "none"),
  );
  if (!temParticipacao) {
    achados.push(
      aviso(
        origin,
        "fases.participacao",
        "Nenhuma fase tem participação sua. O squad roda inteiro sem você.",
      ),
    );
  }

  // ── Desligar a estrutura custa, e o custo é dito aqui (PRD v2 §6.10, H14.8) ──
  // Recomendação, nunca erro: desligar é legítimo e a decisão é de quem compõe
  // (P14). O que não é legítimo é acontecer sem que a pessoa saiba.
  if (!templateDoSquad(squad, recipe)) {
    achados.push(
      aviso(
        origin,
        "entregavel.template",
        "Sem estrutura, o squad entrega os documentos das fases em ordem. · Use o Sugerir squad do bloco 1 para partir de uma estrutura",
      ),
    );
  }
  for (const phase of recipe.phases) {
    const f = phase.spec.fields;
    const perUnit = f?.perUnit;
    const temContrato =
      (Array.isArray(perUnit) ? perUnit.length > 0 : Boolean(perUnit && typeof perUnit === "object" && Object.keys(perUnit).length)) ||
      (f?.phaseLevel?.length ?? 0) > 0;
    const alimenta = blocosNomeados(f?.readoutBlock).length > 0;
    // Só fanout registra por participante (e a triagem não: é fanout e roda só
    // com o orquestrador); converge fecha no artefato do orquestrador e a
    // contagem ali é 1, não há campo a conferir.
    if (registraPorParticipante(phase.spec.primitive) && !temContrato && !alimenta) {
      achados.push(
        aviso(
          origin,
          `fases.${phase.phaseId}.contrato`,
          `Sem contrato, a fase "${phase.spec.name || phase.phaseId}" só confere quem respondeu. · Declare os campos do contrato, ou aponte um componente do entregável`,
        ),
      );
    }
  }

  // ── Entregável: a escolha de componentes é alcançável e alimentada ───────
  // Espelho de `graph.py::_violacoes_da_heranca_de_modulos` (guardas 2 e 3).
  //
  // A lista conferida é a que o squad MOSTRA (`modulosEscolhidos`): a declarada
  // ou, sem declaração, a do template. Até 23/09 só a declarada era conferida,
  // e um squad que herdasse o template podia perder quem trazia um componente
  // sem que nada acusasse.
  //
  // A severidade difere de propósito: componente ESCOLHIDO sem quem o traga é
  // erro (foi o autor quem o pediu); componente do TEMPLATE sem quem o traga é
  // RECOMENDAÇÃO aqui, embora seja erro no motor (guarda 2 de `graph.py`, que
  // desde 23/09 também lê o `layout.json`). Dois motivos: a lista é o default
  // da forma, não uma escolha, e bloquear a publicação por um default que
  // ninguém pediu cobraria do autor o que o template decidiu; e a fixture do
  // estúdio (`studio-corpus.json`) está atrasada em relação ao corpus desde a
  // N1 — o `analista-de-mercado` dela não tem o `concept-card` que tem no
  // disco, e o erro bloquearia o `opportunity-committee` por um dado falso.
  // O motor segue sendo a autoridade: ingestão com componente órfão é
  // recusada lá. As regras de fase (alimenta, capacidade) seguem só na
  // escolha declarada: no herdado o template e o processo vêm juntos.
  if (universe.modulos) {
    const { corpus, agents } = universe.modulos;
    const template = templateDoSquad(squad, recipe);
    const { slugs, herdadoDaForma } = modulosEscolhidos(squad, template, corpus);
    const disponiveis = new Map(
      modulosDisponiveis(squad, template, agents, corpus).map((d) => [d.modulo.slug, d]),
    );
    const escolhidos = new Set(slugs);
    for (const slug of slugs) {
      const modulo = corpus.modulos[slug];
      if (!modulo) {
        /* Layout que cita módulo inexistente é defeito do corpus, não do
           squad: a guarda 1 do motor já o recusa na ingestão. */
        if (herdadoDaForma) continue;
        achados.push(
          erro(
            origin,
            `entregavel.componentes.${slug}`,
            `O componente ${slug} não existe no corpus. · Tire-o da escolha`,
          ),
        );
        continue;
      }
      if (modulo.origem === "metodo" && !disponiveis.has(slug)) {
        const metodos = Object.entries(corpus.gera)
          .filter(([, gerados]) => gerados.includes(slug))
          .map(([m]) => m);
        const quem = metodos.join(" ou ") || "o método que o gera";
        achados.push(
          herdadoDaForma
            ? aviso(
                origin,
                `entregavel.componentes.${slug}`,
                `O template mostra o componente ${modulo.nome} e ninguém do elenco o traz. · Escale um agente com ${quem}, ou tire o componente da Estrutura`,
              )
            : erro(
                origin,
                `entregavel.componentes.${slug}`,
                `Ninguém do elenco traz o componente ${modulo.nome}. · Escale um agente com ${quem}, ou tire o componente da escolha`,
              ),
        );
      }
      if (herdadoDaForma) continue;
      const fasesQueOAlimentam = fasesQueAlimentam(recipe, slug);
      if (fasesQueOAlimentam.length === 0) {
        achados.push(
          aviso(
            origin,
            `entregavel.componentes.${slug}`,
            `Nenhuma fase alimenta o componente ${modulo.nome}. · Aponte o bloco do entregável de uma fase para ele`,
          ),
        );
      } else {
        // O componente comporta N; a fase que o alimenta produz M (PRD v2 H14.13).
        const capacidade = achadoDeCapacidade(modulo, fasesQueOAlimentam, squad.members.length);
        if (capacidade) achados.push(aviso(origin, `entregavel.componentes.${slug}`, capacidade));
      }
      // O que o componente REQUER (26/10): aviso, não erro. O `requer` de alguns módulos
      // do corpus aponta para peças de outro template (medido em 26/10: 7 dos 14 squads
      // reais), e só vale acusar o que dá para resolver aqui, a dependência que o squad
      // alcança. O editor já traz a dependência ao adicionar; isto pega o que foi tirado.
      for (const dep of modulo.requer ?? []) {
        if (escolhidos.has(dep) || !disponiveis.has(dep)) continue;
        const nomeDaDep = corpus.modulos[dep]?.nome ?? dep;
        achados.push(
          aviso(
            origin,
            `entregavel.componentes.${slug}`,
            `O componente ${modulo.nome} precisa de ${nomeDaDep}, que não está no entregável. · Adicione ${nomeDaDep} ou tire ${modulo.nome}`,
          ),
        );
      }
    }
  }

  return { blocked: achados.some((a) => a.severity === "error"), achados };
}
