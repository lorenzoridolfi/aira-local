"""
gerador_personas.py — Geração de perfis básicos (Etapa 2 do pipeline de personas).

Portado de `apps/api-personas-sinteticas-quali/gerador_personas.py`
(`GeradorPersonas._gerar_perfis_basicos`, linhas ~595-728, e as dependências
`_validar_e_corrigir_perfis`/`_inferir_tipo_publico`) para uso pela lambda
`aira-persona-orchestration` via este layer de domínio.

Diferenças em relação ao original:
- Vira uma função de módulo (`gerar_perfis_basicos`) em vez de método de
  `GeradorPersonas`, recebendo `camada` (`CamadaPsicografica`) via keyword.
- Assinatura `(quantidade, atributos, contexto_produto, *, camada,
  perfil_grupo, resumo_grupo, nome_grupo)`: os três últimos (briefing na
  geração, BG-02/BG-04) espelham o `gerar_direto_sse` da api-personas.
- Não tem a atribuição de atributos demográficos/firmográficos CUSTOM do
  original (o fluxo assíncrono nunca teve).

⚠ O prompt da Fase 2 (`montar_prompt_perfis`) TEM de ser idêntico ao da API
para o mesmo input: o teste
`apps/api-personas-sinteticas-quali/tests/unit/test_briefing_na_geracao.py`
carrega este arquivo e compara system + user (BG-09).
"""

import json
from typing import Any, Dict, List, Optional, Tuple
import re
import unicodedata

from pydantic import BaseModel, Field

import coerencia_perfil


# Teto de tentativas de "top-up" quando a LLM devolve menos perfis que o solicitado.
PERSONA_TOPUP_MAX_TENTATIVAS = 3


class PersonaCountError(RuntimeError):
    """A geração não conseguiu produzir a quantidade exata de personas solicitada."""


# ─────────────────────────────────────────────────────────────────────────
# Subconjunto mínimo dos schemas Pydantic de `schemas_personas.py` (Etapa 2 —
# perfis individuais v3) necessário para o `response_model` do structured
# output desta etapa. NÃO é uma cópia do arquivo `schemas_personas.py`
# inteiro (fora do escopo desta task) — só as classes usadas por
# `ListaPersonasV3`, com os mesmos campos/descriptions do original para
# preservar fidelidade do prompt de structured output.
# ─────────────────────────────────────────────────────────────────────────
class DemografiaIndividualV3(BaseModel):
    nome_completo: str = Field(..., description="Nome completo fictício da persona.")
    idade: int = Field(..., description="Idade exata da persona.")
    genero: str = Field(..., description="Gênero da persona.")
    cidade: str = Field(..., description="Cidade de residência.")
    estado: str = Field(..., description="Estado (UF).")
    bairro: str = Field(..., description="Bairro onde a persona reside.")
    profissao: str = Field(..., description="Profissão ou área de atuação.")
    cargo: str = Field(..., description="Cargo específico.")
    escolaridade: str = Field(..., description="Nível de escolaridade.")
    classe_social: str = Field(..., description="Classe social (ex: B1, C2).")
    renda_familiar: str = Field(..., description="Valor exato da renda familiar.")
    estado_civil: str = Field(..., description="Estado civil.")
    tem_filhos: bool = Field(..., description="Se possui filhos.")
    numero_filhos: int = Field(..., description="Quantidade de filhos (0 se não tem).")


class NarrativaV3(BaseModel):
    frase_axioma: str = Field(..., description="Frase curta resumindo a filosofia de vida da persona.")
    descricao: str = Field(..., description="Texto narrando a relação da persona com o tema.")
    ganhos: List[str] = Field(..., description="3 ganhos esperados no contexto do tema.")
    dores: List[str] = Field(..., description="3 dores ou barreiras no contexto do tema.")
    necessidades: List[str] = Field(..., description="3 necessidades não atendidas no contexto do tema.")


class B2BPersonaV3(BaseModel):
    caracteristicas_empresa: str = Field(..., description="Características da empresa onde trabalha.")
    responsabilidades_profissionais: str = Field(..., description="Responsabilidades e deveres profissionais.")
    processo_decisao: str = Field(..., description="Processo de tomada de decisão na empresa.")
    exposicao_risco: str = Field(..., description="Predisposição para riscos controlados.")
    ambicao_evolucao: str = Field(..., description="Proatividade para desenvolvimento dos negócios.")


