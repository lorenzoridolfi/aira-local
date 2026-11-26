import json
import re
import unicodedata
import uuid
from typing import Dict, Iterator, List, Any, Optional, Tuple
from datetime import datetime

from personas_sinteticas_quali.application.geracao import coerencia_perfil
from personas_sinteticas_quali.application.geracao.camada_psicografica import CamadaPsicografica
from personas_sinteticas_quali.application.geracao.schemas_v3 import (
    BriefingB2C,
    BriefingB2B,
    PerfilDemograficoB2C,
    PerfilDemograficoB2B,
    PersonaSchemaV3,
    ListaPersonasV3,
)
from pydantic import BaseModel


# Teto de tentativas de "top-up" quando a LLM devolve menos perfis que o solicitado.
PERSONA_TOPUP_MAX_TENTATIVAS = 3

# Teto de tentativas de UMA chamada de lote que falha (erro de rede/parse do LLM).
# Distinto do top-up acima: aqui a chamada não completou; lá ela completou com
# perfis a menos.
PERFIL_LOTE_MAX_RETRIES = 3


class PersonaCountError(RuntimeError):
    """A geração não conseguiu produzir a quantidade exata de personas solicitada."""


# ─────────────────────────────────────────────────────────────────────────
# Wrappers para listas (structured output não aceita root list diretamente)
# ─────────────────────────────────────────────────────────────────────────
class _ListaPerfisB2C(BaseModel):
    perfis: List[PerfilDemograficoB2C]


class _ListaPerfisB2B(BaseModel):
    perfis: List[PerfilDemograficoB2B]


# ─────────────────────────────────────────────────────────────────────────
# Helpers de normalização / matching para validação de aderência aos atributos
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


def _atributos_com_tags(
    atributos: Optional[Dict[str, Any]],
) -> Iterator[Tuple[str, str, str, List[str]]]:
    """Percorre `categorias[].atributos[]` e emite `(cat_id, id, nome, tags)`.

    Normaliza no caminho, do jeito que `_indexar_atributos` e
    `_extrair_atributos_customizados` faziam cada um por conta própria — as duas
    tinham a mesma iteração de quatro níveis, e divergir uma delas por engano
    passaria despercebido:

      - `cat_id` sai de `id` OU `nome` da categoria, normalizado por `_norm`;
      - `id` do atributo sai de `id` OU do `nome` normalizado;
      - tags em branco são descartadas, e atributo sem tag NÃO é emitido.

    Entrada que não é dict não emite nada.
    """
    if not isinstance(atributos, dict):
        return
    for cat in atributos.get("categorias") or []:
        cat_id = _norm(cat.get("id") or cat.get("nome") or "")
        for attr in cat.get("atributos") or []:
            aid = attr.get("id") or _norm(attr.get("nome") or "")
            tags = [t for t in (attr.get("tags") or []) if str(t).strip()]
            if tags:
                yield cat_id, aid, attr.get("nome") or aid, tags


def _genero_norm(s: str) -> str:
    g = _norm(s)
    if any(p in g for p in ["masc", "homem", "menino"]): return "m"
    if any(p in g for p in ["femin", "mulher", "menina"]): return "f"
    if any(p in g for p in ["nao-bin", "nao bin", "nb", "neutr", "outro"]): return "nb"
    return g


# ─────────────────────────────────────────────────────────────────────────
# Porcentagens nas tags (BG-05)
#
# A Fase 1 devolve valores como "60 a 69 anos (56%)". A porcentagem é base de
# cálculo, nunca valor de persona: vira COTA por maior resto para a quantidade
# pedida (56/31/13 com 3 personas → 2/1/0). Sem porcentagem em TODAS as tags do
# atributo, vale o round-robin de sempre.
#
# ⚠ Espelhado em apps/microservices/layers/aira-persona-domain-layer/python/
# gerador_personas.py — o teste de paridade compara o prompt das duas versões.
# ─────────────────────────────────────────────────────────────────────────
_RE_PORCENTAGEM = re.compile(r"\s*\(\s*(\d+(?:[.,]\d+)?)\s*%\s*\)\s*$")


def _separar_porcentagem(tag: Any) -> Tuple[Any, Optional[float]]:
    """'60 a 69 anos (56%)' → ('60 a 69 anos', 56.0). Sem '(NN%)' no fim, a tag
    volta INTACTA (nem `strip`) com porcentagem `None`."""
    m = _RE_PORCENTAGEM.search(str(tag if tag is not None else ""))
    if not m:
        return tag, None
    return str(tag)[: m.start()].strip(), float(m.group(1).replace(",", "."))


def _sem_porcentagem(tag: Any) -> Any:
    return _separar_porcentagem(tag)[0]


def _cotas_por_tag(tags: List[Any], quantidade: int) -> List[Tuple[Any, int]]:
    """Quantas personas cada valor (já sem a porcentagem) deve receber.

    Todas as tags com porcentagem → maior resto (método de Hamilton) sobre as
    porcentagens normalizadas pela soma; desempate pela ordem das tags. Caso
    contrário → divisão igual, na mesma conta do round-robin `i % len(tags)`.
    """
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
    """True só quando TODAS as tags trazem '(NN%)' — porcentagem parcial não vale."""
    return bool(tags) and all(_separar_porcentagem(t)[1] is not None for t in tags)


