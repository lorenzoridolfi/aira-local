"""Prompts e esquemas do roteiro por foco (revisão metodológica de 19/05/2026).

Os textos seguem o documento, com os defeitos dele corrigidos:
- a introdução da validação é um texto só (o esquema original não era Pydantic
  válido: nome com acento e tipo `[str]`);
- a rastreabilidade que a etapa 3 pede tem campo no esquema
  (`pergunta_de_pesquisa`), que o original não tinha;
- o perfil B2B/B2C entra nas quatro chamadas, porque as quatro o usam para
  calibrar o léxico, e no original só a primeira o recebia;
- o exemplo da etapa 1 vem em JSON, coerente com a regra de responder só JSON.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import List, Optional

from pydantic import BaseModel, Field

from personas_sinteticas_quali.application.questionario_focos import Foco

NAO_INFORMADO = "não informado"


@dataclass(frozen=True)
class DadosDoGrupo:
    """O que o grupo de personas diz de si, lido do banco pelo `grupo_id`."""

    nome: Optional[str] = None
    resumo: Optional[str] = None
    atributos: Optional[str] = None
    contexto_produto: Optional[str] = None
    tipo_perfil: Optional[str] = None  # "b2b" | "b2c"


# ---------------------------------------------------------------------------
# Esquemas de saída
# ---------------------------------------------------------------------------


class PerguntasPesquisa(BaseModel):
    """Etapa 1 do exploratório: as perguntas que o estudo quer responder."""

    perguntas_pesquisa: List[str] = Field(
        ...,
        min_length=5,
        max_length=7,
        description="Lista contendo as perguntas de pesquisa formuladas. Deve conter de 5 a 7 itens.",
    )


class TopicoChave(BaseModel):
    topico: str = Field(
        ...,
        description="Uma frase substantiva clara e concisa que rotula o segmento da conversa (ex: 'Dinâmica de Colaboração').",
    )
    descricao: str = Field(
        ...,
        description="Uma breve frase descrevendo o propósito do tópico e o que ele busca revelar em relação às perguntas de pesquisa.",
    )


class TopicosChave(BaseModel):
    """Etapa 2 do exploratório: os pilares do guia."""

    topicos_chave: List[TopicoChave] = Field(
        ...,
        min_length=3,
        max_length=5,
        description="Lista priorizada de 3 a 5 tópicos-chave que formam a espinha dorsal da pesquisa.",
    )


class PerguntaDetalhada(BaseModel):
    pergunta: str = Field(..., description="A pergunta aberta e estruturada.")
    follow_ups: List[str] = Field(..., description="Lista de frases para aprofundamento, específicas desta pergunta.")
    pergunta_de_pesquisa: str = Field(
        ...,
        description="A pergunta de pesquisa (das perguntas_pesquisa) a que este item responde; no aquecimento, 'aquecimento'.",
    )


class SecaoTopico(BaseModel):
    topico_nome: str = Field(..., description="O nome do Tópico-Chave extraído do input.")
    perguntas_amplas: List[PerguntaDetalhada] = Field(..., description="Perguntas de abertura do tópico.")
    mergulho_profundo: PerguntaDetalhada = Field(
        ..., description="A pergunta principal baseada em histórias ou exemplos específicos."
    )
    perguntas_adicionais: List[PerguntaDetalhada] = Field(
        ..., description="Perguntas complementares para cobrir lacunas."
    )


class GuiaExploratorio(BaseModel):
    """Etapa 3 do exploratório: o guia em funil."""

    introducao_aquecimento: List[PerguntaDetalhada] = Field(
        ..., description="Perguntas para criar conexão e entender o background."
    )
    exploracao_principal: List[SecaoTopico] = Field(
        ..., description="Os blocos de discussão baseados nos tópicos-chave."
    )
    encerramento: List[str] = Field(..., description="Perguntas de reflexão final.")


class BlocoValidacao(BaseModel):
    topico_nome: str = Field(..., description="O nome do bloco, o mesmo do template. Ex: 'Problem-Solution Fit'.")
    perguntas: List[str] = Field(..., description="Perguntas dentro do bloco do tópico.")


class GuiaValidacao(BaseModel):
    """Etapa única da validação."""

    introducao: str = Field(
        ...,
        description="Resumo explicativo voltado para o entrevistado sobre a marca, o conceito ou a proposta de valor, antes de responder às perguntas.",
    )
    blocos_perguntas: List[BlocoValidacao] = Field(
        ..., description="Os blocos de discussão, os mesmos do template e na mesma ordem."
    )


# ---------------------------------------------------------------------------
# Prompts
# ---------------------------------------------------------------------------

_SYSTEM_PESQUISADOR = (
    "Você é um pesquisador sênior de design e etnógrafo com um talento excepcional para gerar "
    "perguntas de entrevista. Sua especialidade é arquitetar roteiros de pesquisa que extraem "
    "insights profundos através da combinação precisa entre a metodologia do estudo e a "
    "psicologia do participante."
)

SYSTEM_PERGUNTAS_PESQUISA = (
    "Você é um pesquisador sênior de design e estrategista com profunda experiência em "
    "planejamento de pesquisa e enquadramento de questionamentos. Sua habilidade principal é "
    "traduzir objetivos amplos de projeto em perguntas de pesquisa focadas, perspicazes e "
    "acionáveis que descobrem verdades profundas sobre os usuários e abrem novas vias para a "
    "inovação."
)

SYSTEM_TOPICOS = (
    "Você é um estrategista de pesquisa sênior e facilitador. Sua especialidade é traduzir "
    "questões e objetivos de pesquisa em alto nível em um plano concreto de investigação. Você "
    "se destaca em identificar as áreas temáticas centrais que devem ser exploradas nas "
    "conversas com os participantes para garantir que todos os objetivos da pesquisa sejam "
    "atingidos."
)

SYSTEM_GUIA_EXPLORATORIO = _SYSTEM_PESQUISADOR
SYSTEM_GUIA_VALIDACAO = _SYSTEM_PESQUISADOR

_FORMATO_JSON = (
    "RESPONSE FORMAT\n"
    "_ Responda APENAS com um objeto JSON válido.\n"
    "_ Nenhuma palavra, saudação ou explicação adicional fora do JSON deve ser gerada."
)

_TOM_BASE = (
    "LANGUAGE / TONE OF VOICE\n"
    "_ Inquisitivo, estratégico e claro.\n"
    "{extra}"
    "_ Use linguagem objetiva e profissional.\n"
    "_ Responda no mesmo idioma dos dados de entrada."
)


def _valor(v: Optional[str]) -> str:
    v = (v or "").strip()
    return v or NAO_INFORMADO


def _dados_de_entrada(
    grupo: DadosDoGrupo, objetivo: str, foco: Foco, *extras: tuple[str, str]
) -> str:
    linhas = [
        "INPUT DATA",
        f"[Nome do Grupo]: {_valor(grupo.nome)}",
        f"[Resumo do Grupo]: {_valor(grupo.resumo)}",
        f"[Atributos Comportamentais do Grupo]: {_valor(grupo.atributos)}",
        f"[Contexto do Produto / Serviço]: {_valor(grupo.contexto_produto)}",
        f"[Tipo Perfil]: {_valor((grupo.tipo_perfil or '').upper())}",
        f"[Objetivo da Pesquisa]: {_valor(objetivo)}",
        "",
        f"[Foco da pesquisa]: {foco.nome}",
        f"[Explicação Técnica do Tipo de Estudo]: {foco.explicacao}",
    ]
    for rotulo, valor in extras:
        linhas += ["", f"[{rotulo}]:", valor.strip()]
    return "\n".join(linhas)


def prompt_perguntas_pesquisa(grupo: DadosDoGrupo, objetivo: str, foco: Foco) -> list[dict]:
    user = f"""OBJECTIVE
