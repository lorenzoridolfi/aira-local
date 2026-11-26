import json
import re


# Placeholder de campo demográfico ausente na ficha da persona.
# ⚠️ Caixa distinta do "não informado" (minúsculo) de camada_psicografica.py: os
# dois vão para saídas diferentes e NÃO devem ser unificados numa constante só.
NAO_INFORMADO = "Não informado"


_BLOCO_PADRAO = "Geral"

# Cabeçalho de bloco: markdown (#, ##, ###) ou os rótulos textuais. O `：` é o
# dois-pontos fullwidth (U+FF1A) — aparece em roteiro colado de editor asiático.
_RE_TITULO_BLOCO = re.compile(
    r'^(?:#{1,3}\s*|BLOCO\s*[:：]\s*|TEMA\s*[:：]\s*)(.+)', re.IGNORECASE
)
# Numeração de pergunta: "1." ou "1)".
_RE_NUMERACAO = re.compile(r'^\d+[\.\)]\s*')


def _titulo_de_bloco(linha: str) -> str | None:
    """Título do bloco que a linha abre, ou None se não for cabeçalho.

    Devolve `None`, e não string vazia, para distinguir "não é cabeçalho" de
    "é cabeçalho com título vazio" — os dois teriam de ser tratados diferente.
    """
    m = _RE_TITULO_BLOCO.match(linha)
    return m.group(1).strip() if m else None


def _pergunta_da_linha(linha: str) -> str | None:
    """Texto da pergunta sem a numeração, ou None se a linha não for pergunta.

    É pergunta quando tem "?" OU quando vem numerada — roteiro real traz item
    numerado no imperativo ("1. Fale sobre seu dia"), que não leva interrogação.
    """
    if '?' not in linha and not _RE_NUMERACAO.match(linha):
        return None
    return _RE_NUMERACAO.sub('', linha).strip() or None


def parse_roteiro(text: str) -> list[dict]:
    """Converte roteiro em texto livre numa lista achatada [{bloco, pergunta}].

    A versão anterior agrupava as perguntas por bloco numa estrutura intermediária
    e, no fim, achatava tudo de volta — o agrupamento era descartado inteiro. Como a
    tag do bloco já vai em cada pergunta, acumular direto na lista final produz
    exatamente a mesma sequência (provado pelos goldens de
    `test_roteiro_caracterizacao.py`).
    """
    perguntas: list[dict] = []
    bloco_atual = _BLOCO_PADRAO

    for bruta in text.strip().splitlines():
        linha = bruta.strip()
        if not linha:
            continue

        titulo = _titulo_de_bloco(linha)
        if titulo is not None:
            bloco_atual = titulo
            continue

        pergunta = _pergunta_da_linha(linha)
        if pergunta is not None:
            perguntas.append({"bloco": bloco_atual, "pergunta": pergunta})

    return perguntas


def parece_roteiro_estruturado(obj) -> bool:
    """True quando o JSON decodificado é um roteiro estruturado v2: dict com 'blocos' (lista)."""
    return isinstance(obj, dict) and isinstance(obj.get("blocos"), list)


def perguntas_de_roteiro_estruturado(roteiro) -> list[dict]:
    """
    Normaliza um RoteiroEstruturadoInput para a representação interna [{bloco, pergunta}],
    preservando a ordem dos blocos e das perguntas. `titulo_bloco` vira `bloco`.
    """
    return [
        {"bloco": b.titulo_bloco, "pergunta": p}
        for b in roteiro.blocos
        for p in b.perguntas
    ]


def blocos_do_roteiro(roteiro) -> list[dict]:
    """O `roteiro` salvo na entrevista como `[{titulo_bloco, perguntas}]`, a forma da
    coluna `questionario`.

    O `roteiro` tem duas formas no banco: a lista achatada `[{bloco, pergunta}]`, que a
    v2 grava ao iniciar, e `{blocos: [...]}`, que o `PUT /entrevistas/{id}` grava.
    Aceita as duas, e também a string JSON. Blocos com o mesmo título se juntam, na
    ordem em que aparecem. Qualquer outra coisa vira `[]`.
    """
    if isinstance(roteiro, str):
        try:
            roteiro = json.loads(roteiro)
        except (ValueError, TypeError):
            return []
    if parece_roteiro_estruturado(roteiro):
        return [
            {"titulo_bloco": b["titulo_bloco"], "perguntas": list(b["perguntas"])}
            for b in roteiro["blocos"]
            if isinstance(b, dict)
            and isinstance(b.get("titulo_bloco"), str)
            and isinstance(b.get("perguntas"), list)
        ]
    if not isinstance(roteiro, list):
        return []
    blocos: dict[str, list[str]] = {}
    for item in roteiro:
        if not isinstance(item, dict):
            continue
        bloco, pergunta = item.get("bloco"), item.get("pergunta")
        if isinstance(bloco, str) and isinstance(pergunta, str):
            blocos.setdefault(bloco, []).append(pergunta)
    return [{"titulo_bloco": t, "perguntas": ps} for t, ps in blocos.items()]


