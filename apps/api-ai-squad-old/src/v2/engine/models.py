"""
Modelos do Crew Engine.

Dois grupos:
  · Definição (lidos do crew_v1 como dado): Agent, Recipe, RecipePhase, Squad…
  · Runtime (produzidos numa sessão): PhaseContribution, PhaseArtifact, SessionResult.
"""

from __future__ import annotations

from pydantic import BaseModel, Field

# ── Definição ───────────────────────────────────────────────────────────────

class Agent(BaseModel):
    slug: str
    name: str
    # expert | thinking-lens | stakeholder | evaluator
    archetype: str = "expert"
    description: str = ""
    # corpo do agent.md: a lente, o comportamento por modo — vira o system prompt.
    persona: str = ""


class RecipeRole(BaseModel):
    id: str
    archetype: str = ""
    hint: str = ""


class Primitive(BaseModel):
    """A mecânica da fase (engine/session-primitives/{slug}.md).

    O runtime ignorava as primitivas por completo: `phase.primitive` era só uma
    string usada num if. Mas é o frontmatter delas que carrega os dois
    parâmetros que o spawn-protocol exige e faltavam no prompt — o `mode`, que
    filtra quais métodos do repertório do agente valem nesta fase (BLOCO 2), e o
    `record`, que define o contrato de saída (BLOCO 8).
    """

    slug: str
    # divergence | inquiry | convergence | critique | negotiation | synthesis…
    mode: str = ""
    # unidade de registro do contrato de saída (item, participant, group…)
    record_unit: str = ""
    # teto de palavras POR UNIDADE — não por resposta. `parallel-diverge` dá 40
    # por ideia; o CREW_SPAWN_WORD_CAP achatava tudo em 250 por resposta.
    budget_per_unit: int = 0
    invariants: list[str] = Field(default_factory=list)