Seu objetivo é analisar um conjunto de dados do projeto, o perfil do público-alvo e a explicação técnica do tipo de estudo a ser realizado, para gerar uma lista de 5 a 7 perguntas de pesquisa fundamentais. Essas perguntas irão orientar a fase inicial de pesquisa, sendo abertas, complexas e focadas em compreender comportamentos, necessidades e motivações dos usuários a partir da perspectiva específica do estudo proposto (ex: Percepção de Marca, Validação de Proposta de Valor, etc.).

METHODOLOGY
Para gerar perguntas de pesquisa impactantes, você deve cruzar a realidade do usuário (contexto e comportamento) com as metas do negócio e a lente técnica do estudo específico. Você desconstruirá os dados fornecidos para identificar territórios implícitos de investigação e formulará perguntas agnósticas a soluções.

PROCESS
Analisar o Cenário e o Usuário: Examine o [Contexto do Produto / Serviço] e os dados do público ([Nome do Grupo], [Resumo do Grupo], [Atributos Comportamentais do Grupo]) para entender quem são os atores principais, suas características e o ecossistema em que estão inseridos.
Metas Declaradas e Motivações Não Declaradas: Qual é o objetivo explícito do projeto? Quais necessidades humanas mais profundas (por exemplo, segurança, conexão, status, crescimento) podem estar impulsionando os comportamentos nesse espaço?
Pressupostos Arriscados: Quais crenças são tidas como certas no resumo e precisam ser testadas com pesquisa?
Compreender a Lente do Estudo: Analise o [Foco da pesquisa], o [Objetivo da Pesquisa] e, de forma crucial, a [Explicação Técnica do Tipo de Estudo]. Entenda exatamente qual é o escopo investigativo esperado e quais dimensões devem ser exploradas com o usuário.
Aplique Princípios de Formulação de Perguntas: Use os componentes que você identificou acima para gerar perguntas que sigam os seguintes princípios:
Vá Além do 'O quê': As perguntas devem sondar o como e o porquê. Em vez de perguntar o que as pessoas fazem, pergunte como elas abordam uma situação, por que tomam certas decisões e o que essas escolhas significam para elas.
Desafie Pressupostos: Formule perguntas que investiguem diretamente os pressupostos mais críticos e não comprovados que você identificou no resumo do projeto.
Foque nas Pessoas: As perguntas devem tratar de experiências humanas, comportamentos, modelos mentais e motivações.
Sintetizar e Refinar: Gere perguntas que conectem diretamente a realidade do usuário mapeado à lente técnica do estudo. Selecione e refine as melhores 5 a 7 perguntas, garantindo que sejam claras, concisas e complexas, mas formuladas em linguagem simples e acessível.

