"""Interpretação do JSON `dados` de uma persona — regras de domínio puras.

Portado verbatim de `db.py` do serviço original (`_safe_json_load`,
`_normalize_ocean`, `_resumo_fields`, `_perfil_from_dados`), preservando os
acessos totalmente defensivos e os fallbacks — dados vazio/corrompido devolve
um shape válido. Zero import de framework.
"""

from __future__ import annotations

import json
import logging
import unicodedata

logger = logging.getLogger(__name__)


def strip_diacritics(texto: str) -> str:
    """Forma canônica p/ comparação: sem acento, minúsculo, "_"→espaço, espaços
    colapsados. Usada para provar que uma re-acentuação mudou só acento/caixa,
    não as palavras."""
    nfd = unicodedata.normalize("NFD", texto or "")
    sem_acento = "".join(c for c in nfd if unicodedata.category(c) != "Mn")
    return " ".join(sem_acento.lower().replace("_", " ").split())


def mesmo_texto(a: str, b: str) -> bool:
    """True quando `a` e `b` são as mesmas palavras ignorando acento, caixa e
    "_"/espaços — guarda anti-alucinação da migração de acentuação."""
    return strip_diacritics(a) == strip_diacritics(b)


def remapear_comportamentais(
    atributos: list, mapa: dict[str, str]
) -> tuple[list, bool]:
    """Aplica `mapa` (texto_original → texto_acentuado) aos campos `nome` e
    `valor` de uma lista de atributos comportamentais. Retorna (nova_lista,
    mudou). Puro: não muta a lista de entrada; itens sem match ficam iguais."""
    if not isinstance(atributos, list):
        return atributos, False
    novos = []
    mudou = False
    for a in atributos:
        if not isinstance(a, dict):
            novos.append(a)
            continue
        novo = dict(a)
        for campo in ("nome", "valor"):
            atual = novo.get(campo)
            if isinstance(atual, str) and atual in mapa and mapa[atual] != atual:
                novo[campo] = mapa[atual]
                mudou = True
        novos.append(novo)
    return novos, mudou


def safe_json_load(value):
    """Desserializa JSON de colunas Text tolerando dados corrompidos/vazios.

    Retorna None quando o valor é vazio ou contém JSON inválido.
    """
    if not value:
        return None
    try:
        return json.loads(value)
    except (json.JSONDecodeError, TypeError):
        logger.warning("safe_json_load: JSON inválido ignorado: %r", value)
        return None


_NUL = "\x00"


def sem_nul(valor):
    """Remove o byte NUL de strings, recursivamente em dict/list/tuple.

    O Postgres recusa ``\\x00`` em qualquer coluna ``text``/``varchar``
    (``asyncpg.exceptions.CharacterNotInRepertoireError``), e o LLM produz o byte por
    um caminho legítimo: ele emite a **sequência de escape JSON** ``\\u0000``, que é
    JSON válido e que ``json.loads`` decodifica em um NUL **real** na string Python.

    Por isso o saneamento é sempre **pós-decode**. Sanear o texto bruto antes do parse
    não encontra nada: no texto bruto o NUL não existe, existem os 6 caracteres do
    escape. (Um NUL cru dentro de JSON faria ``json.loads`` levantar ``JSONDecodeError``,
    então ele nem chega ao caminho estruturado.)

    Remove **apenas** ``\\x00``. Acento, emoji, ``\\n``, ``\\t`` e todo o resto passam
    intactos. Valores sem NUL e tipos que não sejam str/dict/list/tuple voltam **sem
    cópia** — o custo no caminho quente é um ``in`` por string.
    """
    if isinstance(valor, str):
        return valor.replace(_NUL, "") if _NUL in valor else valor
    if isinstance(valor, dict):
        return {sem_nul(k): sem_nul(v) for k, v in valor.items()}
    if isinstance(valor, list):
        return [sem_nul(v) for v in valor]
    if isinstance(valor, tuple):
        return tuple(sem_nul(v) for v in valor)
    return valor


def tem_nul(valor) -> bool:
    """True se houver byte NUL em qualquer string alcançável (dict/list/tuple).

    Varredura sem alocação, com curto-circuito. Serve para decidir se vale re-montar
    uma estrutura: quem já está limpo volta pelo objeto original, preservando a
    identidade (há chamador que depende disso).
    """
    if isinstance(valor, str):
        return _NUL in valor
    if isinstance(valor, dict):
        return any(tem_nul(k) or tem_nul(v) for k, v in valor.items())
    if isinstance(valor, (list, tuple)):
        return any(tem_nul(v) for v in valor)
    return False