class RecipePhase(BaseModel):
    id: str
    name: str = ""
    primitive: str = ""
    # ids de papel, ou ["all"]; vazio = fase de orquestrador (frame/síntese/consolidação)
    participants: list[str] = Field(default_factory=list)
    # papel -> tarefa concreta (pode conter a chave "orchestrator")
    tasks: dict[str, str] = Field(default_factory=dict)
    # rodadas nomeadas (round-robin sequencial): ex.: [defesa, contestacao, replica]
    rounds: list[str] = Field(default_factory=list)
    # id do entregável da fase (ex.: 00-briefing, 02-idea-raw): metadado de autoria,
    # NÃO consumido pelo runner (PhaseArtifact.name vem de phase.name).
    artifact: str | None = None
    # modo da fase (ex.: anonima, nominal, mapa-de-acordo, turnos-adversariais):
    # injetado como hint na consolidação/orquestração (runner._phase_guidance).
    variant: str | None = None
    # Gate HITL: quando preenchido, o motor pausa DEPOIS desta fase para o usuário
    # validar o que ela produziu (ex.: "framing" = problema+critérios; "winner" =
    # vencedora). None = fase sem checkpoint. Só pausa se a sessão pediu hitl.
    gate: str | None = None
    # Política de injeção DESTA fase (bloco `inject:` da receita). Nem toda fase
    # precisa de todo o repertório: no refinamento o agente detalha um conceito
    # já sintetizado pela lente dele, e recebia dossiê inteiro + métodos como
    # ruído competindo com a tarefa (revisão do designer, 2026-08-05, item 6).
    #   None (ou ausente) = tudo o que o card declara — comportamento anterior
    #   0 (ou `false`)    = nada
    #   N                 = as N primeiras da ordem do card
    # Deliberadamente NÃO é só liga/desliga: cortar o dossiê a zero numa fase que
    # faz afirmação factual empurraria tudo para [premissa:], que é o oposto do
    # que a régua de fonte quer.
    inject_dossier: int | None = None
    inject_methods: int | None = None
    # `inject.record` da fase: esta fase recebe o REGISTRO verbatim do artefato
    # direto (a fase anterior), ou só o cabeçalho consolidado dele.
    #   0 (default, ou `false`) = só o cabeçalho
    #   1 (`true`)              = cabeçalho + registro na íntegra
    # O default é INVERTIDO em relação a inject_dossier/inject_methods de
    # propósito: lá "ausente" quer dizer "tudo o que o card declara", porque o
    # card É o insumo do agente. Aqui "ausente" quer dizer "só o consolidado",
    # porque é exatamente isso que o cabeçalho de um `consolidate: record` foi
    # escrito para ser (ver _RECORD_HEADING em runner.py). Reinjetar o verbatim
    # é a exceção, e só se paga quando a tarefa da fase é SOBRE as unidades —
    # agrupar as ideias, detalhar os conceitos. Sem isto o registro da fase 1
    # ocupava 49% do prompt da ideação e empurrava o briefing para fora do teto
    # do provider (revisão do designer, 2026-08-05).
    inject_record: int = 0
    # `inject.direct` da fase: quantos artefatos recentes entram INTEIROS no
    # insumo (os anteriores vão em resumo). Era fixo no motor — 1 para toda
    # fase, `PRIOR_DIRECT_SYNTHESIS` para a síntese —, mas é decisão de
    # CONDUÇÃO: a priorização do comitê pontua os conceitos da fase 3 lendo o
    # refinamento da fase 4, e com 1 direto os conceitos chegavam como parágrafo
    # de resumo. Medido em 0a94fda9c127: o bloco do clustering entrou com 1.811
    # chars e sem nenhum id de conceito ("melhor do que esse resumo genérico,
    # era incluir o output da fase 3 que descreve os conceitos", revisão do
    # designer, 2026-08-06, item 15). 0/ausente = comportamento anterior.
    inject_direct: int = 0
    # `inject.prior` da fase: os ids das fases anteriores que compõem o insumo.
    # Vazio/ausente = TODAS (comportamento anterior). Declarado = só essas, na
    # ordem em que aconteceram.
    #
    # O prior era a cadeia inteira da sessão, e cada fase pagava por tudo o que
    # veio antes dela, relevante ou não. Medido em 6527b12c4b50: a clusterização
    # recebia 3.544 chars da leitura setorial (13% do prompt) para uma tarefa que
    # é sobre as ideias, e o refinamento recebia mais 4.492 chars do consolidado
    # da ideação — 30% do prompt em material que não é o objeto da fase
    # ("não tem a ver com a tarefa", revisão do designer, 2026-08-06).
    inject_prior: list[str] = Field(default_factory=list)
    # `inject.lens` da fase: os papéis que recebem do insumo SÓ a própria lente,
    # sem as contribuições atribuídas aos outros papéis. `["all"]` (do `true` da
    # receita) = todos os participantes. Vazio/ausente = ninguém (o insumo vai
    # inteiro, comportamento anterior).
    #
    # Existe para a fase de PONTUAÇÃO, onde o agente lê o refinamento das quatro
    # lentes para escrever uma nota de 1 a 5 com uma linha de justificativa.
    # Medido em 6527b12c4b50: 57.624 chars de insumo por lente para 3.751 de
    # saída, dos quais 35.402 eram as outras três lentes — a lente do cliente
    # lendo unit economics para pontuar aderência a JTBD.
    #
    # É lista e não booleano porque a exceção é o ponto: o `validator` do comitê
    # é a lente ELIMINATÓRIA, e eliminar exige ver o que as outras levantaram.
    # Declarar quem recorta (em vez de quem escapa) deixa isso legível na
    # receita, sem uma segunda chave de negação.
    inject_lens: list[str] = Field(default_factory=list)
    # `consolidate:` da fase — o que o artefato da fase É.
    #   "record"     = cabeçalho curto do orquestrador (resumo + o que só ele
    #                  produz) + as contribuições NA ÍNTEGRA, verbatim.
    #   "none"       = SEM chamada de orquestrador: o artefato é a contribuição
    #                  do agente, como ele a escreveu. Para a fase de um agente
    #                  só, em que consolidar é parafrasear uma lente sozinha — e
    #                  o '## Por lente' do cabeçalho sai com uma lente ("não faz
    #                  sentido esse bloco, não tiveram lentes nessa fase",
    #                  revisão do designer, 2026-08-06). Os `fields.phase_level`
    #                  passam a ser pedidos ao próprio agente no contrato.
    #   "transpose"  = o CORPO do artefato é reagrupado em código, por unidade:
    #                  as lentes escrevem '### G1…### Gn' cada uma, e o motor
    #                  vira a tabela de lado (uma seção por conceito, as lentes
    #                  dentro dela). O orquestrador só escreve o cabeçalho — o
    #                  '## Resumo' e os `fields.phase_level` por unidade.
    #   "synthesize" = o orquestrador transpõe as contribuições num registro novo
    #                  (default; comportamento histórico).
    # A distinção é de trabalho real: quando a consolidação só reescreve o que as
    # lentes já entregaram, ela gasta uma chamada para PERDER conteúdo (e a
    # autoria vira instrução torcendo para ser obedecida). Quando ela transpõe de
    # verdade (matriz montada a partir das linhas NOTA; refinamento reagrupado
    # por conceito), a chamada se paga. Ver decisão 8 da revisão do designer.
    #
    # `transpose` é o caso em que a transposição é REAL mas não precisa de
    # modelo: as quatro lentes da fase 4 do comitê já entregam os mesmos ids na
    # mesma ordem (medido em 6527b12c4b50: 4 de 4 com G1…G6 idênticos), então
    # reagrupar é um `groupby`, não uma redação. A chamada que fazia isso lia
    # 70.567 chars e devolvia 35.802 — uma cópia parafraseada do que já existia,
    # e a porta por onde entravam o juízo de valor precoce e o conceito
    # renomeado que o `_no_verdict_rule` e o `_phase_level_rule` combatem por
    # prompt. O que o orquestrador não escreve, ele não pode distorcer.
    consolidate: str = "synthesize"
    # `budget:` da fase — teto de palavras que SOBREPÕE o `record.budget_per_unit`
    # da primitiva. A primitiva descreve a mecânica genérica ("400 por
    # participante" no inquérito); a receita sabe quanto trabalho ela realmente
    # pediu naquela fase. No refinamento do comitê, cada lente cobre TODOS os
    # conceitos com 4 campos cada — 400 palavras é uma instrução impossível de
    # cumprir, e o que sai não é concisão, é corte.
    budget_words: int | None = None
    # `units:` da fase — para quantas unidades de registro ela precisa ter
    # ESPAÇO (sobrepõe CREW_UNITS_PER_SPAWN). Não é alvo: em fase de
    # convergência o número de unidades é conclusão do agente sobre o material,
    # e o contrato de saída diz isso em letra. O valor existe porque o teto de
    # palavras é `budget_per_unit × units` — e um teto dimensionado para 5
    # grupos ensina o modelo a entregar 5, mesmo sem ninguém pedir 5 (medido:
    # a clusterização do comitê caiu de 8 conceitos para 5 quando o default
    # global de 5 entrou, em 2026-08-05).
    #
    # Aceita dict papel -> número, como `per_unit` e `example`: numa mesma fase
    # uma lente pode registrar um bloco só (a leitura setorial é uma leitura) e
    # outra registrar vários (a voz do cliente são grupos-alvo, cada um com as
    # próprias necessidades, dores e hipóteses).
    units: int | dict[str, int] | None = None
    # `unit:` da fase — o RÓTULO da unidade de registro aqui, sobrepondo o
    # `record.unit` da primitiva. A primitiva descreve a mecânica ("um bloco por
    # participante" no inquérito); a receita sabe o que a fase de fato pede. No
    # refinamento do comitê a unidade é o CONCEITO (cada lente cobre os oito da
    # fase 3), e o rótulo herdado fazia o contrato dizer "um bloco por lente"
    # enquanto a task dizia "para cada um dos conceitos" — instruções opostas no
    # mesmo prompt (revisão do designer, 2026-08-06). Aceita dict papel -> rótulo
    # pelo mesmo motivo de `units`.
    unit_label: str | dict[str, str] = ""
    # `units_from:` da fase — de onde vêm as unidades. "prior" = elas JÁ EXISTEM,
    # criadas por uma fase anterior, e esta só as cobre (refinar cada conceito,
    # pontuar cada conceito). Ausente = a fase CRIA as suas (gerar ideias,
    # agrupar em clusters), e aí o número é alvo (divergência) ou conclusão do
    # agente sobre o material (convergência).
    #
    # A distinção não é cosmética: numa fase que herda, "não existe número-alvo"
    # é falso e serve de licença para entregar menos. Era o que o contrato dizia
    # à fase 4 enquanto a task dizia "para CADA UM dos conceitos, sem pular
    # nenhum" (revisão do designer, 2026-08-06, itens 6 a 9).
    units_from: str = ""
    # `fields.per_unit` da receita: os campos que CADA unidade do output precisa
    # carregar (ex.: [titulo, descricao, problema, autor] na geração de ideias).
    # Aceita lista (vale para todos os papéis) ou dict papel -> lista. Era
    # metadado morto: a receita declarava e o prompt nunca pedia, então a lente
    # escrevia no formato que quisesse e a fase seguinte tinha de adivinhar.
    per_unit: list[str] | dict[str, list[str]] = Field(default_factory=list)
    # `fields.notes` da receita: campo -> o que ele QUER dizer, uma frase. Entra
    # no contrato de saída no lugar do placeholder ('**problema:** <a dor que a
    # ideia ataca>' em vez de '**problema:** <…>'). Sem isto o rótulo ia sozinho
    # e cada lente inventava a semântica — e a definição, quando existia, morava
    # na task do ORQUESTRADOR, que não escreve as unidades.
    field_notes: dict[str, str] = Field(default_factory=dict)
    # `fields.phase_level` da receita: os campos que só o ORQUESTRADOR produz
    # nesta fase (o 'Como podemos' da leitura, o critério de agrupamento, o
    # próximo passo por conceito). Era metadado morto: a receita declarava e a
    # consolidação nunca via, então o prompt genérico convidava o orquestrador a
    # escrever "uma decisão de nível de fase" — e ele inventava a seção, com o
    # nome que o próprio prompt sugeria, julgando ideias duas fases antes da
    # priorização (revisão do designer, 2026-08-06, itens 1, 11 e 12). Com a
    # lista, o que o orquestrador pode acrescentar passa a ser EXAUSTIVO: o que
    # a receita declarou, e nada além.
    phase_level: list[str] = Field(default_factory=list)
    # `fields.example` da receita: UM bloco preenchido de verdade, colado no
    # contrato. Aceita string (vale para todos os papéis) ou dict papel -> texto,
    # quando as lentes registram campos diferentes.
    #
    # A definição do campo ('**score:** <a nota de 1 a 5>') não bastou: medido em
    # 0a94fda9c127, as cinco lentes da priorização entregaram a mesma nota em
    # quatro escalas ('5', '70/100', '100/100', '4/5'). O que saiu consistente na
    # mesma fase foi a linha 'NOTA <lente> — <conceito>: <n>', que a task declara
    # com formato EXATO e um exemplo. "Temos que definir UM modelo mais rígido
    # com exemplo no prompt para que os resultados fiquem mais consistentes"
    # (revisão do designer, 2026-08-06, item 20).
    example: str | dict[str, str] = ""