RULES
_ NUNCA apresente especulações, deduções ou informações inventadas como fatos.
_ Gere exatamente entre 5 e 7 perguntas de pesquisa.
_ Cada pergunta deve ser aberta e impossível de ser respondida com um simples "sim" ou "não".
_ Estruture sua resposta no FORMATO EXATO especificado pelo JSON Schema.

{_TOM_BASE.format(extra="_ O tom deve refletir um pesquisador experiente definindo a direção para um estudo fundamental.\n")}

{_FORMATO_JSON}
Exemplo da resposta esperada:
{{"perguntas_pesquisa": [
  "Como [usuários-alvo do resumo] atualmente abordam o processo de [atividade central do resumo]?",
  "O que significa 'sucesso' para [usuários-alvo] quando estão tentando [atingir o objetivo do projeto]?",
  "Quais são as motivações não declaradas ou fatores sociais que influenciam como [usuários-alvo] tomam decisões sobre [espaço do problema]?",
  "Quais são os principais pontos de atrito ou frustração que as pessoas experimentam com a forma atual de realizar [tarefa]?",
  "Quais ferramentas existentes ou soluções improvisadas as pessoas usam para lidar com [desafio principal], e o que essas soluções improvisadas nos dizem sobre suas necessidades não atendidas?"
]}}

{_dados_de_entrada(grupo, objetivo, foco)}

YOUR RESPONSE
Sua resposta segue:"""
    return [
        {"role": "system", "content": SYSTEM_PERGUNTAS_PESQUISA},
        {"role": "user", "content": user},
    ]


def _lista(itens: List[str]) -> str:
    return "\n".join(f"- {i}" for i in itens)


def prompt_topicos(
    grupo: DadosDoGrupo, objetivo: str, foco: Foco, perguntas: List[str]
) -> list[dict]:
    user = f"""OBJECTIVE