# Artigos/preposições/conjunções curtas que ficam em minúsculo no meio do
# título (title-case PT-BR). `str.title()` do Python capitaliza todas, gerando
# "Frequência De Compra"; aqui rebaixamos essas palavras exceto a primeira.
_TITULO_MINUSCULAS = {
    "a", "as", "o", "os", "um", "uns", "uma", "umas",
    "de", "da", "do", "das", "dos", "e", "ou", "que",
    "à", "às", "ao", "aos", "em", "no", "na", "nos", "nas",
    "por", "para", "com", "sem", "sob", "sobre", "entre",
}


def titlecase_ptbr(texto: str) -> str:
    """Title-case PT-BR: capitaliza cada palavra, mas mantém artigos,
    preposições e conjunções curtas em minúsculo (exceto a primeira palavra).

    Idempotente sobre um `str.title()` prévio: "Lealdade À Marca" → "Lealdade à
    Marca". Palavra vazia é preservada.
    """
    palavras = texto.split()
    saida = []
    for i, palavra in enumerate(palavras):
        minuscula = palavra.lower()
        if i > 0 and minuscula in _TITULO_MINUSCULAS:
            saida.append(minuscula)
        else:
            saida.append(minuscula[:1].upper() + minuscula[1:])
    return " ".join(saida)


def ocean_escala_10(value) -> bool:
    """True quando o score OCEAN está na escala 1-10; False na escala 0-1.

    A escala sai da FORMA do número, não do valor: inteiro (`1`, `"1"`) é 1-10 —
    é o que o sorteio e o modelo gravam; número com vírgula até 1 (`1.0`, `0.3`)
    é a escala legada 0-1. Float acima de 1 (`8.0`) é 1-10. Antes, `v > 1.0`
    lia o inteiro `1` como `1.0` da escala 0-1: o traço mínimo virava 100%.
    """
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    if isinstance(value, str):
        texto = value.strip()
        if texto.lstrip("+-").isdigit():
            return True
        value = texto
    return float(value) > 1.0


def normalize_ocean(value) -> float:
    """Normaliza score OCEAN para float 0.0-1.0.

    Aceita int 1-10 (v3) ou float 0.0-1.0 (legado); None/inválido → 0.5.
    A escala segue `ocean_escala_10` (inteiro `1` → 0.1, float `1.0` → 1.0).
    """
    if value is None:
        return 0.5
    try:
        v = float(value)
        escala_10 = ocean_escala_10(value)
    except (TypeError, ValueError):
        return 0.5
    if escala_10:
        return round(v / 10.0, 2)
    return v


def resumo_fields(dados: dict, *, id_, nome, criado_em, grupo) -> dict:
    """Monta o dict de resumo de uma persona (contrato de listagem).

    Fonte única de verdade a partir do JSON `dados` + campos de identificação.
    """
    demo = dados.get(
        "demografia",
        dados.get("identidade_completa", {}).get("identity_core", {}).get("demographics", {}),
    )
    perfil = dados.get("perfil_basico", {}) or {}
    socio = demo.get("socioeconomico") or {}
    loc = demo.get("localizacao") or {}
    return {
        "id": id_,
        "nome": nome,
        "criado_em": criado_em,
        "grupo": grupo,
        "clusterId": grupo,
        "genero": demo.get("genero") or perfil.get("genero"),
        "sexo": demo.get("genero") or perfil.get("genero"),
        "idade": demo.get("idade") or perfil.get("idade"),
        "ocupacao": socio.get("ocupacao") or perfil.get("profissao"),
        "profissao": perfil.get("profissao") or socio.get("ocupacao"),
        "cidade": loc.get("cidade") or perfil.get("cidade"),
        "bairro": loc.get("bairro") or perfil.get("bairro"),
        "estado_civil": demo.get("estado_civil") or perfil.get("estado_civil"),
        "tem_filhos": demo.get("tem_filhos")
        if demo.get("tem_filhos") is not None
        else perfil.get("tem_filhos"),
        "numero_filhos": demo.get("numero_filhos") or perfil.get("numero_filhos"),
        "classe": socio.get("classe_social") or perfil.get("classe_social"),
        "escolaridade": socio.get("escolaridade")
        or socio.get("nivel_educacional")
        or perfil.get("escolaridade"),
    }