class AtributoPersonaV3(BaseModel):
    chave: str = Field(..., description="Nome do atributo em snake_case.")
    # Igual à API: o prompt (paritário) pede o rótulo acentuado do briefing.
    rotulo: Optional[str] = Field(None, description="Rótulo legível do atributo, com acentuação correta (repita o 'rotulo' do briefing do grupo).")
    valor: str = Field(..., description="Categoria específica atribuída a esta persona.")


class PersonaIndividualV3(BaseModel):
    demografia: DemografiaIndividualV3
    atributos_comportamentais: List[AtributoPersonaV3]
    narrativa: NarrativaV3
    b2b: B2BPersonaV3 = Field(..., description="Dados B2B. Preencher com 'N/A' se B2C.")


class ListaPersonasV3(BaseModel):
    personas: List[PersonaIndividualV3] = Field(
        ...,
        min_length=1,
        description=(
            "Lista de personas individuais. Gere EXATAMENTE a quantidade de personas "
            "solicitada no prompt — nem mais, nem menos."
        ),
    )


# ─────────────────────────────────────────────────────────────────────────
# Helpers de normalização / matching para validação de aderência aos atributos
# (cópia fiel de gerador_personas.py original — módulo, não classe)
# ─────────────────────────────────────────────────────────────────────────
def _strip_accents(s: str) -> str:
    if not isinstance(s, str):
        s = str(s or "")
    return "".join(c for c in unicodedata.normalize("NFD", s) if unicodedata.category(c) != "Mn")


def _norm(s: str) -> str:
    """lowercase + sem acentos + trim — base para comparações tolerantes."""
    return _strip_accents(s).lower().strip()


IDADE_MAXIMA = 120


def _parse_faixa_etaria(tag: str) -> Optional[Tuple[int, int]]:
    """'25 a 45 anos' / '25-45' / '18 a 30' -> (25,45). None se não parsear."""
    nums = re.findall(r"\d{1,3}", str(tag or ""))
    if len(nums) >= 2:
        a, b = int(nums[0]), int(nums[1])
        return (min(a, b), max(a, b))
    if len(nums) == 1:
        n = int(nums[0])
        # "80 anos ou mais" / "80+" / "acima de 80" é faixa aberta, não a idade exata:
        # lida como (80, 80), empurrava uma persona de 82 anos para 80.
        if re.search(r"ou mais|\+|acima|mais de", _norm(tag)):
            return (n, IDADE_MAXIMA)
        return (n, n)
    return None


def _classe_tokens(s: str) -> set:
    """Extrai tokens de classe social (A1, A2, B1, B2, C1, C2, D, E) de uma string."""
    up = _strip_accents(str(s or "")).upper()
    toks = set(re.findall(r"\b([ABC][12]|[DE])\b", up))
    if not toks:  # captura 'classe A', 'B', etc. sem número
        for letra in re.findall(r"\b([ABCDE])\b", up):
            toks.add(letra)
    return toks


def _nivel_escolaridade(s: str) -> Optional[str]:
    e = _norm(s)
    if any(p in e for p in ["pos", "mba", "mestrado", "doutorado", "especializ"]):
        return "pos"
    if any(p in e for p in ["superior", "graduac", "universit", "faculdade"]):
        return "superior"
    if any(p in e for p in ["medio", "tecnico"]):
        return "medio"
    if any(p in e for p in ["fundamental", "basico"]):
        return "fundamental"
    return None


def _nivel_civil(s: str) -> Optional[str]:
    e = _norm(s)
    if "solteir" in e: return "solteiro"
    if "casad" in e or "uniao" in e or "uniã" in e: return "casado"
    if "divorc" in e or "separad" in e: return "divorciado"
    if "viuv" in e: return "viuvo"
    return None


def _genero_norm(s: str) -> str:
    g = _norm(s)
    if any(p in g for p in ["masc", "homem", "menino"]): return "m"
    if any(p in g for p in ["femin", "mulher", "menina"]): return "f"
    if any(p in g for p in ["nao-bin", "nao bin", "nb", "neutr", "outro"]): return "nb"
    return g