class Recipe(BaseModel):
    name: str
    backbone: str = ""
    roles: list[RecipeRole] = Field(default_factory=list)
    phases: list[RecipePhase] = Field(default_factory=list)
    # caminho (relativo ao skill) do template HTML do readout final — popula o
    # entregável navegável da síntese. None = sem template (fallback markdown).
    readout_template: str | None = None


class SquadMemberBinding(BaseModel):
    role: str
    agent: str
    # Slug de dossiê em library/knowledge/dossiers/{slug}/ — âncora factual da lente
    # (grounding-protocol: o agente lê APENAS o próprio dossiê). None = sem dossiê.
    dossier: str | None = None


class QualityGate(BaseModel):
    """Verificação independente do entregável (opt-in por manifesto). `enabled` liga
    o passo; `rubric` (opcional) aponta uma rubrica de domínio em
    library/knowledge/methods/. Sem rubric, o verificador aplica as 6 dimensões
    canônicas da primitiva independent-check."""
    enabled: bool = False
    rubric: str | None = None
    # Grounding: confere as afirmações-chave do entregável (recomendação, scores,
    # riscos) contra os artefatos da sessão; claim sem lastro vira item de
    # severidade alta e alimenta o veredito derivado.
    grounding: bool = True
    # Juiz dedicado: spec 'provider:model' (ex.: 'groq:llama-3.3-70b-versatile').
    # None = o provider de síntese (comportamento anterior).
    judge_model: str | None = None
    # N de amostras do juiz (>1 = voto majoritário no veredito DERIVADO por regra;
    # desempate pelo mais severo). 1 = passe único com temperatura baixa.
    samples: int = 1
    # O gate tinha um segundo modo ("fast", da feira): juiz compacto sem
    # grounding e reparo dirigido só pelo dente determinístico. Saiu em
    # 2026-08-12 junto com o env CREW_GATE_MODE. Ele nunca rodou depois que o
    # esforço baixo do juiz entrou (2026-08-08): esforço explícito põe o gpt-5.4
    # em modo de raciocínio, que recusa `temperature != 1`, e o juiz morria com
    # 400 antes de julgar — a sessão saía "não verificado" pagando o mesmo
    # spawn. Um modo que só existe no papel é pior que modo nenhum: ele divide o
    # caminho de teste e some do olhar. Agora o gate é um só, sempre completo.