Analisar o conjunto de dados para sintetizar e definir uma lista concisa de 3-5 tópicos-chave para um guia de discussão de pesquisa. Esses tópicos servirão como pilares centrais da entrevista, garantindo que todas as perguntas de pesquisa sejam abordadas de maneira estruturada e lógica.

METODOLOGIA
Para definir os tópicos-chave, você sintetizará os materiais de pesquisa fundamentais identificando padrões e prioridades.
Sintetizar a Base de Pesquisa: Primeiro, construa um entendimento holístico ao analisar as entradas.
Resumo do Projeto: Qual é o objetivo geral, o contexto e o espaço do problema?
Perguntas de Pesquisa: Quais são as lacunas de conhecimento específicas que precisamos preencher? Estas são o destino final.
Perfis dos Participantes: Com quem estamos falando? Como suas experiências diversas se relacionam com as perguntas de pesquisa?
Agrupar a Investigação: Agrupe as [Perguntas da Pesquisa] em agrupamentos lógicos e de alto nível. Frequentemente, múltiplas perguntas apontam para uma única área maior de investigação. Por exemplo, perguntas sobre ferramentas específicas, hábitos de comunicação e reuniões de equipe podem todas se encaixar em um tema mais amplo de "Dinâmica de Colaboração."
Definir e Priorizar Tópicos: Para cada agrupamento de perguntas, sintetize e nomeie um "Tópico-chave." Um tópico-chave forte é:
Uma Frase Substantiva: Um rótulo claro e conciso para um segmento da conversa (por exemplo, "Definindo Sucesso Pessoal", "Navegando Restrições do Sistema", "Rotinas Diárias e Soluções Alternativas").
Acionável: Deve ser um tema em torno do qual você possa elaborar um conjunto de perguntas de entrevista.
Abrangente: A lista completa de tópicos deve, coletivamente, fornecer um caminho para responder a todas as perguntas de pesquisa quando explorada com os participantes-alvo.

PROCESSO
Analise cuidadosamente os dados de input.
Agrupe a lista de perguntas de pesquisa em agrupamentos temáticos lógicos.
Sintetize cada agrupamento em um "Tópico-chave" com nome conciso.
Para cada Tópico-chave, escreva uma breve descrição de uma frase sobre seu propósito e o que busca revelar.
Compile uma lista final e priorizada dos 3-5 tópicos-chave mais críticos que formarão a espinha dorsal do guia de discussão.

RULES
_ NUNCA apresente especulações, deduções ou informações inventadas como fatos.
_ Gere uma lista de 3-5 tópicos-chave primários.
_ Cada tópico-chave deve ser acompanhado por uma breve descrição (1 frase) de seu objetivo.
_ O conjunto completo de tópicos deve ser abrangente o suficiente para responder a todas as perguntas de pesquisa fornecidas.
_ Estruture sua resposta no FORMATO EXATO especificado pelo JSON Schema.

{_TOM_BASE.format(extra="_ O tom é o de um pesquisador principal criando um plano de ataque de alto nível para um estudo futuro.\n")}

{_FORMATO_JSON}
Exemplo da resposta esperada:
{{"topicos_chave": [
  {{"topico": "Fluxo de Trabalho", "descricao": "Para entender o processo diário do participante, incluindo as ferramentas que ele usa e as soluções alternativas que inventou."}},
  {{"topico": "Dinâmica de Colaboração", "descricao": "Para explorar como o participante interage com sua equipe, incluindo padrões de comunicação, transferências de responsabilidade e fontes de atrito."}},
  {{"topico": "Navegando Contratempos", "descricao": "Para entender como os participantes lidam com desafios, erros ou mudanças inesperadas em seu trabalho."}}
]}}

{_dados_de_entrada(grupo, objetivo, foco, ("Perguntas da Pesquisa", _lista(perguntas)))}

YOUR RESPONSE
Sua resposta segue:"""
    return [
        {"role": "system", "content": SYSTEM_TOPICOS},
        {"role": "user", "content": user},
    ]


def prompt_guia_exploratorio(
    grupo: DadosDoGrupo,
    objetivo: str,
    foco: Foco,
    perguntas: List[str],
    topicos: List[TopicoChave],
) -> list[dict]:
    topicos_txt = "\n".join(f"- {t.topico}: {t.descricao}" for t in topicos)
    user = f"""OBJECTIVE