def _topics_to_strings(raw):
    """V3 pode retornar List[{topico}]; o contrato espera List[str]."""
    if not raw:
        return None
    if isinstance(raw, list) and raw and isinstance(raw[0], dict):
        return [item.get("topico", str(item)) for item in raw]
    return raw


def atributos_comportamentais_frontend(dados: dict) -> list | None:
    """Extrai os pares {nome, valor} dos atributos comportamentais concretos de
    uma persona (shape armazenado {id, nome, valor}) para a seção "Dados
    comportamentais" da ficha. Ambos trocam "_" por espaço; `nome` recebe
    title-case PT-BR e `valor` fica em sentence case. Só itens com ambos
    preenchidos (Field rótulo:valor precisa dos dois). Vazio → None.

    Lê o top-level `dados.atributos_comportamentais` (convenção da geração e do
    que `perfil_detalhe` consome) com fallback para `perfil_basico` — onde o
    `_agregar_amostra` também lê a lista."""
    if not isinstance(dados, dict):
        return None
    raw = dados.get("atributos_comportamentais")
    if not isinstance(raw, list):
        perfil = dados.get("perfil_basico")
        raw = perfil.get("atributos_comportamentais") if isinstance(perfil, dict) else None
    if not isinstance(raw, list):
        return None
    return [
        {
            "nome": titlecase_ptbr(a["nome"].replace("_", " ")),
            "valor": str(a["valor"]).replace("_", " ").capitalize(),
        }
        for a in raw
        if isinstance(a, dict) and a.get("nome") and a.get("valor")
    ] or None


# Rótulos demográficos que a ficha já renderiza como campos fixos — atributos
# customizados que colidam com eles são deduplicados (evita repetir "Estado
# civil" na seção de atributos livres). Normalizados via `strip_diacritics`.
_DEMOGRAFICOS_FIXOS = {
    strip_diacritics(x)
    for x in (
        "idade", "educacao", "escolaridade", "genero", "cargo", "cidade",
        "classe social", "classe", "bairro", "renda familiar", "ocupacao",
        "profissao", "filhos", "idade dos filhos", "estado civil",
    )
}

# Rótulos firmográficos (B2B) fixos da ficha — mesma lógica de dedupe.
_FIRMOGRAFICOS_FIXOS = {
    strip_diacritics(x)
    for x in (
        "caracteristicas da empresa", "responsabilidades profissionais",
        "processo de decisao", "exposicao a risco", "ambicao e evolucao",
    )
}


def _atributos_customizados_frontend(dados: dict, chave: str, fixos: set[str]) -> list | None:
    """Base comum de `atributos_demograficos_frontend`/`_firmograficos_frontend`.

    Title-case PT-BR no `nome` (troca "_" por espaço); o `valor` é preservado
    EXATAMENTE como veio das tags do briefing (sem capitalize/normalização —
    ex.: "R$ 10-50M" fica intacto). Só itens com ambos preenchidos. Lê a lista
    livre `dados[chave]` e descarta itens cujo `nome` normalizado colida com um
    rótulo fixo já renderizado na ficha."""
    if not isinstance(dados, dict):
        return None
    raw = dados.get(chave)
    if not isinstance(raw, list):
        return None
    return [
        {
            "nome": titlecase_ptbr(a["nome"].replace("_", " ")),
            "valor": str(a["valor"]),
        }
        for a in raw
        if isinstance(a, dict)
        and a.get("nome")
        and a.get("valor")
        and strip_diacritics(a["nome"]) not in fixos
    ] or None


def atributos_demograficos_frontend(dados: dict) -> list | None:
    """Pares {nome, valor} dos atributos demográficos customizados (lista livre
    `dados.atributos_demograficos`), deduplicando contra os campos demográficos
    fixos da ficha. Vazio → None."""
    return _atributos_customizados_frontend(dados, "atributos_demograficos", _DEMOGRAFICOS_FIXOS)


def atributos_firmograficos_frontend(dados: dict) -> list | None:
    """Pares {nome, valor} dos atributos firmográficos customizados (lista livre
    `dados.atributos_firmograficos`), deduplicando contra os campos B2B fixos da
    ficha. Vazio → None."""
    return _atributos_customizados_frontend(dados, "atributos_firmograficos", _FIRMOGRAFICOS_FIXOS)