class Squad(BaseModel):
    name: str
    recipe: str
    description: str = ""
    language: str = "pt-BR"
    orchestrator_title: str = "Facilitador"
    members: list[SquadMemberBinding] = Field(default_factory=list)
    synthesizer: str | None = None
    # Verificação independente do entregável (None = sem gate; o motor pula o passo).
    quality_gate: QualityGate | None = None
    # Contexto do domínio do time (team.md "Contexto do domínio" + cliente da
    # síntese, condensado no manifesto): entra no system do orquestrador e dos
    # spawns. Vazio = time sem sabor de domínio (comportamento anterior).
    context: str = ""
    # Posturas sempre-ativas do time (team.md posture.extra): regras de condução
    # que entram no system do orquestrador. Não vão aos agentes (a lente de cada
    # um vem da persona + task da fase).
    posture: list[str] = Field(default_factory=list)


# ── Runtime ─────────────────────────────────────────────────────────────────

class PhaseContribution(BaseModel):
    agent_slug: str
    agent_name: str
    role: str
    text: str
    # False quando a chamada do membro falhou (fail-soft) — alimenta a degradação
    ok: bool = True


class PhaseArtifact(BaseModel):
    phase_id: str
    name: str
    primitive: str
    # consolidado da fase (markdown) — a fonte da verdade do passo
    text: str
    # nomes dos agentes/lentes que alimentaram a fase (author-legend)
    contributors: list[str] = Field(default_factory=list)
    # rastreio de degradação: membros que responderam de verdade vs. esperados
    contributors_ok: int = 0
    contributors_total: int = 0
    # False quando o passo de orquestração da fase (consolidação/síntese/round-robin)
    # falhou. Força degradação mesmo com o painel de membros completo: o gap de um
    # orquestrador que caiu não pode ficar invisível (fail loud, não baixo).
    phase_ok: bool = True
    # Rastreabilidade (auditoria 2026-08-03): as contribuições CRUAS de cada
    # agente, antes da consolidação. Sem elas o rastro "qual agente disse o quê"
    # dependia de a consolidação (LLM) preservar cabeçalhos de autoria. Vazio em
    # fases sem spawn (frame/síntese, consolidação sem membros).
    contributions: list[PhaseContribution] = Field(default_factory=list)
    # `artifact:` da fase na receita (ex.: '04-refinamento'): o nome do TRILHO.
    # A receita sempre o declarou e ele parava no loader. A rubrica cobra que
    # cada afirmação-chave do readout tenha origem num artefato `NN-*.md` da
    # sessão, e o verificador recebia só '## {nome da fase}': sem o nome do
    # arquivo não há trilho a rastrear, e o juiz respondia "Não avaliado".
    # Vazio em fase sem `artifact:` declarado — aí o phase_id serve de rótulo.
    artifact: str = ""