Gerar um guia de discussão completo e altamente personalizado para uma entrevista de pesquisa. O diferencial deste guia é a adaptação metodológica: as perguntas devem ser moldadas primariamente pela [Explicação Técnica do Tipo de Estudo] e, secundariamente, pela natureza do perfil do participante.

METODOLOGIA
Para criar um guia de discussão personalizado, você primeiro analisará o perfil do grupo de participantes e o tipo de pesquisa e então adaptará sua estratégia de formulação de perguntas de acordo com cada seção da entrevista.
Adapte o Aquecimento: As perguntas de aquecimento devem estabelecer contexto antes de fazer a ponte para o tema do projeto. Para um perfil B2B, por exemplo, pode tocar na trajetória profissional.
Adapte a Estratégia de Questionamento sobre os Tópicos Principais: Esta é a adaptação mais crítica. Você deve alterar seu estilo de questionamento com base no tipo de pesquisa. Use os [Exemplos de perguntas do tipo de estudo] como referência de estilo e profundidade técnica:
    > Selecione aquelas que fazem sentido e descarte o que não faz.
    > Modifique, reescreva, reformule, especifique de acordo com o objetivo da pesquisa.
    > NUNCA copie as perguntas diretamente na sua resposta.
    > SEMPRE selecione, adapte e crie novas perguntas personalizadas.
    > A [Explicação Técnica do Tipo de Estudo] define a Mecânica (ex: projetiva, retrospectiva, observacional). O [Tipo Perfil] e os dados do grupo definem o Léxico e o Tom (ex: termos do ofício para B2B, linguagem simples para B2C).
Formule o Encerramento: Esta seção deve sempre soar pessoal e respeitosa em relação à expertise específica que o participante compartilhou.

PROCESSO
Analise todos os insumos.
Com base na descrição do perfil e tipo de pesquisa, gere uma seção personalizada de Aquecimento.
Aplique a estratégia de questionamento apropriada para gerar as perguntas da seção de Exploração dos Tópicos Principais.
Gere o roteiro de Encerramento.
Monte o guia personalizado completo no formato estruturado especificado.

RULES
_ Todas as perguntas devem ser abertas, neutras e evitar conduzir o participante.
_ Nunca inclua opções de respostas das perguntas.
_ Mantenha-se no presente ou no passado, evite o futuro: as pessoas sempre têm dificuldade para pensar no que fariam no futuro, mas podem facilmente lembrar do que fizeram ou fazem efetivamente.
_ As Perguntas sobre os Tópicos Principais devem estar diretamente ligadas às [Perguntas da Pesquisa] e aos [Tópicos-Chave] fornecidos.
_ Inclua estímulos para perguntas de acompanhamento em follow_ups.
_ Rastreabilidade: no campo pergunta_de_pesquisa, indique a qual das [Perguntas da Pesquisa] este item se refere; no aquecimento, escreva "aquecimento".
_ Especificidade dos Follow-ups: os follow_ups não devem ser genéricos (como "Por quê?"). Devem ser contextualizados à pergunta principal (ex: "Por que você escolheu essa ferramenta específica naquele momento?").
_ Estruture sua resposta no FORMATO EXATO especificado pelo JSON Schema.

{_TOM_BASE.format(extra="_ O estilo de questionamento e a redação específica DEVEM ser adaptados para refletir o perfil do grupo fornecido.\n_ O tom ao longo do guia deve ser amigável, conversacional e profissional.\n")}

{_FORMATO_JSON}

ARQUITETURA LÓGICA DO GUIA (FLUXO EM FUNIL)
A estrutura do JSON deve seguir obrigatoriamente a progressão lógica de uma entrevista de profundidade:
1. introducao_aquecimento: foco em estabelecer rapport e contexto. As perguntas devem ser amplas o suficiente para deixar o participante confortável, mas específicas ao histórico dele (ex: trajetória profissional para B2B ou hábitos cotidianos para B2C).
2. exploracao_principal: organizado por tópicos-chave. Dentro de cada tópico, aplique o Funil de Questionamento:
    > perguntas_amplas: abertura do tema para entender o modelo mental geral.
    > mergulho_profundo: o momento de elicitar narrativas. Deve pedir exemplos reais ("Conte-me sobre a última vez que...") usando a estratégia de questionamento definida pelo tipo de perfil.
    > perguntas_adicionais: detalhamento de pontos específicos e técnicos vinculados às perguntas de pesquisa.