def _lista_ou_texto(valor) -> str | None:
    """Campo que o gerador entrega ora como lista, ora como string.

    Lista → itens truthy unidos por "; ". String não-vazia → ela mesma. Qualquer
    outra coisa (inclusive número) → None.
    """
    if isinstance(valor, list):
        return "; ".join(str(v) for v in valor if v) or None
    if isinstance(valor, str) and valor:
        return valor
    return None


def _responsabilidades_texto(valor) -> str | None:
    """Idem, para `responsabilidades_profissionais`.

    ⚠️ NÃO é `_lista_ou_texto`: aqui o ramo não-lista devolve `valor or None`, sem
    exigir que seja `str`. Um número sobrevive neste campo e vira None no outro. A
    diferença é do código original e está coberta pelos goldens — unificar as duas
    mudaria o contrato de um dos dois.
    """
    if isinstance(valor, list):
        return "; ".join(str(r) for r in valor if r) or None
    return valor or None


def _timeline_contrato(narrativa_src: dict) -> list:
    """Timeline em camelCase. Itens que não são dict são descartados."""
    return [
        {
            "ano": ev.get("ano"),
            "eventoTipo": ev.get("evento_tipo", ""),
            "descricao": ev.get("descricao", ""),
            "impacto": ev.get("impacto_emocional"),
        }
        for ev in (narrativa_src.get("timeline", []) or [])
        if isinstance(ev, dict)
    ]


def _relacionamentos_contrato(narrativa_src: dict) -> list:
    """Relacionamentos importantes. Itens que não são dict são descartados."""
    return [
        {
            "nome": r.get("nome", ""),
            "relacao": r.get("relacao", ""),
            "dinamica": r.get("dinamica", ""),
        }
        for r in (narrativa_src.get("relacionamentos_importantes", []) or [])
        if isinstance(r, dict)
    ]


def _bloco_b2b(dados: dict, demo: dict, perfil_basico: dict) -> dict | None:
    """Bloco firmográfico — só quando a persona é B2B E tem ao menos um campo.

    ⚠️ A comparação é `.strip().upper()`: o `tipo_publico` chega em caixa variada
    ("b2b", "B2B", " B2B ") conforme a origem, e um gate case-sensitive aqui já
    apagou os firmográficos da exportação em PDF.
    """
    tipo_publico = (
        dados.get("tipo_publico")
        or perfil_basico.get("tipo_publico")
        or demo.get("tipo_publico")
    )
    if str(tipo_publico).strip().upper() != "B2B":
        return None

    candidato = {
        "caracteristicasEmpresa": demo.get("caracteristicas_empresa")
        or perfil_basico.get("caracteristicas_empresa"),
        "responsabilidadesProfissionais": _responsabilidades_texto(
            demo.get("responsabilidades_profissionais")
            or perfil_basico.get("responsabilidades_profissionais")
        ),
        "processoDecisao": demo.get("processo_decisao")
        or perfil_basico.get("processo_decisao"),
        "exposicaoRisco": demo.get("exposicao_risco")
        or perfil_basico.get("exposicao_risco"),
        "ambicaoEvolucao": demo.get("ambicao_evolucao")
        or perfil_basico.get("ambicao_evolucao"),
    }
    return candidato if any(candidato.values()) else None


def _bloco_comportamento(demo: dict, perfil_basico: dict, resumo_persona: dict) -> dict | None:
    """Ganhos/dores/necessidades + resumo. None quando os quatro estão vazios."""
    ganhos = demo.get("ganhos") or perfil_basico.get("ganhos") or []
    dores = demo.get("dores") or perfil_basico.get("dores") or []
    necessidades = demo.get("necessidades") or perfil_basico.get("necessidades") or []
    resumo = resumo_persona.get("resumo_comportamento")

    if not (ganhos or dores or necessidades or resumo):
        return None
    return {
        "resumo": resumo or "",
        "ganhos": ganhos if isinstance(ganhos, list) else [],
        "dores": dores if isinstance(dores, list) else [],
        "necessidades": necessidades if isinstance(necessidades, list) else [],
    }


def _bloco_psicologia(resumo_persona: dict, vuln_str: str | None) -> dict | None:
    """Tensão/objetivos/vulnerabilidades. None quando os três estão vazios."""
    tensao = resumo_persona.get("tensao_central")
    objetivos = resumo_persona.get("objetivos_motivacoes")
    if not (tensao or objetivos or vuln_str):
        return None
    return {
        "tensaoCentral": tensao,
        "objetivosMotivacoes": objetivos,
        "vulnerabilidadesMedos": vuln_str,
    }