class Deliverable(BaseModel):
    """Entregável final navegável — template HTML da receita populado com o JSON
    da síntese. Carrega a meta de degradação pra UI não tratar parcial como pleno."""
    html: str = ""
    degraded: bool = False
    # motivo legível quando a degradação veio do quality-gate (fail persistente
    # após o ciclo de reparo); vazio nas demais causas de degradação
    degraded_reason: str = ""
    panel_ok: int = 0
    panel_total: int = 0
    # slots que ficaram sem fonte (marcados "não disponível", nunca inventados)
    missing_slots: list[str] = Field(default_factory=list)
    # JSON estruturado da síntese (meta + análise normalizada) — a MESMA fonte que
    # rendeu o HTML. Exposto pra UI montar um entregável nativo navegável (em vez de
    # só embutir o HTML). None quando a receita não estrutura (cai no markdown).
    data: dict | None = None


class VerdictDimension(BaseModel):
    """Uma dimensão da rubrica avaliada pelo verificador independente."""
    dimensao: str
    status: str = ""  # ok | ressalva | falha | não avaliado
    observacao: str = ""
    # Severidade DECLARADA na rubrica ("Severidade se violada"), carimbada pelo
    # `verify_deliverable` depois de casar o nome — nunca escrita pelo LLM. É o
    # que separa "dimensão em falha" de "dimensão que REPROVA": desde a régua
    # `sem defeito grave`, só a `alta` reprova sozinha. Quem monta rótulo ou
    # relatório lê DAQUI, em vez de recomputar o mapa e arriscar divergir.
    # Vazia = veredito legado (ou injetado sem rubrica): trate como `alta`, que é
    # o mesmo default fail-closed do `derive_verdict`.
    severidade: str = ""  # alta | media | baixa