def _atributos_com_tags(atributos: Optional[Dict[str, Any]]):
    """Percorre `categorias[].atributos[]` e emite `(cat_id, id, nome, tags)` —
    cópia de `_atributos_com_tags` da API (tags em branco descartadas; atributo
    sem tag não é emitido)."""
    if not isinstance(atributos, dict):
        return
    for cat in atributos.get("categorias") or []:
        cat_id = _norm(cat.get("id") or cat.get("nome") or "")
        for attr in cat.get("atributos") or []:
            aid = attr.get("id") or _norm(attr.get("nome") or "")
            tags = [t for t in (attr.get("tags") or []) if str(t).strip()]
            if tags:
                yield cat_id, aid, attr.get("nome") or aid, tags


# ─────────────────────────────────────────────────────────────────────────
# Porcentagens nas tags (BG-05) — cópia fiel do bloco equivalente da API
# (`gerador_personas.py` da api-personas): "60 a 69 anos (56%)" vira cota por
# maior resto; sem porcentagem em TODAS as tags, round-robin.
# ─────────────────────────────────────────────────────────────────────────
_RE_PORCENTAGEM = re.compile(r"\s*\(\s*(\d+(?:[.,]\d+)?)\s*%\s*\)\s*$")


def _separar_porcentagem(tag: Any) -> Tuple[Any, Optional[float]]:
    """'60 a 69 anos (56%)' → ('60 a 69 anos', 56.0). Sem '(NN%)' no fim, a tag
    volta INTACTA com porcentagem `None`."""
    m = _RE_PORCENTAGEM.search(str(tag if tag is not None else ""))
    if not m:
        return tag, None
    return str(tag)[: m.start()].strip(), float(m.group(1).replace(",", "."))


def _sem_porcentagem(tag: Any) -> Any:
    return _separar_porcentagem(tag)[0]