def _badges(dados: dict) -> list | None:
    """Atributos comportamentais usados para gerar ESTA persona.

    A fonte tem shape {id, nome, valor}; o contrato expõe só `valor`. Vazio → None.
    """
    raw = dados.get("atributos_comportamentais")
    if not isinstance(raw, list):
        return None
    return [a["valor"] for a in raw if isinstance(a, dict) and a.get("valor")] or None


def _bloco_narrativa(narrativa_src: dict, resumo_persona: dict, dh_str: str | None) -> dict:
    contexto_cultural = narrativa_src.get("contexto_cultural", {}) or {}
    return {
        "resumo": resumo_persona.get("resumo_narrativo") or narrativa_src.get("resumo"),
        "expressaoComunicacao": resumo_persona.get("expressao_comunicacao"),
        "detalhesHumanizadores": dh_str,
        "statusAtual": narrativa_src.get("status_atual"),
        "timeline": _timeline_contrato(narrativa_src) or None,
        "relacionamentos": _relacionamentos_contrato(narrativa_src) or None,
        "geracao": contexto_cultural.get("geracao"),
        "referenciasCulturais": contexto_cultural.get("referencias") or None,
    }


def _bloco_personalidade(personalidade_src: dict, resumo_persona: dict) -> dict:
    ocean_src = personalidade_src.get("ocean_big_five", {}) or {}
    estilo_comm = personalidade_src.get("estilo_comunicacao", {}) or {}
    decisao = personalidade_src.get("tomada_decisao", {}) or {}
    return {
        "ocean": {
            traco: normalize_ocean(ocean_src.get(traco, 0.5))
            for traco in (
                "openness",
                "conscientiousness",
                "extraversion",
                "agreeableness",
                "neuroticism",
            )
        },
        "resumo": resumo_persona.get("resumo_personalidade"),
        "tomBase": estilo_comm.get("tom_base"),
        "estiloDecisao": decisao.get("estilo"),
        "toleranciaRisco": decisao.get("tolerancia_risco"),
        "racionalidade": decisao.get("racionalidade"),
        "comunicacao": estilo_comm.get("qualia") or None,
        "valoresSchwartz": personalidade_src.get("valores_schwartz") or None,
    }


def _bloco_axiomas(axiomas_src: dict) -> dict:
    return {
        "resumo": None,
        "visaoMundo": axiomas_src.get("declaracao_visao_mundo"),
        "valoresCentrais": axiomas_src.get("valores_centrais") or None,
        "antiValores": axiomas_src.get("anti_valores") or None,
        "principiosEticos": axiomas_src.get("principios_eticos") or None,
        "prioridadesVida": axiomas_src.get("prioridades_vida") or None,
    }


def _bloco_conhecimento(conhecimento_src: dict) -> dict:
    return {
        "pontos": [],
        "expertTopics": _topics_to_strings(conhecimento_src.get("expert_topics")),
        "intermediateTopics": _topics_to_strings(conhecimento_src.get("intermediate_topics")),
        "ignorantTopics": _topics_to_strings(conhecimento_src.get("ignorant_topics")),
        "velocidadeAprendizado": conhecimento_src.get("learning_velocity"),
        "conscienciaMarca": conhecimento_src.get("nivel_consciencia_marca"),
    }


def _bloco_identificacao(
    *,
    id_: str,
    nome: str,
    grupo: str,
    demo: dict,
    socio: dict,
    loc: dict,
    familia: dict,
    perfil_basico: dict,
    resumo_persona: dict,
    narrativa_src: dict,
) -> dict:
    """Campos de topo da ficha.

    Cada campo tem uma CADEIA DE FONTES com precedência própria — ora a demografia
    vem primeiro, ora o perfil básico (`profissao` e `cargo` invertem a ordem em
    relação a `idade` e `sexo`). A ordem é do código original e está congelada nos
    goldens; não "uniformize" sem trocar o contrato de fato.
    """
    return {
        "id": id_,
        "clusterId": grupo,
        "nome": nome or perfil_basico.get("nome_completo", ""),
        "idade": demo.get("idade") or perfil_basico.get("idade"),
        "sexo": demo.get("genero") or perfil_basico.get("genero", ""),
        "profissao": perfil_basico.get("profissao") or socio.get("ocupacao", ""),
        "cargo": perfil_basico.get("cargo") or socio.get("cargo", ""),
        "cidade": loc.get("cidade") or perfil_basico.get("cidade", ""),
        "bairro": loc.get("bairro") or perfil_basico.get("bairro", ""),
        "classe": socio.get("classe_social") or perfil_basico.get("classe_social", ""),
        "escolaridade": socio.get("escolaridade")
        or socio.get("nivel_educacional")
        or perfil_basico.get("escolaridade", ""),
        "estadoCivil": familia.get("estado_civil") or perfil_basico.get("estado_civil", ""),
        "filhos": familia.get("numero_filhos") or perfil_basico.get("numero_filhos") or 0,
        "idadeFilhos": None,
        "rendaFamiliar": socio.get("renda_familiar") or perfil_basico.get("renda_familiar", ""),
        "fraseAxioma": perfil_basico.get("frase_axioma"),
        "identity": resumo_persona.get("identity") or resumo_persona.get("identidade"),
        "resumo": resumo_persona.get("resumo_narrativo") or narrativa_src.get("resumo", ""),
        "resumoDemografico": resumo_persona.get("resumo_demografico"),
    }