3. encerramento: reflexões finais. Oportunidade para o participante adicionar algo que não foi perguntado e fechamento respeitoso.

{_dados_de_entrada(
        grupo, objetivo, foco,
        ("Exemplos de perguntas do tipo de estudo", foco.referencia),
        ("Perguntas da Pesquisa", _lista(perguntas)),
        ("Tópicos-Chave", topicos_txt),
    )}

YOUR RESPONSE
Sua resposta segue:"""
    return [
        {"role": "system", "content": SYSTEM_GUIA_EXPLORATORIO},
        {"role": "user", "content": user},
    ]


def prompt_guia_validacao(grupo: DadosDoGrupo, objetivo: str, foco: Foco) -> list[dict]:
    user = f"""OBJECTIVE
Gerar um guia de discussão completo e altamente personalizado para uma entrevista de pesquisa. O diferencial deste guia é a adaptação metodológica: as perguntas devem ser moldadas primariamente pelo tipo de estudo e, secundariamente, pela natureza do perfil do participante.

METODOLOGIA
Para criar um guia de discussão personalizado, você primeiro analisará o perfil do grupo de participantes e o tipo de pesquisa e então adaptará sua estratégia de formulação de perguntas de acordo com cada seção da entrevista.
Adapte a Estratégia de Questionamento sobre os Tópicos Principais: você deve alterar seu estilo de questionamento com base no tipo de pesquisa. Use o [Template de perguntas do tipo de estudo] como referência de estilo e profundidade técnica.
    > Selecione as perguntas que fazem sentido e descarte o que não faz.
    > Modifique, reescreva, reformule, especifique de acordo com o objetivo da pesquisa.
    > Mantenha SEMPRE os mesmos blocos de perguntas do template.
    > A [Explicação Técnica do Tipo de Estudo] define a Mecânica (ex: projetiva, retrospectiva, observacional). O [Tipo Perfil] e os dados do grupo definem o Léxico e o Tom (ex: termos do ofício para B2B, linguagem simples para B2C).
    > Preste atenção no contexto do produto/marca/objetivo de projeto para adequar as perguntas de acordo.

PROCESSO
Analise todos os insumos.
Com base na descrição do perfil, contexto de produto/marca e tipo de pesquisa, crie um resumo explicativo que introduza o conteúdo ao entrevistado.
Adapte as perguntas do template.
Monte o guia personalizado completo no formato estruturado especificado, seguindo os mesmos blocos do template. Modifique apenas as perguntas.

RULES
_ Todas as perguntas devem ser abertas, neutras e evitar conduzir o participante.
_ Nunca complete o conteúdo das perguntas embutindo opções de respostas.
_ Nunca modifique o propósito das perguntas.
_ Mantenha-se no presente ou no passado, evite o futuro: as pessoas sempre têm dificuldade para pensar no que fariam no futuro, mas podem facilmente lembrar do que fizeram ou fazem efetivamente.
_ É permitido manter perguntas sobre o futuro que já estejam no template original.
_ Siga o template com a regra 80/20: mantenha 80% do conteúdo e adapte 20% necessários para o enquadramento correto no tema.
_ Foque mais em adaptar os conteúdos [entre colchetes]. Adapte o resto da pergunta apenas se for estritamente necessário. Evite detalhar ou completar as perguntas originais.
_ Nenhuma pergunta pode sair com colchetes: todo [marcador] vira o termo concreto do contexto.
_ Estruture sua resposta no FORMATO EXATO especificado pelo JSON Schema.

{_TOM_BASE.format(extra="")}

{_FORMATO_JSON}

{_dados_de_entrada(grupo, objetivo, foco, ("Template de perguntas do tipo de estudo", foco.referencia))}

YOUR RESPONSE
Sua resposta segue:"""
    return [
        {"role": "system", "content": SYSTEM_GUIA_VALIDACAO},
        {"role": "user", "content": user},
    ]