def _cotas_por_tag(tags: List[Any], quantidade: int) -> List[Tuple[Any, int]]:
    """Quantas personas cada valor (sem a porcentagem) deve receber: maior resto
    quando todas as tags têm porcentagem, divisão igual quando não."""
    separadas = [_separar_porcentagem(t) for t in tags]
    valores = [v for v, _ in separadas]
    pcts = [p for _, p in separadas]
    if quantidade <= 0 or not valores:
        return [(v, 0) for v in valores]
    if all(p is not None for p in pcts) and sum(pcts) > 0:
        soma = sum(pcts)
        brutas = [p / soma * quantidade for p in pcts]
        cotas = [int(b) for b in brutas]
        sobra = quantidade - sum(cotas)
        ordem = sorted(range(len(valores)), key=lambda k: (-(brutas[k] - cotas[k]), k))
        for k in ordem[:sobra]:
            cotas[k] += 1
    else:
        n = len(valores)
        cotas = [quantidade // n + (1 if k < quantidade % n else 0) for k in range(n)]
    return list(zip(valores, cotas))


def _tem_porcentagem(tags: List[Any]) -> bool:
    return bool(tags) and all(_separar_porcentagem(t)[1] is not None for t in tags)


class _TagsComCota(list):
    """Tags sem '(NN%)' + `distribuicao` (lista expandida das cotas) ou `None`."""

    distribuicao: Optional[List[Any]] = None


def _tags_para_correcao(tags: List[Any], quantidade: int) -> "_TagsComCota":
    limpas = _TagsComCota(_sem_porcentagem(t) for t in tags)
    if _tem_porcentagem(tags):
        limpas.distribuicao = [v for v, q in _cotas_por_tag(tags, quantidade) for _ in range(q)]
    return limpas


def _tag_da_vez(tags: List[Any], i: int) -> Any:
    """Valor da persona `i`: pela cota quando houver, senão round-robin."""
    dist = getattr(tags, "distribuicao", None)
    if dist:
        return dist[i % len(dist)]
    return tags[i % len(tags)]


def montar_bloco_distribuicao(atributos: Optional[Dict[str, Any]], quantidade: int) -> str:
    """Bloco "DISTRIBUIÇÃO-ALVO" do prompt da Fase 2 — só atributos com porcentagem."""
    if quantidade <= 0:
        return ""
    linhas = []
    for _cat, _aid, nome, tags in _atributos_com_tags(atributos):
        if len(tags) < 2 or not _tem_porcentagem(tags):
            continue
        partes = [f"{q}× {v}" for v, q in _cotas_por_tag(tags, quantidade) if q > 0]
        linhas.append(f"- {nome}: {', '.join(partes)}")
    if not linhas:
        return ""
    return (
        f"**DISTRIBUIÇÃO-ALVO ENTRE AS {quantidade} PERSONA(S)** (calculada a partir das "
        "porcentagens do JSON — siga exatamente e não escreva as porcentagens nos valores):\n"
        + "\n".join(linhas)
    )


def _texto(valor: Any) -> str:
    return str(valor).strip() if valor is not None else ""


SYSTEM_PROMPT_PERFIS = (
    "Você é um Arquiteto de Dados e Estrategista de Personas Sênior. Sua especialidade é a "
    "\"Sintetização Estatística de Audiências\": o processo de transformar distribuições "
    "demográficas e comportamentais em listas de indivíduos únicos, consistentes e representativos. "
    "Você não apenas cria nomes, você distribui variáveis de forma sistemática para que o conjunto "
    "final de dados seja um espelho fiel da população definida no JSON de entrada."
)


def montar_prompt_perfis(
    atributos: Optional[Dict[str, Any]],
    quantidade: int,
    tipo_publico: str,
    *,
    perfil_grupo: Optional[str] = None,
    resumo_grupo: Optional[str] = None,
    contexto_produto: Optional[str] = None,
) -> Tuple[str, str]:
    """Prompt (system, user) da Fase 2 — cópia fiel de `montar_prompt_perfis` da
    API. Blocos de briefing/resumo/contexto só com valor; distribuição-alvo só
    com porcentagens. ⚠ Paridade testada (BG-09): mudou lá, mude aqui."""
    v3_briefing = (atributos or {}).get("_v3_briefing")
    json_grupo = json.dumps(v3_briefing or atributos, ensure_ascii=False, indent=2)

    perfil_str = _texto(perfil_grupo)
    resumo_str = _texto(resumo_grupo)
    contexto_str = _texto(contexto_produto)

    blocos = []
    if perfil_str:
        blocos.append(f"**PERFIL DAS PERSONAS (briefing do grupo):**\n{perfil_str}")
    if resumo_str:
        blocos.append(f"**RESUMO DO GRUPO:**\n{resumo_str}")
    if contexto_str:
        blocos.append(f"**CONTEXTO DO PRODUTO/SERVIÇO:**\n{contexto_str}")
    if perfil_str or resumo_str:
        blocos.append(
            "**COMO USAR O BRIEFING:** Os atributos do JSON de DADOS DE ENTRADA são regra: em caso "
            "de conflito entre o briefing e os atributos, valem os atributos. Use o briefing para "
            "tornar a demografia, os ganhos, as dores, as necessidades e a descrição específicos "
            "deste público, e para seguir as contagens e proporções que ele indicar quando o JSON "
            "não as definir."
        )
    distribuicao = montar_bloco_distribuicao(atributos, quantidade)
    if distribuicao:
        blocos.append(distribuicao)
    contexto_extra = "".join(f"\n\n{b}" for b in blocos)

    frase_contexto = (
        " Utilize o Contexto do Produto/Serviço apenas como contexto de fundo." if contexto_str else ""
    )

    user = f"""Sua tarefa é criar uma lista de perfis individuais que, somados, representem fielmente as proporções e comportamentos descritos no JSON abaixo.

**DADOS DE ENTRADA:**
{json_grupo}

**QUANTIDADE DE PERSONAS A GERAR:** {quantidade}

**TIPO DE PÚBLICO:** {tipo_publico}{contexto_extra}

**DIRETRIZES DE EXECUÇÃO:**
1. **Fidelidade Estatística:** Você deve calcular e aplicar rigorosamente as porcentagens indicadas no JSON para a quantidade total de personas. Se o JSON indica 80% de um gênero ou 40% de uma escolaridade, a lista final deve refletir exatamente esses números.
2. **Consistência Socioeconômica:** Cruze as informações de forma lógica. A profissão, o cargo, a renda e a localização (bairros/regiões) devem ser compatíveis com a classe social e a escolaridade atribuídas a cada persona, respeitando a realidade da geografia indicada no JSON.
3. **Mapeamento Comportamental:** Para cada persona, o campo atributos_comportamentais deve ser uma lista de objetos com "chave" (nome do atributo em snake_case, ASCII sem acento), "rotulo" (repita o rótulo legível e acentuado definido no briefing do grupo para esse atributo) e "valor" (categoria específica atribuída a esta persona, exatamente como no briefing, com acentuação correta do português). Use os atributos definidos no briefing do grupo e atribua um valor concreto por persona.
4. **Campo Descrição:** A `descricao` (1 a 2 frases) deve resumir o perfil a partir dos atributos e características demográficas.{frase_contexto}
5. **Axioma:** A `frase_axioma` deve ser uma frase curta que sintetize o valor central ou a visão de mundo daquela persona de forma mais ampla.

**REGRAS CRÍTICAS:**
- **GERE EXATAMENTE {quantidade} PERSONA(S)** — nem mais, nem menos.
- **NÃO** altere a geografia definida no JSON.
- Garanta que a diversidade de nomes e perfis reflita as diretrizes de DEI.
- Gere sempre nomes seguindo o padrão de Nome + Sobrenome sem adicionais.
- Distribuição de Normalidade: Baseie 80% das personas no 'meio da curva de sino'. Reserve os perfis extremos para no máximo 20% da amostra.
- Perfis B2B devem incluir as informações exclusivas adicionais. Se for B2C, preencha os campos b2b com "N/A".
- NUNCA inclua as porcentagens nos valores das personas, use-as apenas como base de cálculo interna."""

    return SYSTEM_PROMPT_PERFIS, user


# ─────────────────────────────────────────────────────────────────────────
# Indexação dos atributos definidos (separação demográfico/comportamental)
# (cópia fiel de GeradorPersonas._indexar_atributos, sem `self`)
# ─────────────────────────────────────────────────────────────────────────
def _indexar_atributos(atributos: Optional[Dict[str, Any]]) -> Tuple[Dict[str, List[str]], List[Dict[str, Any]]]:
    """
    Retorna:
      demo  = { id_atributo: [tags] }  (categoria 'demograficos')
      comp  = [ {id, nome, tags} ]     (categoria 'comportamentais'/'contextuais')
    """
    demo: Dict[str, List[str]] = {}
    comp: List[Dict[str, Any]] = []
    if not isinstance(atributos, dict):
        return demo, comp
    for cat in atributos.get("categorias") or []:
        cat_id = _norm(cat.get("id") or cat.get("nome") or "")
        for attr in cat.get("atributos") or []:
            aid = attr.get("id") or _norm(attr.get("nome") or "")
            tags = [t for t in (attr.get("tags") or []) if str(t).strip()]
            if not tags:
                continue
            if "demograf" in cat_id:
                demo[aid] = tags
            else:
                comp.append({"id": aid, "nome": attr.get("nome") or aid, "tags": tags})
    return demo, comp


# IDs de atributos demográficos que só existem no bloco B2B
_IDS_DEMOGRAFICOS_B2B = {"setor_atividade", "porte_empresa", "autoridade_decisao", "kpis_profissionais"}


def _inferir_tipo_publico(atributos: Optional[Dict[str, Any]]) -> str:
    """
    Retorna 'B2B' se os atributos demográficos contiverem campos exclusivos
    de B2B (setor de atividade, porte, autoridade de decisão, KPIs). Caso
    contrário, 'B2C'. Também olha campos B2B de topo do briefing.
    """
    if not isinstance(atributos, dict):
        return "B2C"
    for k in ("setor_atividade", "porte_empresa", "cargos", "autoridade_decisao"):
        v = atributos.get(k)
        if isinstance(v, list) and v:
            return "B2B"
    demo, _ = _indexar_atributos(atributos)
    if any(aid in _IDS_DEMOGRAFICOS_B2B for aid in demo):
        return "B2B"
    return "B2C"


# ─────────────────────────────────────────────────────────────────────────
# Validação e correção determinística da aderência aos atributos
# (cópia fiel de GeradorPersonas._validar_e_corrigir_perfis, sem `self`)
# ─────────────────────────────────────────────────────────────────────────
def _validar_e_corrigir_perfis(
    perfis: List[Dict[str, Any]],
    atributos: Optional[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """
    Garante que cada perfil respeite os atributos demográficos e comportamentais
    definidos. Campos categóricos que violarem são CORRIGIDOS deterministicamente
    pela cota das porcentagens (`_tag_da_vez`), ou round-robin entre as tags
    quando não há porcentagem. Idade é feita clamp à faixa. O "(NN%)" nunca vai
    ao perfil: as tags chegam à correção já sem ele.

    Resolve também o mismatch de nomes:
      ocupacao -> profissao | faixa_etaria -> idade | localizacao -> cidade+estado
    """
    demo, comp = _indexar_atributos(atributos)
    if not demo and not comp:
        return perfis

    # Tags sem "(NN%)" e com a distribuição das cotas para len(perfis) (BG-05).
    n = len(perfis)
    demo = {aid: _tags_para_correcao(tags, n) for aid, tags in demo.items()}
    comp = [{**c, "tags": _tags_para_correcao(c["tags"], n)} for c in comp]

    relatorio: List[str] = []
    # Cidades/bairros que os perfis já aderentes ocupam: a troca evita repeti-los.
    uso = coerencia_perfil.UsoLocal.dos_perfis(perfis, demo.get("localizacao") or [])

    for i, p in enumerate(perfis):
        nome = p.get("nome_completo", f"Persona {i+1}")

        # ── GÊNERO ────────────────────────────────────────────────
        if "genero" in demo:
            tags = demo["genero"]
            alvos = {_genero_norm(t) for t in tags}
            if _genero_norm(p.get("genero", "")) not in alvos:
                escolhida = _tag_da_vez(tags, i)
                relatorio.append(f"{nome}: genero '{p.get('genero')}' → '{escolhida}'")
                p["genero"] = escolhida

        # ── CLASSE SOCIAL ─────────────────────────────────────────
        if "classe_social" in demo:
            tags = demo["classe_social"]
            alvo_tokens = set().union(*[_classe_tokens(t) for t in tags]) if tags else set()
            perfil_tokens = _classe_tokens(p.get("classe_social", ""))
            if alvo_tokens and not (perfil_tokens & alvo_tokens):
                escolhida = _tag_da_vez(tags, i)
                relatorio.append(f"{nome}: classe '{p.get('classe_social')}' → '{escolhida}'")
                p["classe_social"] = escolhida

        # ── IDADE (faixa_etaria) — clamp ──────────────────────────
        if "faixa_etaria" in demo:
            tags = demo["faixa_etaria"]
            faixas = [_parse_faixa_etaria(t) for t in tags]
            faixas = [f for f in faixas if f]
            if faixas:
                try:
                    idade = int(p.get("idade") or 0)
                except (ValueError, TypeError):
                    idade = 0
                dentro = any(lo <= idade <= hi for lo, hi in faixas)
                if not dentro:
                    # Com cota, a faixa da vez; sem cota, round-robin.
                    alvo = _parse_faixa_etaria(_tag_da_vez(tags, i)) if tags.distribuicao else None
                    lo, hi = alvo or faixas[i % len(faixas)]
                    nova = max(lo, min(hi, idade)) if idade else (lo + hi) // 2
                    if not (lo <= nova <= hi):
                        nova = (lo + hi) // 2
                    relatorio.append(f"{nome}: idade {idade} → {nova} (faixa {lo}-{hi})")
                    p["idade"] = nova

        # ── ESCOLARIDADE ──────────────────────────────────────────
        if "escolaridade" in demo:
            tags = demo["escolaridade"]
            niveis_alvo = {_nivel_escolaridade(t) for t in tags} - {None}
            if niveis_alvo and _nivel_escolaridade(p.get("escolaridade", "")) not in niveis_alvo:
                escolhida = _tag_da_vez(tags, i)
                relatorio.append(f"{nome}: escolaridade '{p.get('escolaridade')}' → '{escolhida}'")
                p["escolaridade"] = escolhida

        # ── ESTADO CIVIL ──────────────────────────────────────────
        if "estado_civil" in demo:
            tags = demo["estado_civil"]
            niveis_alvo = {_nivel_civil(t) for t in tags} - {None}
            if niveis_alvo and _nivel_civil(p.get("estado_civil", "")) not in niveis_alvo:
                escolhida = _tag_da_vez(tags, i)
                relatorio.append(f"{nome}: estado_civil '{p.get('estado_civil')}' → '{escolhida}'")
                p["estado_civil"] = escolhida

        # ── LOCALIZAÇÃO — cidade + UF + bairro juntos (CL-02..04) ──
        if "localizacao" in demo:
            coerencia_perfil.corrigir_localizacao(
                p, i, demo["localizacao"], demo.get("bairros") or (), uso, relatorio, nome
            )

        # ── OCUPAÇÃO (atributo) -> PROFISSÃO (campo), coerente com o cargo (CL-05..08)
        if "ocupacao" in demo:
            feminino = _genero_norm(p.get("genero", "")) == "f"
            coerencia_perfil.corrigir_ocupacao(p, i, demo["ocupacao"], feminino, relatorio, nome)

        # ── B2B: setor / porte / autoridade / cargo ───────────────
        for campo in ("setor_atividade", "porte_empresa", "autoridade_decisao", "cargo"):
            if campo in demo and campo in p:
                coerencia_perfil.corrigir_por_substring(p, i, demo[campo], campo, relatorio, nome)

        # ── COMPORTAMENTAIS — garante 1 tag escolhida por atributo ─
        if comp:
            escolhidos = {(_norm(a.get("id")) if isinstance(a, dict) else ""): a
                          for a in (p.get("atributos_comportamentais") or [])
                          if isinstance(a, dict)}
            novos = []
            for c in comp:
                cid = _norm(c["id"])
                tags = c["tags"]
                atual = escolhidos.get(cid)
                valor_atual = _norm(_sem_porcentagem(atual.get("valor", ""))) if isinstance(atual, dict) else ""
                tags_norm = {_norm(t) for t in tags}
                if valor_atual and valor_atual in tags_norm:
                    # valido — mantém o valor original (com casing das tags)
                    valor_final = next((t for t in tags if _norm(t) == valor_atual), _tag_da_vez(tags, i))
                else:
                    # ausente ou inválido — força (distribuído)
                    valor_final = _tag_da_vez(tags, i)
                    if valor_atual:
                        relatorio.append(f"{nome}: comport '{c['nome']}' '{atual.get('valor')}' → '{valor_final}'")
                    else:
                        relatorio.append(f"{nome}: comport '{c['nome']}' (ausente) → '{valor_final}'")
                novos.append({"id": c["id"], "nome": c["nome"], "valor": valor_final})
            p["atributos_comportamentais"] = novos

    if relatorio:
        print(f"  🔧 Validação de aderência: {len(relatorio)} correção(ões) aplicada(s):")
        for r in relatorio[:30]:
            print(f"     • {r}")
    else:
        print("  ✅ Validação de aderência: todos os perfis já respeitavam os atributos.")
    return perfis


# ==================================================================
# ETAPA 2 — PERFIS DEMOGRÁFICOS
# ==================================================================
def gerar_perfis_basicos(
    quantidade: int,
    atributos: Optional[Dict[str, Any]],
    contexto_produto: Optional[str],
    *,
    camada,
    perfil_grupo: Optional[str] = None,
    resumo_grupo: Optional[str] = None,
    nome_grupo: Optional[str] = None,
) -> List[Dict[str, Any]]:
    """
    Etapa 2 — Gera N perfis demográficos completos usando prompt v3.

    Cópia fiel de `GeradorPersonas._gerar_perfis_basicos` da api-personas,
    incluindo o mecanismo de "top-up" (até `PERSONA_TOPUP_MAX_TENTATIVAS`
    tentativas) quando a LLM devolve menos perfis que o solicitado, e o
    `PersonaCountError` se a contagem exata não for atingida.

    Args:
        quantidade: número de perfis a gerar.
        atributos: briefing (Etapa 1) — dict com `categorias`/`tipo_publico`/
            opcionalmente `_v3_briefing` (raw do briefing v3).
        contexto_produto: contexto de produto/serviço — no prompt e carimbado.
        camada: instância de `CamadaPsicografica` (`_llm_structured`).
        perfil_grupo: briefing do grupo (`instrucoes` do job) — no prompt e carimbado.
        resumo_grupo: resumo da Fase 1 — no prompt e carimbado.
        nome_grupo: nome do grupo — só carimbado.
    """
    tipo_publico = (atributos or {}).get("tipo_publico")
    if not tipo_publico or str(tipo_publico).upper() not in ("B2C", "B2B"):
        tipo_publico = _inferir_tipo_publico(atributos)
    tipo_publico = str(tipo_publico).upper()
    if isinstance(atributos, dict):
        atributos["tipo_publico"] = tipo_publico
    is_b2b = tipo_publico == "B2B"
    print(f"  🏷️ gerar_perfis_basicos: tipo_publico = {tipo_publico} (B2B={is_b2b})")

    def _gerar_lote(qtd_lote: int, retries: int = 1) -> List[Dict[str, Any]]:
        """Uma chamada LLM que pede `qtd_lote` perfis e devolve a lista achatada (ou [] em falha)."""
        system, user = montar_prompt_perfis(
            atributos,
            qtd_lote,
            tipo_publico,
            perfil_grupo=perfil_grupo,
            resumo_grupo=resumo_grupo,
            contexto_produto=contexto_produto,
        )

        try:
            resultado = camada._llm_structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=ListaPersonasV3,
                temperature=0.5,
            )
        except Exception as e:
            if retries == 3:
                print(f"⚠️ Perfis demográficos fallback: {e}")
                return []
            # `return` necessário (mesmo fix da API): sem ele o lote da nova
            # tentativa era descartado e `resultado` ficava sem valor abaixo.
            return _gerar_lote(qtd_lote, retries + 1)

        # Convert PersonaIndividualV3 → flat dict (legacy format)
        lote: List[Dict[str, Any]] = []
        for p in resultado.personas:
            d = p.demografia.model_dump()
            d["frase_axioma"] = p.narrativa.frase_axioma
            d["descricao"] = p.narrativa.descricao
            d["ganhos"] = p.narrativa.ganhos
            d["dores"] = p.narrativa.dores
            d["necessidades"] = p.narrativa.necessidades
            d["atributos_comportamentais"] = [
                # `rotulo` acentuado quando presente; fallback p/ derivar da chave.
                {"id": a.chave, "nome": a.rotulo or a.chave.replace("_", " ").title(), "valor": a.valor}
                for a in p.atributos_comportamentais
            ]
            d["tipo_publico"] = tipo_publico
            # B2B fields
            if is_b2b:
                d.update(p.b2b.model_dump())
            lote.append(d)
        return lote

    # ── Reconciliação de contagem ─────────────────────────────────────
    # A LLM pode devolver menos (token limit/comportamento) ou mais perfis
    # que o solicitado. Truncamos o excesso e fazemos "top-up" das faltantes
    # até atingir `quantidade` ou esgotar o teto de tentativas (erro explícito).
    perfis = _gerar_lote(quantidade)
    tentativas = 0
    while len(perfis) < quantidade and tentativas < PERSONA_TOPUP_MAX_TENTATIVAS:
        tentativas += 1
        faltam = quantidade - len(perfis)
        print(f"  🔁 Top-up de perfis: {len(perfis)}/{quantidade} — pedindo +{faltam} "
              f"(tentativa {tentativas}/{PERSONA_TOPUP_MAX_TENTATIVAS})")
        perfis.extend(_gerar_lote(faltam))

    if len(perfis) > quantidade:
        print(f"  ✂️ Truncando perfis: {len(perfis)} → {quantidade}")
        perfis = perfis[:quantidade]

    if len(perfis) < quantidade:
        raise PersonaCountError(
            f"Não foi possível gerar a quantidade solicitada de personas: "
            f"obtidas {len(perfis)} de {quantidade} após {PERSONA_TOPUP_MAX_TENTATIVAS} tentativas."
        )

    # Validação e correção determinística
    perfis = _validar_e_corrigir_perfis(perfis, atributos)

    # Carimba o contexto do grupo (só o que tem valor), como `_agregar_metadata`
    # da API: a Fase 3 serializa o perfil inteiro no prompt (BG-04).
    extras = {
        "contexto_produto_servico": contexto_produto,
        "perfil_grupo": perfil_grupo,
        "resumo_grupo": resumo_grupo,
        "nome_grupo": nome_grupo,
        "atributos_definidos": atributos,
    }
    presentes = {k: v for k, v in extras.items() if v}
    for p in perfis:
        p.update(presentes)

    return perfis