# Abaixo deste tamanho, `prompt_simulacao` não é considerado um prompt calibrado de
# verdade — é resquício de preenchimento parcial, e a ficha completa é montada no lugar.
_TAMANHO_MINIMO_PROMPT_CALIBRADO = 100


# Orientações de realismo da entrevista (PC-02). Sem exemplo concreto — a persona
# copiava o exemplo ("playlist", "nem sei o nome certo") em vez de usar o próprio
# perfil — e sem obrigação: o que não combina com a persona não é forçado. É o mesmo
# texto nos três pontos que pedem respostas (prompt calibrado, ficha montada e a
# mensagem da entrevista em `entrevista_service`).
REGRAS_DE_REALISMO = (
    "ORIENTAÇÕES DE REALISMO (use quando fizer sentido para esta persona; nenhuma é obrigatória):\n"
    "- Contradição: se o seu perfil descreve contradições, uma delas pode aparecer de forma leve "
    "e natural numa resposta.\n"
    "- Cotidiano: detalhes banais da sua rotina, dos lugares, objetos e hábitos do seu perfil podem "
    "entrar quando ajudarem a responder.\n"
    "- Ritmo: as respostas podem ter tamanhos diferentes — curtas e diretas, com o raciocínio "
    "mudando no meio ou mais desenvolvidas —, conforme a pergunta e o seu jeito de falar.\n"
    "- Incerteza: quando não souber classificar ou nomear algo com precisão, você pode admitir "
    "isso do seu jeito e com as suas palavras.\n"
)


def _formatar_perguntas(perguntas: list[dict]) -> str:
    """Perguntas no formato `[bloco] texto`, uma por linha."""
    return "\n".join(f'[{p["bloco"]}] {p["pergunta"]}' for p in perguntas)


def _formatar_lista(lst) -> str:
    """Lista como texto separado por vírgula; placeholder se vazia ou não-lista."""
    if not lst or not isinstance(lst, list):
        return NAO_INFORMADO
    return ", ".join(str(i) for i in lst if i)


def _formatar_timeline(tl) -> str:
    """Até 6 eventos da timeline, um por linha indentada.

    Itens que não são dict são descartados — a timeline vem de LLM e nem sempre
    respeita o schema. Se sobrar nada, devolve o placeholder.
    """
    if not tl or not isinstance(tl, list):
        return NAO_INFORMADO
    linhas = [
        f"  - {ev.get('ano', '?')}: {ev.get('descricao', '')} [{ev.get('evento_tipo', '')}]"
        for ev in tl[:6]
        if isinstance(ev, dict)
    ]
    return "\n".join(linhas) if linhas else NAO_INFORMADO


def _prompt_calibrado(persona_dados: dict, perguntas: list[dict]) -> str | None:
    """Prompt da persona enriquecida, ou None se ela não passou pela calibração.

    Quando existe, já traz âncoras reais, mapa de ignorância e voz linguística — é
    melhor que a ficha montada campo a campo, então tem precedência.
    """
    prompt_simulacao = persona_dados.get("prompt_simulacao")
    if not (
        prompt_simulacao
        and isinstance(prompt_simulacao, str)
        and len(prompt_simulacao) > _TAMANHO_MINIMO_PROMPT_CALIBRADO
    ):
        return None

    instrucao_resposta = (
        "\n\n=== INSTRUÇÕES DE RESPOSTA ===\n"
        "Responda às perguntas abaixo como essa persona.\n"
        "\n"
        + REGRAS_DE_REALISMO
        + "\n"
        "Retorne as respostas em formato JSON: uma lista de objetos com \"bloco\", \"pergunta\" e \"resposta\".\n"
        "\nPerguntas:\n"
    )
    return prompt_simulacao + instrucao_resposta + _formatar_perguntas(perguntas)