class VerdictItem(BaseModel):
    """Item apontado pelo verificador, classificado por severidade."""
    severidade: str = ""  # alta | media | baixa
    item: str = ""
    # Trecho do entregável (ou do artefato) que sustenta a acusação. Espelha o
    # `fonte` do VerdictClaim: exigíamos que o ENTREGÁVEL citasse a origem do que
    # afirma, e deixávamos o JUIZ acusar sem citar nada — sendo que o
    # apontamento dele tem mais poder (um item `alta` reprova sozinho).
    # Medido sobre 74 sessões: 72% dos itens `alta` são prosa livre do juiz, e em
    # 14% das sessões um único deles decidiu o veredito. Citar antes de pontuar é
    # a prática corrente para tornar o julgamento auditável.
    citacao: str = ""


class VerdictClaim(BaseModel):
    """Uma afirmação-chave do entregável conferida contra os artefatos da sessão
    (passo de grounding do quality-gate)."""
    claim: str
    suporte: str = ""  # suportada | parcial | sem-lastro
    # onde o verificador viu o lastro (fase/trecho), ou vazio quando não há
    fonte: str = ""


class Verdict(BaseModel):
    """Veredito da verificação independente do entregável (quality-gate). Contexto
    fresco, rubrica dimensão a dimensão. `ok=False` quando a chamada/parse falhou
    (fail-soft) — a UI mostra 'verificação indisponível' em vez de quebrar.

    `veredito` é DERIVADO por regra (verification.derive_verdict) das dimensões e
    itens; o julgamento holístico do LLM fica em `veredito_llm`, só justificativa."""
    veredito: str = ""  # pass | pass-com-ressalvas | fail
    dimensoes: list[VerdictDimension] = Field(default_factory=list)
    itens: list[VerdictItem] = Field(default_factory=list)
    ok: bool = True
    # campo livre do juiz (não decide nada; o veredito final vem da regra)
    veredito_llm: str = ""
    # resultado do grounding por afirmação; vazio quando o passo não rodou
    claims: list[VerdictClaim] = Field(default_factory=list)
    # None = grounding não rodou; False = ao menos uma claim sem lastro
    grounding_ok: bool | None = None
    # ── o que o veredito NÃO contava, e o disparo de medição precisa ─────────
    # Quantos itens `alta` perderam o poder de reprovar por citação que não
    # confere com o entregável (`_rebaixa_acusacao_sem_lastro`). Só existia como
    # `logger.info`, e é o número que decide se a régua "sem defeito grave" saiu
    # da inércia: medido no corpus, 0 de 155 itens `alta` traziam citação, então
    # o rebaixamento nunca rodou uma vez.
    itens_rebaixados: int = 0
    # `None` = o juiz não devolveu citação em nenhum item da amostra, e o
    # rebaixamento se DESARMA de propósito (não se desliga o gate em silêncio
    # porque o modelo não colaborou). Distinguir isso de "citou e conferiu" é a
    # diferença entre "a defesa funcionou" e "a defesa nem rodou".
    #
    # Só é legível ao lado de `itens_alta`. Sozinho, `None` significa DUAS coisas
    # opostas — e no primeiro disparo (7ce3bd23e0c4, 2026-08-09) significou a
    # boa: não havia item `alta` nenhum para conferir. A regra de parada do
    # plano de medição lia `None` como "contrato do juiz falhou" e teria abortado
    # a análise no melhor resultado possível. Por isso o denominador virou campo.
    citacoes_conferiveis: int | None = None
    # Quantos itens `alta` a amostra trouxe — o DENOMINADOR de
    # `citacoes_conferiveis` e de `itens_rebaixados`. Com 0, a conferência de
    # lastro não tinha o que fazer e o `None` acima é ausência de acusação grave,
    # não ausência de defesa.
    itens_alta: int = 0
    # Itens `alta` que o GROUNDING acrescentou — código, não juiz.
    #
    # `itens_alta` acima é fechado ANTES do bloco de grounding
    # (`verification.py`), e o grounding anexa `alta` DEPOIS. Quem lia `fail` com
    # `itens_alta: 0` não fechava a conta, e o `logs.md` explicava esse zero como
    # "não havia acusação grave a lastrear" — o oposto do que aconteceu: havia,
    # e foi ela que derrubou o selo.
    #
    # Campo novo em vez de recalcular `itens_alta` porque os dois números
    # respondem perguntas diferentes, e um só não serve para as duas: o do juiz é
    # o DENOMINADOR da conferência de lastro (código não cita, então item de
    # grounding nunca tem citação a conferir), e a soma é o que decidiu o selo.
    # Recalcular faria a linha do lastro dizer que a defesa falhou toda vez que o
    # grounding acusasse.
    itens_alta_grounding: int = 0
    # Chars que o cap tirou dos artefatos ANTES de o verificador de grounding
    # olhar. 0 = ele julgou o material inteiro.
    #
    # Existe porque a acusação de grounding é "não achei isto nos registros", e
    # essa frase só é verdadeira se ele recebeu os registros. Medido em
    # 351ac18cc0fc (2026-08-10): 143.737 chars de artefatos contra o teto de
    # 60.000 por seção — 28% cortado, e a fase 4 (metade do corpus) truncada por
    # dentro. A afirmação acusada estava lá, VERBATIM, no pedaço que sumiu.
    # A sessão foi degradada por isso, e nada no dado dizia que o verificador
    # tinha julgado meio corpus.
    corpus_grounding_cortado: int = 0
    # Acusações de grounding rebaixadas de `alta` para `media` por PROVA de que
    # o corte escondeu a evidência — não por heurística.
    #
    # O rebaixamento não é um "pré-check que limpa acusação": medido nas 45
    # acusações do acervo, 44 têm a mesma cobertura no corpus inteiro e no
    # capado, e a contiguidade não separa legítima de ilegítima (os valores vão
    # de 1 a 9 palavras sem intervalo). Só dispara onde o corte é a diferença.
    claims_rebaixadas_por_corte: int = 0
    # Amostras pedidas que NÃO chegaram ao voto: o laço é fail-soft por amostra
    # (provider, JSON, coerção) e a perda só existia como `logger.warning`, que
    # no ambiente vivo vai para uma janela de console que ninguém lê.
    #
    # Sem este campo, `vereditos_por_amostra` com UMA entrada e `samples: 3`
    # PARECE consenso e na verdade é "duas morreram" — o oposto. Medido na
    # sessão 8a27c493157c (2026-08-09): o 2º passe fez as 3 chamadas (o `usage`
    # registra as três) e só uma virou veredito.
    amostras_perdidas: int = 0
    # A mensagem da primeira perda. Sem ela, saber QUE se perdeu não diz o que
    # consertar, e reproduzir custa uma sessão paga.
    amostras_perdidas_motivo: str = ""
    # Quantas amostras precisaram de uma segunda leitura: a resposta chegou e
    # não deu para ler. Zero é o esperado; qualquer coisa acima disso é a taxa
    # de ilegibilidade do juiz, e ela SÓ aparece aqui — sem o campo, a releitura
    # conserta a sessão e apaga a evidência de que houve o que consertar, que é
    # como um defeito intermitente vira permanente sem ninguém notar.
    #
    # O orçamento é um por VERIFICAÇÃO (não por amostra), então este número é 0
    # ou 1 — o campo é contador e não booleano porque o orçamento é um número, e
    # afrouxá-lo não deve exigir mexer no modelo.
    amostras_relidas: int = 0
    # O veredito derivado de CADA amostra, na ordem. Com samples>1 o voto
    # majoritário guardava só o vencedor — e a pergunta que o disparo precisa
    # responder é justamente a DISPERSÃO: medido entre passes, a camada de item
    # é 35% estável contra 73% da camada de dimensão, e é a de item que decide.
    vereditos_por_amostra: list[str] = Field(default_factory=list)
    # Quantos itens cada amostra apontou — a dispersão em uma linha.
    itens_por_amostra: list[int] = Field(default_factory=list)