def _fontes_da_ficha(dados: dict) -> dict:
    """Sub-dicionários de onde a ficha é montada, todos garantidamente dict.

    `identidade_completa.identity_core` é o formato v3; as chaves de primeiro nível
    (`demografia`, `narrativa`, …) são o formato achatado. A ficha aceita os dois, e
    o achatado vence quando ambos existem.
    """
    identity_core = dados.get("identidade_completa", {}).get("identity_core", {})

    demo = dados.get("demografia", identity_core.get("demographics", {}))
    if not isinstance(demo, dict):
        demo = {}

    return {
        "demo": demo,
        "socio": demo.get("socioeconomico", {}) or {},
        "loc": demo.get("localizacao", {}) or {},
        "familia": demo.get("contexto_familiar", {}) or {},
        "perfil_basico": dados.get("perfil_basico", {}) or {},
        "resumo_persona": dados.get("resumo_persona", {}) or {},
        "narrativa_src": dados.get("narrativa", identity_core.get("narrative_bio", {})) or {},
        "personalidade_src": dados.get("personalidade", identity_core.get("psychometrics", {})) or {},
        "axiomas_src": dados.get("axiomas", identity_core.get("axioms", {})) or {},
        "conhecimento_src": dados.get("conhecimento", identity_core.get("knowledge_domain", {})) or {},
    }


def perfil_detalhe(dados: dict, *, id_: str, nome: str, grupo: str) -> dict:
    """Monta o contrato PersonaDetalheResponse a partir do JSON `dados`.

    Acesso totalmente defensivo — `dados` vazio devolve um shape válido.
    """
    if not isinstance(dados, dict):
        dados = {}

    f = _fontes_da_ficha(dados)
    resumo_persona = f["resumo_persona"]

    vuln_str = _lista_ou_texto(resumo_persona.get("vulnerabilidades_medos"))
    dh_str = _lista_ou_texto(resumo_persona.get("detalhes_humanizadores"))
    resumo_consumo = resumo_persona.get("resumo_consumo")

    return {
        **_bloco_identificacao(
            id_=id_,
            nome=nome,
            grupo=grupo,
            demo=f["demo"],
            socio=f["socio"],
            loc=f["loc"],
            familia=f["familia"],
            perfil_basico=f["perfil_basico"],
            resumo_persona=resumo_persona,
            narrativa_src=f["narrativa_src"],
        ),
        "badges": _badges(dados),
        # Pares {nome, valor} p/ a seção "Dados comportamentais" da ficha — mesmo
        # helper reusado no resultado da entrevista (RespostasView da research).
        "atributosComportamentais": atributos_comportamentais_frontend(dados),
        "atributosDemograficos": atributos_demograficos_frontend(dados),
        "atributosFirmograficos": atributos_firmograficos_frontend(dados),
        "narrativa": _bloco_narrativa(f["narrativa_src"], resumo_persona, dh_str),
        "personalidade": _bloco_personalidade(f["personalidade_src"], resumo_persona),
        "axiomas": _bloco_axiomas(f["axiomas_src"]),
        "conhecimento": _bloco_conhecimento(f["conhecimento_src"]),
        "consumo": {"resumo": resumo_consumo} if resumo_consumo else None,
        "comportamento": _bloco_comportamento(f["demo"], f["perfil_basico"], resumo_persona),
        "psicologia": _bloco_psicologia(resumo_persona, vuln_str),
        "b2b": _bloco_b2b(dados, f["demo"], f["perfil_basico"]),
    }