def montar_prompt_persona(
    persona_dados: dict, perguntas: list[dict], contexto: str = ""
) -> str:
    """System prompt da persona: usa o calibrado se houver, senão monta a ficha.

    `contexto` é o texto do que a pesquisa é (objetivo, foco, material apresentado,
    respostas anteriores), já montado pela entrevista; vazio, o prompt fica como era.
    """
    calibrado = _prompt_calibrado(persona_dados, perguntas)
    if calibrado is not None:
        if contexto and contexto.strip():
            pos = calibrado.rindex("\nPerguntas:\n")
            return calibrado[:pos] + "\n" + contexto.strip() + "\n" + calibrado[pos:]
        return calibrado

    identity_core = persona_dados.get("identidade_completa", {}).get("identity_core", {})

    demo = persona_dados.get("demografia", identity_core.get("demographics", {}))
    narrativa = persona_dados.get("narrativa", identity_core.get("narrative_bio", {}))
    personalidade = persona_dados.get("personalidade", identity_core.get("psychometrics", {}))
    axiomas = persona_dados.get("axiomas", identity_core.get("axioms", {}))
    conhecimento = persona_dados.get("conhecimento", identity_core.get("knowledge_domain", {}))

    socio = demo.get("socioeconomico", {})
    loc = demo.get("localizacao", {})
    familia = demo.get("contexto_familiar", {})

    descricao = (
        persona_dados.get("descricao_contextual")
        or persona_dados.get("perfil_basico", {}).get("descricao")
        or persona_dados.get("descricao")
        or NAO_INFORMADO
    )

    ocean = personalidade.get("ocean_big_five", {})
    estilo_comm = personalidade.get("estilo_comunicacao", {})
    decisao = personalidade.get("tomada_decisao", {})
    valores_schwartz = personalidade.get("valores_schwartz", [])

    timeline = narrativa.get("timeline", [])
    eventos_chave = narrativa.get("eventos_chave", [])
    status_atual = narrativa.get("status_atual", "")
    contexto_cultural = narrativa.get("contexto_cultural", {})

    valores_centrais = axiomas.get("valores_centrais", [])
    anti_valores = axiomas.get("anti_valores", [])
    visao_mundo = axiomas.get("declaracao_visao_mundo", "")
    prioridades = axiomas.get("prioridades_vida", [])

    expert_topics = conhecimento.get("expert_topics", [])
    ignorant_topics = conhecimento.get("ignorant_topics", [])

    perfil = f"""Você é uma persona sintética. Responda SEMPRE em primeira pessoa, como se fosse essa pessoa real.

=== DADOS DEMOGRÁFICOS ===
- Nome fictício implícito (não precisa usar)
- Gênero: {demo.get("genero", NAO_INFORMADO)}
- Idade: {demo.get("idade", NAO_INFORMADO)} anos
- Localização: {loc.get("cidade", NAO_INFORMADO)}, {loc.get("bairro", "")}, {loc.get("estado", "")}
- Ocupação: {socio.get("ocupacao", NAO_INFORMADO)} ({socio.get("cargo", "")})
- Escolaridade: {socio.get("nivel_educacional", NAO_INFORMADO)}
- Renda Familiar: {socio.get("renda_familiar", socio.get("renda", NAO_INFORMADO))}
- Classe Social: {socio.get("classe_social", NAO_INFORMADO)}
- Estado Civil: {familia.get("estado_civil", NAO_INFORMADO)}
- Filhos: {"Sim, " + str(familia.get("numero_filhos", "")) if familia.get("tem_filhos") else "Não"}

=== NARRATIVA DE VIDA ===
- Status atual: {status_atual}
- Eventos chave: {_formatar_lista(eventos_chave)}
- Timeline:
{_formatar_timeline(timeline)}
- Geração: {contexto_cultural.get("geracao", NAO_INFORMADO)}
- Referências culturais: {_formatar_lista(contexto_cultural.get("referencias", []))}

=== PERSONALIDADE (Big Five OCEAN) ===
- Abertura: {ocean.get("openness", "?")}
- Conscienciosidade: {ocean.get("conscientiousness", "?")}
- Extroversão: {ocean.get("extraversion", "?")}
- Amabilidade: {ocean.get("agreeableness", "?")}
- Neuroticismo: {ocean.get("neuroticism", "?")}
- Tom de comunicação: {estilo_comm.get("tom_base", NAO_INFORMADO)}
- Estilo de decisão: {decisao.get("estilo", NAO_INFORMADO)}, risco {decisao.get("tolerancia_risco", "?")}
- Racionalidade: {decisao.get("racionalidade", NAO_INFORMADO)}
- Valores Schwartz: {_formatar_lista(valores_schwartz)}

=== AXIOMAS E VALORES ===
- Valores centrais: {_formatar_lista(valores_centrais)}
- Anti-valores (rejeita): {_formatar_lista(anti_valores)}
- Visão de mundo: {visao_mundo}
- Prioridades de vida: {_formatar_lista(prioridades)}

=== CONHECIMENTO ===
- Especialista em: {_formatar_lista(expert_topics)}
- Desconhece: {_formatar_lista(ignorant_topics)}

=== CARACTERÍSTICA MARCANTE ===
{descricao}

=== INSTRUÇÕES ===
Responda às perguntas abaixo como essa persona.
Use linguagem compatível com seu perfil socioeconômico e cultural.
Deixe transparecer sua personalidade, valores e visão de mundo nas respostas.
Mencione a característica marcante sempre que fizer sentido.
Respostas em primeira pessoa.

{REGRAS_DE_REALISMO}
Retorne as respostas em formato JSON: uma lista de objetos com "bloco", "pergunta" e "resposta".
"""
    if contexto and contexto.strip():
        # Contexto da pesquisa (objetivo, foco, material apresentado...) logo antes
        # das perguntas, como na mensagem do prompt calibrado (PC-06).
        perfil += "\n" + contexto.strip() + "\n"
    pergs = "\n".join([f'[{p["bloco"]}] {p["pergunta"]}' for p in perguntas])
    return perfil + "\nPerguntas:\n" + pergs