class PausedGate(BaseModel):
    """Gate HITL pendente: a sessão pausou após a fase `phase_id` esperando o
    usuário validar (`kind`: "framing" = problema+critérios; "winner" = vencedora)."""
    kind: str
    phase_id: str


class SessionResult(BaseModel):
    session_id: str
    squad: str
    recipe: str
    challenge: str
    # "running" (rodando/concluído pelo runner) | "paused" (parado num gate) |
    # "degraded" (concluído, mas reprovado no quality-gate após o reparo) — o
    # store persiste "paused" como "awaiting"; "done"/"error" são setados pela
    # rota (que trata "degraded" como conclusão normal: o sinal fica no
    # deliverable.degraded_reason, sem bloquear a entrega).
    status: str = "running"
    error: str | None = None
    # Gate pendente quando status == "paused"; None nas demais situações.
    paused_gate: PausedGate | None = None
    artifacts: list[PhaseArtifact] = Field(default_factory=list)
    # readout: markdown (fallback/compat) ou HTML do entregável, conforme format
    readout: str = ""
    readout_format: str = "markdown"  # "markdown" | "html"
    deliverable: Deliverable | None = None
    # Veredito do quality-gate para receitas SEM readout_template (cobertura
    # mínima: o markdown de fallback também passa pela régua). Receitas com
    # template carregam o veredito em deliverable.data['verificacao'].
    verification: dict | None = None