class _TagsComCota(list):
    """Tags de um atributo já sem '(NN%)', mais a distribuição por persona.

    `distribuicao` é a lista expandida das cotas (persona i → posição i) quando
    as tags têm porcentagem; `None` quando não têm (vale `i % len(tags)`).
    """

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
    """Bloco "DISTRIBUIÇÃO-ALVO" do prompt da Fase 2 (BG-05).

    Só entram atributos com porcentagem em todas as tags (os demais ficam a
    critério da LLM, como antes). Valores sem a porcentagem; cota 0 é omitida.
    """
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
    """Prompt (system, user) da Fase 2 — função pura, sem LLM.

    Os blocos de briefing/resumo/contexto só entram quando têm valor (BG-03); a
    distribuição-alvo, só quando há porcentagens (BG-05).

    ⚠ A layer da lambda tem a mesma função; o teste de paridade exige o MESMO
    texto para o mesmo input (BG-09). Mudou aqui, mude lá.
    """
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


class GeradorPersonas:
    """
    Gera personas sintéticas em 2 fases:
      Fase 1 — Briefing (etapa 1):     `_gerar_atributos`
      Fase 2 — Perfis demográficos (etapa 2):     `_gerar_perfis_basicos`
    As fases seguintes (narrativa, personalidade, …, resumo) são chamadas em
    services/persona._construir_dados_persona via CamadaPsicografica.
    """

    def __init__(self, camada: CamadaPsicografica):
        self.camada = camada

    # ------------------------------------------------------------------
    # Atributos canônicos — usados para validar/normalizar o output do LLM
    # ------------------------------------------------------------------
    DEMOGRAFICOS_COMUNS = [
        ("faixa_etaria", "Idade Mínima/Máxima"),
        ("genero", "Gênero"),
        ("localizacao", "Localização"),
    ]
    DEMOGRAFICOS_B2C = [
        ("ocupacao", "Ocupação"),
        ("escolaridade", "Escolaridade"),
        ("estado_civil", "Estado Civil"),
        ("classe_social", "Classe Social"),
    ]
    DEMOGRAFICOS_B2B = [
        ("setor_atividade", "Setor de Atividade"),
        ("porte_empresa", "Porte da Empresa"),
        ("cargo", "Cargo"),
        ("autoridade_decisao", "Autoridade de Decisão"),
        ("kpis_profissionais", "KPIs Profissionais"),
    ]

    DEFAULTS_DEMOGRAFICOS = {
        "faixa_etaria":       ["18 a 65 anos"],
        "genero":             ["Masculino", "Feminino"],
        "localizacao":        ["Brasil"],
        "ocupacao":           ["Profissional liberal", "Autônomo"],
        "escolaridade":       ["Ensino Médio", "Superior Completo"],
        "estado_civil":       ["Solteiro", "Casado"],
        "classe_social":      ["B1", "B2", "C1"],
        "setor_atividade":    ["Serviços", "Comércio"],
        "porte_empresa":      ["Pequena", "Média"],
        "cargo":              ["Analista", "Gerente"],
        "autoridade_decisao": ["Decisor", "Influenciador"],
        "kpis_profissionais": ["Eficiência operacional", "Redução de custo"],
    }
    MAX_COMPORTAMENTAIS = 5

    # BG-06 — demográficos da Fase 1 que só ORIENTAM a LLM da Fase 2: entram como
    # chips quando vieram preenchidos, sem default e sem correção determinística
    # (a faixa "R$ 8,1 mil a R$ 15 mil" nunca vira o `renda_familiar` da persona).
    DEMOGRAFICOS_INFORMATIVOS = [
        ("renda_familiar", "Renda Familiar"),
        ("presenca_de_filhos", "Presença de Filhos"),
        ("geracoes", "Gerações"),
        ("regioes", "Regiões"),
        ("bairros", "Bairros"),
    ]

    def _esperados_demograficos(self, tipo_publico: str) -> List[Tuple[str, str]]:
        """Atributos demográficos que a ficha DEVE ter, conforme o tipo de público."""
        especificos = self.DEMOGRAFICOS_B2B if tipo_publico == "B2B" else self.DEMOGRAFICOS_B2C
        return list(self.DEMOGRAFICOS_COMUNS) + list(especificos)

    def _demograficos_completos(
        self, atributos_cat: Optional[List[Dict[str, Any]]], esperados: List[Tuple[str, str]]
    ) -> List[Dict[str, Any]]:
        """Ficha demográfica com TODOS os esperados presentes, na ordem canônica.

        O que o LLM não trouxe (ou trouxe sem tag) recebe o default de
        `DEFAULTS_DEMOGRAFICOS`, ou "—" se nem default houver. Depois deles vêm os
        `DEMOGRAFICOS_INFORMATIVOS` que tiverem tag (sem default). Qualquer outro
        atributo é DESCARTADO — a ficha é fechada por tipo de público.
        """
        existentes = {a.get("id"): a for a in (atributos_cat or [])}
        normalizados = []
        for id_, nome in esperados:
            existente = existentes.get(id_)
            tags = (existente.get("tags") or []) if existente else []
            if not tags:
                tags = list(self.DEFAULTS_DEMOGRAFICOS.get(id_, ["—"]))
            normalizados.append({"id": id_, "nome": nome, "tags": tags})
        for id_, nome in self.DEMOGRAFICOS_INFORMATIVOS:
            existente = existentes.get(id_)
            tags = [t for t in ((existente or {}).get("tags") or []) if str(t).strip()]
            if tags:
                normalizados.append({"id": id_, "nome": existente.get("nome") or nome, "tags": tags})
        return normalizados

    def _limitar_atributos_livres(
        self, atributos_cat: Optional[List[Dict[str, Any]]]
    ) -> List[Dict[str, Any]]:
        """Corta em MAX_COMPORTAMENTAIS e garante ao menos uma tag em cada.

        Ao contrário da ficha demográfica, aqui os ids são livres (vêm do briefing),
        então não há lista canônica — só teto e preenchimento de vazio.
        """
        attrs = (atributos_cat or [])[: self.MAX_COMPORTAMENTAIS]
        for attr in attrs:
            if not attr.get("tags"):
                attr["tags"] = ["—"]
        return attrs

    def _normalizar_demograficos(self, atributos: Dict[str, Any], tipo_publico: str) -> Dict[str, Any]:
        """Completa a ficha demográfica e limita as categorias livres, in place.

        ⚠️ MUTA `atributos` e o devolve — é assim que os chamadores usam.
        """
        if not isinstance(atributos, dict):
            return atributos

        esperados = self._esperados_demograficos(tipo_publico)

        for cat in atributos.get("categorias") or []:
            cat_id = (cat.get("id") or "").lower()
            if cat_id == "demograficos":
                cat["atributos"] = self._demograficos_completos(cat.get("atributos"), esperados)
            elif cat_id in ("comportamentais", "contextuais"):
                cat["atributos"] = self._limitar_atributos_livres(cat.get("atributos"))

        atributos["tipo_publico"] = tipo_publico
        return atributos

    # ==================================================================
    # ETAPA 1 — BRIEFING
    # ==================================================================
    async def _gerar_atributos(
        self,
        instrucoes: str,
        quantidade: int,
        tipo_publico: Optional[str] = None,
        nome_grupo: Optional[str] = None,
        perfil_personas: Optional[str] = None,
        contexto_produto: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Etapa 1 — Briefing v3. Gera estrutura demográfica + comportamental do grupo.
        """
        if tipo_publico and tipo_publico.upper() in {"B2C", "B2B"}:
            tipo_publico = tipo_publico.upper()
            b2b_b2c_str = tipo_publico
        else:
            tipo_publico = None
            b2b_b2c_str = (
                "Decida internamente entre B2C (consumidor final) ou B2B (profissional agindo em nome de uma empresa) "
                "com base no perfil descrito. Em caso de ambiguidade, escolha B2C."
            )

        grupo_nome = nome_grupo or "Grupo de Personas"
        perfil_str = perfil_personas or instrucoes
        contexto_str = contexto_produto or "Sem dados"

        system = (
            "Você é um Analista Demográfico e Estrategista de Pesquisa Sênior. Sua especialidade é traduzir "
            "dados brutos, contextos de negócio e objetivos de marca em briefings demográficos e "
            "comportamentais de alta precisão. Você é perito em extrair informações explícitas e preencher "
            "lacunas com inferências lógicas, diversificadas e consistentes para a criação de personas sintéticas."
        )

        user = f"""Analise as informações de entrada e gere um OBJETO JSON estruturado que servirá como base técnica para a criação de {quantidade} personas sintéticas do grupo {grupo_nome}.

DADOS DE ENTRADA:

Nome do Grupo: {grupo_nome}

Perfil das Personas: {perfil_str}

Contexto do Produto / Serviço (Opcional): {contexto_str}

Quantidade de Personas: {quantidade}

B2C/B2B: {b2b_b2c_str}

DIRETRIZES DE ANÁLISE:

Sintetização: Crie um resumo executivo da pesquisa (resumo_grupo) a partir do nome do grupo e do perfil das personas apenas.

Extração e Inferência: Identifique dados explícitos no "Perfil das Personas". Para dados ausentes, infira opções realistas e diversas que se encaixem no perfil do grupo "{grupo_nome}".

Atributos Comportamentais: Idealize de 3 a {self.MAX_COMPORTAMENTAIS} espectros comportamentais cruciais para entender este público frente ao produto/serviço. O campo atributos_comportamentais deve ser uma lista de objetos, cada um com "chave" (nome do atributo em snake_case, ASCII sem acento), "rotulo" (o mesmo nome de forma legível, com acentuação e capitalização corretas do português — ex.: chave "frequencia_de_compra" → rotulo "Frequência de compra") e "valores" (lista de 3 a {self.MAX_COMPORTAMENTAIS} categorias ou níveis possíveis, com acentuação correta do português).

Consistência e Inclusividade (DEI): Mantenha a coerência socioeconômica e utilize diretrizes de diversidade ao sugerir ocupações e perfis.

Geografia:
_ Caso a localização seja omitida, infira o contexto como "Brasil" e sugira regiões compatíveis com o comportamento de consumo do grupo e o recorte geográfico.
_ Caso a localização seja mencionada, sugira bairro(s), cidade(s) ou região(ões) específicas que se encaixem no perfil.
_ Nunca diversifique localizações expressamente mencionadas ou amplie o recorte geográfico além do indicado.
_ Se o perfil distribuir o público por regiões, as cidades devem cobrir TODAS as regiões citadas, na proporção indicada.
_ Se o perfil pedir uma cidade diferente para cada participante, liste pelo menos {min(quantidade, 20)} cidades distintas.

B2B/B2C:
_Caso o público seja B2B, você deve adicionar os seguintes campos à sua resposta:
    Setor de Atividade: Segmentos de indústria ou mercado.
    Porte da Empresa: Tamanho da organização (pequena, média, grande).
    Cargo: Nomes das funções profissionais.
    Autoridade de Decisão: Nível de influência na compra (influenciador, decisor, etc.).
_Caso o público seja B2C, preencha os campos b2b com "N/A"

REFERENCIAS:
_Classes (Brasil - 2024):
    >A: Acima de R$ 25,2 mil
    >B: R$ 8,1 mil a R$ 25,2 mil
    >C: R$ 3,4 mil a R$ 8,1 mil
    >D/E: até R$ 3,4 mil

REGRAS:
_SEM VALORES NULOS: Todos os campos devem ser preenchidos com listas de strings, mesmo que baseadas em inferência.
_FORMATO ÚNICO: Retorne APENAS o objeto JSON. Não inclua explicações, markdown ou blocos de código.
_Todos os valores podem ou não ser acompanhados com as distribuições entre parênteses (valor (80%)) onde fizer sentido.
_O campo metadata.tipo_publico deve conter "B2B" ou "B2C".
_O tipo de gênero deve ser classificado em três gêneros: masculino, feminino, não-binário.
"""

        try:
            resultado = await self.camada._llm.structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=PersonaSchemaV3,
                temperature=0.3,
            )
            atributos = resultado.model_dump()
        except Exception as e:
            print(f"⚠️ Briefing fallback (LLM): {e}")
            atributos = {
                "tipo_publico": tipo_publico or "B2C",
                "nome_grupo": nome_grupo or "Grupo sem nome",
                "resumo_grupo": perfil_personas or instrucoes[:200],
                "resumo_contexto_produto": contexto_produto or "",
                "categorias": [],
            }

        # Determina tipo_publico final
        tipo_final = tipo_publico
        if not tipo_final:
            meta = atributos.get("metadata", {})
            tipo_detectado = (meta.get("tipo_publico") or atributos.get("tipo_publico") or "").upper()
            tipo_final = tipo_detectado if tipo_detectado in {"B2C", "B2B"} else "B2C"

        # Adapter: PersonaSchemaV3 → formato legado para _normalizar_demograficos e frontend
        atributos = self._adapter_v3_to_legacy(atributos, tipo_final, quantidade)
        atributos = self._normalizar_demograficos(atributos, tipo_final)
        return atributos

    @staticmethod
    def _adapter_v3_to_legacy(v3_data: Dict[str, Any], tipo_publico: str, quantidade: int) -> Dict[str, Any]:
        """Converte PersonaSchemaV3.model_dump() → formato legado (categorias) para frontend compat."""
        meta = v3_data.get("metadata", {})
        demo = v3_data.get("demografia", {})
        atributos_comp = v3_data.get("atributos_comportamentais", [])
        b2b = v3_data.get("b2b", {})

        # Monta categorias no formato legado
        cat_demograficos = {"id": "demograficos", "nome": "Demográficos", "atributos": []}
        cat_comportamentais = {"id": "comportamentais", "nome": "Comportamentais", "atributos": []}

        # Demográficos
        loc = demo.get("localizacoes", {})
        cidades = loc.get("cidades", []) if isinstance(loc, dict) else []

        demo_attrs = [
            {"id": "faixa_etaria", "nome": "Idade Mínima/Máxima", "tags": demo.get("faixas_etarias", ["18 a 65 anos"])},
            {"id": "genero", "nome": "Gênero", "tags": demo.get("genero", ["Masculino", "Feminino"])},
            {"id": "localizacao", "nome": "Localização", "tags": cidades or ["Brasil"]},
        ]

        if tipo_publico == "B2C":
            demo_attrs.extend([
                {"id": "ocupacao", "nome": "Ocupação", "tags": demo.get("ocupacoes", ["Profissional liberal"])},
                {"id": "escolaridade", "nome": "Escolaridade", "tags": demo.get("escolaridade", ["Ensino Médio", "Superior Completo"])},
                {"id": "estado_civil", "nome": "Estado Civil", "tags": demo.get("estado_civil", ["Solteiro", "Casado"])},
                {"id": "classe_social", "nome": "Classe Social", "tags": demo.get("classes_sociais", ["B1", "B2", "C1"])},
            ])
        else:
            demo_attrs.extend([
                {"id": "setor_atividade", "nome": "Setor de Atividade", "tags": b2b.get("setor_atividade", ["Serviços"])},
                {"id": "porte_empresa", "nome": "Porte da Empresa", "tags": b2b.get("porte_empresa", ["Pequena", "Média"])},
                {"id": "cargo", "nome": "Cargo", "tags": b2b.get("cargos", ["Analista", "Gerente"])},
                {"id": "autoridade_decisao", "nome": "Autoridade de Decisão", "tags": b2b.get("autoridade_decisao", ["Decisor", "Influenciador"])},
                {"id": "kpis_profissionais", "nome": "KPIs Profissionais", "tags": ["Eficiência operacional", "Redução de custo"]},
            ])

        # BG-06: renda, filhos, gerações, regiões e bairros — só quando vieram.
        fontes_informativas = {
            "renda_familiar": demo.get("renda_familiar"),
            "presenca_de_filhos": demo.get("presenca_de_filhos"),
            "geracoes": demo.get("geracoes"),
            "regioes": loc.get("regioes") if isinstance(loc, dict) else None,
            "bairros": loc.get("bairros") if isinstance(loc, dict) else None,
        }
        for id_, nome in GeradorPersonas.DEMOGRAFICOS_INFORMATIVOS:
            tags = [t for t in (fontes_informativas.get(id_) or []) if str(t).strip()]
            if tags:
                demo_attrs.append({"id": id_, "nome": nome, "tags": tags})

        cat_demograficos["atributos"] = demo_attrs

        # Comportamentais
        for attr in atributos_comp:
            cat_comportamentais["atributos"].append({
                "id": attr.get("chave", ""),
                # Prefere o rótulo acentuado do briefing; fallback p/ derivar da
                # chave snake_case (briefings legados sem `rotulo`).
                "nome": attr.get("rotulo") or attr.get("chave", "").replace("_", " ").title(),
                "tags": attr.get("valores", []),
            })

        return {
            "tipo_publico": tipo_publico,
            "nome_grupo": meta.get("nome_grupo", "Grupo sem nome"),
            "resumo_grupo": meta.get("resumo_grupo", ""),
            "resumo_contexto_produto": meta.get("contexto_product_servico", ""),
            "categorias": [cat_comportamentais, cat_demograficos],
            # Preserve v3 raw data for Fase 2
            "_v3_briefing": v3_data,
        }

    @staticmethod
    def _formatar_atributos_para_prompt(atributos: Dict[str, Any]) -> str:
        if not isinstance(atributos, dict):
            return ""
        categorias = atributos.get("categorias") or []
        if not categorias:
            return ""
        linhas = []
        for cat in categorias:
            nome_cat = cat.get("nome") or cat.get("id") or "Categoria"
            linhas.append(f"\n[{nome_cat}]")
            for attr in cat.get("atributos") or []:
                nome_attr = attr.get("nome") or attr.get("id") or "Atributo"
                tags = attr.get("tags") or []
                if tags:
                    linhas.append(f"- {nome_attr}: {', '.join(str(t) for t in tags)}")
        return "\n".join(linhas).strip()

    # ------------------------------------------------------------------
    # Indexação dos atributos definidos (separação demográfico/comportamental)
    # ------------------------------------------------------------------
    @staticmethod
    def _indexar_atributos(atributos: Optional[Dict[str, Any]]) -> Tuple[Dict[str, List[str]], List[Dict[str, Any]]]:
        """
        Retorna:
          demo  = { id_atributo: [tags] }  (categoria 'demograficos')
          comp  = [ {id, nome, tags} ]     (categoria 'comportamentais'/'contextuais')
        """
        demo: Dict[str, List[str]] = {}
        comp: List[Dict[str, Any]] = []
        for cat_id, aid, nome, tags in _atributos_com_tags(atributos):
            if "demograf" in cat_id:
                demo[aid] = tags
            else:
                comp.append({"id": aid, "nome": nome, "tags": tags})
        return demo, comp

    # ------------------------------------------------------------------
    # Defesa: infere B2B/B2C pela ESTRUTURA das categorias quando o tipo
    # não vier explícito (protege contra frontend antigo em cache que
    # descarta o campo tipo_publico do briefing).
    # ------------------------------------------------------------------
    # IDs de atributos demográficos que só existem no bloco B2B
    _IDS_DEMOGRAFICOS_B2B = {"setor_atividade", "porte_empresa", "autoridade_decisao", "kpis_profissionais"}

    # IDs demográficos PADRÃO (não-custom): standard + os exclusivos de B2B.
    # `regioes`/`bairros` (BG-06) estão aqui para NÃO virarem custom — custom é
    # atribuído à força por persona em `atributos_demograficos`, e estes só
    # orientam a LLM. `renda_familiar`, `presenca_de_filhos` e `geracoes` já
    # estavam, e `_corrigir_perfil` não tem regra para nenhum dos cinco.
    _IDS_DEMOGRAFICOS_PADRAO = {
        "genero", "faixa_etaria", "faixas_etarias", "geracoes", "classe_social",
        "classes_sociais", "renda_familiar", "ocupacao", "ocupacoes", "localizacao",
        "localizacoes", "escolaridade", "estado_civil", "presenca_de_filhos",
        "bairro", "cidade", "regioes", "bairros",
    } | _IDS_DEMOGRAFICOS_B2B

    # IDs firmográficos PADRÃO (não-custom) — bloco B2B completo (inclui 'cargo').
    _IDS_FIRMOGRAFICOS_PADRAO = {
        "setor_atividade", "porte_empresa", "cargo", "autoridade_decisao",
        "kpis_profissionais",
    }

    @staticmethod
    def _extrair_atributos_customizados(
        atributos: Optional[Dict[str, Any]],
    ) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]]]:
        """
        Extrai atributos demográficos/firmográficos CUSTOM (não-padrão) definidos
        pelo usuário, para atribuição livre por persona.

        Retorna (demo_custom, firmo_custom), cada um lista de {id, nome, tags}.
        Espelha `_indexar_atributos` na iteração/normalização; atributos padrão
        (demográficos ou B2B) e sem tags são ignorados.
        """
        demo_custom: List[Dict[str, Any]] = []
        firmo_custom: List[Dict[str, Any]] = []
        for cat_id, aid, nome, tags in _atributos_com_tags(atributos):
            entrada = {"id": aid, "nome": nome, "tags": tags}
            if "demograf" in cat_id and aid not in GeradorPersonas._IDS_DEMOGRAFICOS_PADRAO:
                demo_custom.append(entrada)
            elif "firmograf" in cat_id and aid not in GeradorPersonas._IDS_FIRMOGRAFICOS_PADRAO:
                firmo_custom.append(entrada)
        return demo_custom, firmo_custom

    @staticmethod
    def _inferir_tipo_publico(atributos: Optional[Dict[str, Any]]) -> str:
        """
        Retorna 'B2B' se os atributos demográficos contiverem campos exclusivos
        de B2B (setor de atividade, porte, autoridade de decisão, KPIs). Caso
        contrário, 'B2C'. Também olha campos B2B de topo do briefing.
        """
        if not isinstance(atributos, dict):
            return "B2C"
        # Campos B2B de topo do briefing (setor_atividade/porte_empresa/cargos/autoridade_decisao)
        for k in ("setor_atividade", "porte_empresa", "cargos", "autoridade_decisao"):
            v = atributos.get(k)
            if isinstance(v, list) and v:
                return "B2B"
        # Estrutura das categorias demográficas
        demo, _ = GeradorPersonas._indexar_atributos(atributos)
        if any(aid in GeradorPersonas._IDS_DEMOGRAFICOS_B2B for aid in demo):
            return "B2B"
        return "B2C"

    # ------------------------------------------------------------------
    # P1+P3 — Validação e correção determinística da aderência aos atributos
    # ------------------------------------------------------------------
    # ------------------------------------------------------------------
    # Correção de aderência — um bloco por regra
    #
    # Todos os `_corrigir_*` compartilham o mesmo contrato: recebem o perfil `p`, o
    # índice `i` (que define a escolha), as tags do atributo, o nome da persona e o
    # `relatorio` acumulador. Corrigem `p` IN PLACE e anexam ao relatório quando de
    # fato mudam algo.
    #
    # ⚠️ A escolha é SEMPRE `_tag_da_vez(tags, i)`: com porcentagem nas tags, a
    # posição `i` da lista expandida das cotas (56/31/13 com 3 → A, A, B); sem,
    # `tags[i % len(tags)]`. É o que distribui os valores entre as personas em vez
    # de dar o mesmo a todas. Trocar por `tags[0]` ou por sorteio quebraria a
    # representatividade do conjunto sem quebrar teste de shape. As tags chegam
    # aqui já sem o "(NN%)" (`_tags_para_correcao`), então ele nunca vai ao perfil.
    # ------------------------------------------------------------------

    @staticmethod
    def _aplicar(p, i, campo, tags, relatorio, nome, rotulo=None):
        """Escolhe a tag da vez, registra a troca e grava no perfil."""
        escolhida = _tag_da_vez(tags, i)
        relatorio.append(f"{nome}: {rotulo or campo} '{p.get(campo)}' → '{escolhida}'")
        p[campo] = escolhida
        return escolhida

    @staticmethod
    def _corrigir_genero(p, i, tags, relatorio, nome):
        alvos = {_genero_norm(t) for t in tags}
        if _genero_norm(p.get("genero", "")) not in alvos:
            GeradorPersonas._aplicar(p, i, "genero", tags, relatorio, nome)

    @staticmethod
    def _corrigir_classe_social(p, i, tags, relatorio, nome):
        alvo_tokens = set().union(*[_classe_tokens(t) for t in tags]) if tags else set()
        perfil_tokens = _classe_tokens(p.get("classe_social", ""))
        if alvo_tokens and not (perfil_tokens & alvo_tokens):
            GeradorPersonas._aplicar(p, i, "classe_social", tags, relatorio, nome, rotulo="classe")

    @staticmethod
    def _corrigir_idade(p, i, tags, relatorio, nome):
        """Clamp à faixa — único bloco que NÃO copia a tag, e sim deriva um número."""
        faixas = [f for f in (_parse_faixa_etaria(t) for t in tags) if f]
        if not faixas:
            return
        try:
            idade = int(p.get("idade") or 0)
        except (ValueError, TypeError):
            idade = 0
        if any(lo <= idade <= hi for lo, hi in faixas):
            return

        # Com cota, a faixa da vez; sem cota (ou tag da vez sem números), round-robin.
        alvo = _parse_faixa_etaria(_tag_da_vez(tags, i)) if getattr(tags, "distribuicao", None) else None
        lo, hi = alvo or faixas[i % len(faixas)]
        nova = max(lo, min(hi, idade)) if idade else (lo + hi) // 2
        if not (lo <= nova <= hi):
            nova = (lo + hi) // 2
        relatorio.append(f"{nome}: idade {idade} → {nova} (faixa {lo}-{hi})")
        p["idade"] = nova

    @staticmethod
    def _corrigir_por_nivel(p, i, tags, relatorio, nome, campo, fn_nivel):
        """Compara por NÍVEL, não por texto: 'Superior Completo' casa com 'Graduação'.

        Serve escolaridade e estado civil — mesma mecânica, classificador diferente.
        """
        niveis_alvo = {fn_nivel(t) for t in tags} - {None}
        if niveis_alvo and fn_nivel(p.get(campo, "")) not in niveis_alvo:
            GeradorPersonas._aplicar(p, i, campo, tags, relatorio, nome)

    @staticmethod
    def _corrigir_localizacao(p, i, tags, relatorio, nome, bairros=(), uso=None):
        """Cidade fora dos chips troca o PACOTE: cidade + UF + bairro (CL-02..04).

        Prefere chip livre da mesma região da cidade original — o rodízio puro
        repetia cidades e jogava todo mundo no Sudeste. Tag genérica ("Brasil",
        "Região X") não força nada: a persona não pode morar em "Brasil".
        """
        coerencia_perfil.corrigir_localizacao(
            p, i, tags, bairros, uso or coerencia_perfil.UsoLocal(), relatorio, nome
        )

    @staticmethod
    def _corrigir_ocupacao(p, i, tags, relatorio, nome):
        """`profissao` coerente com os chips e com o cargo, flexionada no gênero (CL-05..08)."""
        feminino = _genero_norm(p.get("genero", "")) == "f"
        coerencia_perfil.corrigir_ocupacao(p, i, tags, feminino, relatorio, nome)

    @staticmethod
    def _corrigir_por_substring(p, i, tags, relatorio, nome, campo):
        """Casa se um contém o outro, ignorando a flexão de gênero. Vazio nunca casa."""
        coerencia_perfil.corrigir_por_substring(p, i, tags, campo, relatorio, nome)

    @staticmethod
    def _corrigir_comportamentais(p, i, comp, relatorio, nome):
        """Garante exatamente um valor válido por atributo comportamental.

        Valor já válido é MANTIDO, mas recopiado com o casing da tag — o LLM devolve
        "sempre" onde a tag é "Sempre", e a ficha exibe o que vier daqui.
        """
        escolhidos = {
            (_norm(a.get("id")) if isinstance(a, dict) else ""): a
            for a in (p.get("atributos_comportamentais") or [])
            if isinstance(a, dict)
        }
        novos = []
        for c in comp:
            tags = c["tags"]
            atual = escolhidos.get(_norm(c["id"]))
            # "(NN%)" copiado pela LLM não invalida o valor — e sai na recópia da tag.
            valor_atual = (
                _norm(_sem_porcentagem(atual.get("valor", ""))) if isinstance(atual, dict) else ""
            )

            if valor_atual and valor_atual in {_norm(t) for t in tags}:
                valor_final = next(
                    (t for t in tags if _norm(t) == valor_atual), _tag_da_vez(tags, i)
                )
            else:
                valor_final = _tag_da_vez(tags, i)
                origem = f"'{atual.get('valor')}'" if valor_atual else "(ausente)"
                relatorio.append(f"{nome}: comport '{c['nome']}' {origem} → '{valor_final}'")
            novos.append({"id": c["id"], "nome": c["nome"], "valor": valor_final})
        p["atributos_comportamentais"] = novos

    @staticmethod
    def _valores_custom(custom, i):
        """Um valor por atributo custom (cota ou round-robin). Não entra no relatório:
        não há valor anterior para comparar — estes campos são sempre atribuídos aqui."""
        return [
            {"id": c["id"], "nome": c["nome"], "valor": _tag_da_vez(c["tags"], i)}
            for c in custom
        ]

    # Atributos B2B corrigidos por substring, quando o campo já existe no perfil.
    _CAMPOS_B2B_POR_SUBSTRING = (
        "setor_atividade",
        "porte_empresa",
        "autoridade_decisao",
        "cargo",
    )

    def _corrigir_perfil(self, p, i, demo, comp, demo_custom, firmo_custom, relatorio, uso=None):
        """Aplica todas as regras de aderência a UM perfil, na ordem canônica.

        A ordem importa: `localizacao` pode reescrever `cidade` e `estado`, e as
        correções entram no relatório na sequência em que acontecem.
        """
        nome = p.get("nome_completo", f"Persona {i+1}")

        if "genero" in demo:
            self._corrigir_genero(p, i, demo["genero"], relatorio, nome)
        if "classe_social" in demo:
            self._corrigir_classe_social(p, i, demo["classe_social"], relatorio, nome)
        if "faixa_etaria" in demo:
            self._corrigir_idade(p, i, demo["faixa_etaria"], relatorio, nome)
        if "escolaridade" in demo:
            self._corrigir_por_nivel(
                p, i, demo["escolaridade"], relatorio, nome, "escolaridade", _nivel_escolaridade
            )
        if "estado_civil" in demo:
            self._corrigir_por_nivel(
                p, i, demo["estado_civil"], relatorio, nome, "estado_civil", _nivel_civil
            )
        if "localizacao" in demo:
            self._corrigir_localizacao(
                p, i, demo["localizacao"], relatorio, nome, demo.get("bairros") or (), uso
            )
        # O atributo se chama `ocupacao`; o campo do perfil, `profissao`. Depois do
        # gênero, que decide a flexão do valor gravado.
        if "ocupacao" in demo:
            self._corrigir_ocupacao(p, i, demo["ocupacao"], relatorio, nome)

        for campo in self._CAMPOS_B2B_POR_SUBSTRING:
            if campo in demo and campo in p:
                self._corrigir_por_substring(p, i, demo[campo], relatorio, nome, campo)

        if comp:
            self._corrigir_comportamentais(p, i, comp, relatorio, nome)
        if demo_custom:
            p["atributos_demograficos"] = self._valores_custom(demo_custom, i)
        if firmo_custom:
            p["atributos_firmograficos"] = self._valores_custom(firmo_custom, i)

    def _validar_e_corrigir_perfis(
        self,
        perfis: List[Dict[str, Any]],
        atributos: Optional[Dict[str, Any]],
    ) -> List[Dict[str, Any]]:
        """
        Garante que cada perfil respeite os atributos demográficos e comportamentais
        definidos. Campos categóricos que violarem são CORRIGIDOS deterministicamente
        (escolha pela cota das porcentagens, ou round-robin entre as tags quando não
        há porcentagem). Idade é feita clamp à faixa.

        Resolve também o mismatch de nomes:
          ocupacao -> profissao | faixa_etaria -> idade | localizacao -> cidade+estado
        """
        demo, comp = self._indexar_atributos(atributos)
        demo_custom, firmo_custom = self._extrair_atributos_customizados(atributos)
        if not demo and not comp and not demo_custom and not firmo_custom:
            return perfis

        # Tags sem "(NN%)" e com a distribuição das cotas para len(perfis) (BG-05).
        n = len(perfis)
        demo = {aid: _tags_para_correcao(tags, n) for aid, tags in demo.items()}
        comp, demo_custom, firmo_custom = (
            [{**c, "tags": _tags_para_correcao(c["tags"], n)} for c in lista]
            for lista in (comp, demo_custom, firmo_custom)
        )

        relatorio: List[str] = []
        # Cidades/bairros que os perfis já aderentes ocupam: a troca evita repeti-los.
        uso = coerencia_perfil.UsoLocal.dos_perfis(perfis, demo.get("localizacao") or [])
        for i, p in enumerate(perfis):
            self._corrigir_perfil(p, i, demo, comp, demo_custom, firmo_custom, relatorio, uso)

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
    @staticmethod
    def _perfil_v3_para_flat(p, tipo_publico: str, is_b2b: bool) -> Dict[str, Any]:
        """PersonaIndividualV3 → dict achatado (formato legado consumido adiante)."""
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
        if is_b2b:
            d.update(p.b2b.model_dump())
        return d

    def _resolver_tipo_publico(self, atributos: Optional[Dict[str, Any]]) -> str:
        """B2C/B2B do briefing; infere pela estrutura quando não vier explícito.

        Grava de volta em `atributos` para que as etapas seguintes vejam o mesmo
        valor — um frontend antigo em cache descarta o campo, e sem isto cada etapa
        inferiria por conta própria.
        """
        tipo_publico = (atributos or {}).get("tipo_publico")
        if not tipo_publico or str(tipo_publico).upper() not in ("B2C", "B2B"):
            tipo_publico = self._inferir_tipo_publico(atributos)
        tipo_publico = str(tipo_publico).upper()
        if isinstance(atributos, dict):
            atributos["tipo_publico"] = tipo_publico
        return tipo_publico

    @staticmethod
    def _agregar_metadata(
        perfis: List[Dict[str, Any]],
        atributos: Optional[Dict[str, Any]],
        contexto_produto: Optional[str],
        resumo_grupo: Optional[str],
        nome_grupo: Optional[str],
        perfil_grupo: Optional[str] = None,
    ) -> None:
        """Carimba em cada perfil o contexto do grupo que o originou (in place).

        A Fase 3 serializa o perfil inteiro no prompt, então o que é carimbado
        aqui (briefing, resumo, contexto) chega a ela (BG-04). Só vai o que tem valor.
        """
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

    async def _gerar_perfis_basicos(
        self,
        quantidade: int,
        atributos: Optional[Dict[str, Any]] = None,
        contexto_produto: Optional[str] = None,
        resumo_grupo: Optional[str] = None,
        nome_grupo: Optional[str] = None,
        perfil_grupo: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Etapa 2 — Gera N perfis demográficos completos usando prompt v3.

        `perfil_grupo` é o briefing do grupo (o "perfil das personas" digitado,
        `instrucoes` no payload); com `resumo_grupo` e `contexto_produto`, entra
        no prompt só quando tem valor (ver `montar_prompt_perfis`).
        """
        tipo_publico = self._resolver_tipo_publico(atributos)
        is_b2b = tipo_publico == "B2B"
        print(f"  🏷️ _gerar_perfis_basicos: tipo_publico = {tipo_publico} (B2B={is_b2b})")

        async def _gerar_lote(qtd_lote: int, retries: int = 1) -> List[Dict[str, Any]]:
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
                resultado = await self.camada._llm.structured(
                    messages=[
                        {"role": "system", "content": system},
                        {"role": "user", "content": user},
                    ],
                    response_model=ListaPersonasV3,
                    temperature=0.5,
                )
            except Exception as e:
                if retries >= PERFIL_LOTE_MAX_RETRIES:
                    print(f"⚠️ Perfis demográficos fallback: {e}")
                    return []
                # ⚠️ O `return` aqui é ESSENCIAL e faltava: sem ele o resultado da
                # nova tentativa era descartado e a execução seguia para
                # `resultado.personas` com `resultado` nunca atribuído, estourando
                # UnboundLocalError. Como só ocorre quando o LLM falha, nunca
                # aparecia em teste. Coberto por tests/unit/test_gerador_perfis_retry.py.
                return await _gerar_lote(qtd_lote, retries + 1)

            return [self._perfil_v3_para_flat(p, tipo_publico, is_b2b) for p in resultado.personas]

        # ── Reconciliação de contagem ─────────────────────────────────────
        # A LLM pode devolver menos (token limit/comportamento) ou mais perfis
        # que o solicitado. Truncamos o excesso e fazemos "top-up" das faltantes
        # até atingir `quantidade` ou esgotar o teto de tentativas (erro explícito).
        perfis = await _gerar_lote(quantidade)
        tentativas = 0
        while len(perfis) < quantidade and tentativas < PERSONA_TOPUP_MAX_TENTATIVAS:
            tentativas += 1
            faltam = quantidade - len(perfis)
            print(f"  🔁 Top-up de perfis: {len(perfis)}/{quantidade} — pedindo +{faltam} "
                  f"(tentativa {tentativas}/{PERSONA_TOPUP_MAX_TENTATIVAS})")
            perfis.extend(await _gerar_lote(faltam))

        if len(perfis) > quantidade:
            print(f"  ✂️ Truncando perfis: {len(perfis)} → {quantidade}")
            perfis = perfis[:quantidade]

        if len(perfis) < quantidade:
            raise PersonaCountError(
                f"Não foi possível gerar a quantidade solicitada de personas: "
                f"obtidas {len(perfis)} de {quantidade} após {PERSONA_TOPUP_MAX_TENTATIVAS} tentativas."
            )

        # Validação e correção determinística
        perfis = self._validar_e_corrigir_perfis(perfis, atributos)
        self._agregar_metadata(
            perfis, atributos, contexto_produto, resumo_grupo, nome_grupo, perfil_grupo
        )
        return perfis

    # ==================================================================
    # Método público — orquestra Etapa 1 + Etapa 2 (sem chamar demografia,
    # narrativa, etc. — isso é responsabilidade de services.persona).
    # ==================================================================
    async def gerar_personas(self, quantidade: int, instrucoes: str) -> List[Dict[str, Any]]:
        """Mantido para backward compat com chamadas legadas (CLI/scripts)."""
        print("✨ Etapa 1 — Briefing...")
        atributos = await self._gerar_atributos(instrucoes, quantidade)
        print(f"✨ Etapa 2 — Gerando {quantidade} perfis demográficos...")
        perfis = await self._gerar_perfis_basicos(
            quantidade,
            atributos=atributos,
            resumo_grupo=atributos.get("resumo_grupo"),
            nome_grupo=atributos.get("nome_grupo"),
            contexto_produto=atributos.get("resumo_contexto_produto"),
            perfil_grupo=instrucoes,
        )
        print(f"✅ {len(perfis)} perfis gerados.")

        agora = datetime.now().isoformat()
        resultados = []
        for i, perfil in enumerate(perfis):
            nome = perfil.get("nome_completo", f"Persona {i+1}")
            print(f"🧠 Construindo persona {i+1}/{len(perfis)}: {nome}...")
            try:
                identidade = await self.camada.construir_identidade_completa(perfil)
            except Exception as e:
                print(f"⚠️ Erro persona {nome}: {e}")
                continue
            resultados.append({
                "id": str(uuid.uuid4()),
                "nome": nome,
                "criado_em": agora,
                "dados": {
                    "identidade_completa": identidade,
                    "perfil_basico": perfil,
                },
            })
            print(f"✅ Persona {i+1}/{len(perfis)} ({nome}) completa.")

        return resultados
