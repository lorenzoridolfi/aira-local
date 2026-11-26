"""Saída estruturada (`json_schema`) da fase de pontuação — converge-decision-matrix.

Verificado em 2026-08-06 contra o endpoint real (gpt-5.4, SDK openai): o
`response_format` com `strict: true` é aceito, inclusive junto de `tools` (o
schema vale para a mensagem FINAL do laço de ferramenta) e de `temperature`.

O que este módulo compra não é o prompt menor — é a célula única. No caminho
de texto, a nota do bloco ('**score:** …') e a da linha 'NOTA <Lente> — …'
são escritas duas vezes pelo modelo, e divergiam: medido em 0a94fda9c127, as
cinco lentes entregaram a mesma nota em quatro escalas ('5', '70/100',
'100/100', '4/5'). Com o schema, o modelo escreve o inteiro UMA vez e o motor
rende o resto — bloco e NOTA saem da mesma célula, por construção. De quebra,
o contrato estruturado dispensa o `fields.example`, que era o texto pronto por
onde o gabarito vazava (3a59d1cbbaf3: a vencedora tinha o nome do exemplo).

A régua é a jusante: o markdown rendido é byte-compatível com o que o registro,
o orquestrador (matriz montada das linhas NOTA) e o reparo do entregável
(fonte primária = 'NOTA <Lente> …') já esperam. Nada muda de forma — muda a
garantia sobre os valores.

Derivação, não declaração: o rótulo de cada NOTA ('Setorial', 'Crescimento')
já está na task da receita, entre aspas e com "formato EXATO" — é contrato,
não prosa livre. Derivar dali evita uma segunda chave de receita que poderia
divergir da task. Quando a derivação não fecha (task sem NOTA, labels sem par
com os campos score), `build_matrix_ctx` devolve None e o runner segue no
caminho de texto de sempre: o modo estruturado só ativa onde consegue rendizar
TUDO o que o caminho de texto produziria.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass

from v2.engine.models import RecipePhase

# Rótulo da linha NOTA, lido da task ("… 'NOTA Setorial — <nome do conceito>: …'").
# Captura até o travessão; o dedup preserva a ordem de aparição, que é a ordem
# que zipa com os campos score* do per_unit.
# Teto por `S5852`: `([^—<':]+?)` seguido de `\s*—` são duas repetições que casam o
# mesmo espaço, e a busca é parcial. Rótulo de nota não passa de algumas palavras.
_NOTA_LABEL_RE = re.compile(r"NOTA\s{1,20}([^—<':]{1,200}?)\s{0,20}—")

# Campos compostos da convenção da primitiva: no markdown são '<n 0-100>, <uma
# linha>' num campo só; no JSON viram objeto tipado e o render refaz a vírgula.
_COMPOSTOS = ("impacto", "esforco")


def _e_score(campo: str) -> bool:
    return campo == "score" or campo.startswith("score_")


@dataclass(frozen=True)
class MatrixCtx:
    """Tudo o que o spawn estruturado precisa: o schema para o provider, o
    contrato para o prompt e o mapa de render para voltar ao markdown."""

    role: str
    fields: list[str]           # per_unit do papel, na ordem (o 1º é o cabeçalho)
    heading: str                # campo-cabeçalho do bloco (conceito)
    markers: list[tuple[str, str]]  # [(label da NOTA, campo score)], na ordem
    eliminates: bool            # a task pede linhas 'ELIMINADO — <nome>: <motivo>'
    response_format: dict
    contract: str


def _propriedade(campo: str, nota: str) -> dict:
    """Schema de UM campo da unidade, pela convenção da primitiva de matriz:
    score* é inteiro 1-5; impacto/esforco é objeto {valor 0-100, justificativa};
    o resto é texto. A semântica do `notes:` viaja na description — é o mesmo
    papel que ela tinha no contrato de texto."""
    if _e_score(campo):
        prop: dict = {"type": "integer", "minimum": 1, "maximum": 5}
    elif campo in _COMPOSTOS:
        prop = {
            "type": "object",
            "properties": {
                "valor": {"type": "integer", "minimum": 0, "maximum": 100},
                "justificativa": {"type": "string"},
            },
            "required": ["valor", "justificativa"],
            "additionalProperties": False,
        }
    else:
        prop = {"type": "string"}
    if nota:
        prop["description"] = nota
    return prop


def build_matrix_ctx(
    phase: RecipePhase, role: str, *, units: int, task: str, per_unit_words: int,
) -> MatrixCtx | None:
    """O contexto estruturado deste papel nesta fase — ou None quando não dá.

    None nunca é erro: é o fail-soft que devolve o spawn ao caminho de texto.
    """
    pu = phase.per_unit
    fields = list(pu.get(role) or []) if isinstance(pu, dict) else list(pu or [])
    if len(fields) < 2:
        return None
    heading = fields[0]
    score_fields = [f for f in fields[1:] if _e_score(f)]
    labels = list(dict.fromkeys(m.strip() for m in _NOTA_LABEL_RE.findall(task or "")))
    if not labels or len(labels) != len(score_fields):
        return None
    eliminates = "ELIMINADO" in (task or "")
    notas = phase.field_notes or {}

    item = {
        "type": "object",
        "properties": {c: _propriedade(c, notas.get(c, "")) for c in fields},
        "required": list(fields),
        "additionalProperties": False,
    }
    properties: dict = {
        "conceitos": {
            "type": "array",
            "description": "um item por conceito recebido das fases anteriores, na ordem",
            "items": item,
        }
    }
    required = ["conceitos"]
    if eliminates:
        properties["eliminados"] = {
            "type": "array",
            "description": "conceitos eliminados pelo critério eliminatório (vazio se nenhum)",
            "items": {
                "type": "object",
                "properties": {
                    "nome": {"type": "string"},
                    "motivo": {"type": "string"},
                },
                "required": ["nome", "motivo"],
                "additionalProperties": False,
            },
        }
        required.append("eliminados")
    response_format = {
        "type": "json_schema",
        "json_schema": {
            "name": re.sub(r"[^a-zA-Z0-9_-]", "_", f"pontuacao_{role}")[:64],
            "strict": True,
            "schema": {
                "type": "object",
                "properties": properties,
                "required": required,
                "additionalProperties": False,
            },
        },
    }

    partes = [
        "\n\nFormato da saída (obrigatório). Responda SÓ com o JSON do schema "
        "pedido, nada fora dele. ",
        f"Um item em `conceitos` para CADA conceito que chegou das fases "
        "anteriores, todos, na ordem em que aparecem lá. Não pule nenhum, não "
        "funda dois e não invente um conceito novo. O orçamento de palavras "
        f"desta fase foi dimensionado para {units} — se chegarem mais, encurte "
        "cada um para caberem todos.\n",
    ]
    if eliminates:
        partes.append(
            "Conceito eliminado entra SÓ em `eliminados` (nome + motivo) e fora "
            "de `conceitos` — eliminado não recebe nota.\n"
        )
    partes.append(
        "As linhas de marcador da tarefa ('NOTA …'"
        + (" e 'ELIMINADO …'" if eliminates else "")
        + ") serão geradas pelo motor a partir dos campos do JSON: preencha os "
        "campos, não escreva as linhas.\n"
        f"Até ~{per_unit_words} palavras por conceito. Se um campo de texto não "
        "tiver base, escreva 'não disponível' — nunca invente.\n"
        "Cada conceito tem de se sustentar POR SI SÓ, para quem não leu as "
        "fases anteriores: nomeie o que citar (o dado, o público, o mecanismo) "
        "em vez de apontar para ele ('o problema acima', 'esse público', 'o "
        "dado citado')."
    )
    return MatrixCtx(
        role=role, fields=fields, heading=heading,
        markers=[(lb, sf) for lb, sf in zip(labels, score_fields)],
        eliminates=eliminates, response_format=response_format,
        contract="".join(partes),
    )


def _parse_json(raw: str) -> object:
    """json.loads com UMA leniência: recorte do primeiro '{' ao último '}'.
    Provider compat menos estrito embrulha o JSON em cerca ou prosa; o recorte
    resolve os dois sem tentar consertar JSON quebrado (isso é caso de
    fallback, não de reparo)."""
    raw = (raw or "").strip()
    try:
        return json.loads(raw)
    except ValueError:
        ini, fim = raw.find("{"), raw.rfind("}")
        if ini < 0 or fim <= ini:
            raise ValueError("resposta sem JSON")
        return json.loads(raw[ini:fim + 1])


def _texto(v: object) -> str:
    return v.strip() if isinstance(v, str) else ""


def _inteiro(v: object, lo: int, hi: int, campo: str) -> int:
    # bool é subclasse de int: 'True' passaria como 1 sem o teste explícito.
    if isinstance(v, bool) or not isinstance(v, int) or not lo <= v <= hi:
        raise ValueError(f"{campo}={v!r} fora de [{lo}, {hi}]")
    return v


def _linha_do_campo(campo: str, v: object) -> str:
    """Um campo do bloco, validado DE NOVO conforme o tipo que o schema prometeu."""
    if _e_score(campo):
        return f"**{campo}:** {_inteiro(v, 1, 5, campo)}"
    if campo in _COMPOSTOS:
        if not isinstance(v, dict):
            raise ValueError(f"'{campo}' não é objeto")
        valor = _inteiro(v.get("valor"), 0, 100, f"{campo}.valor")
        return f"**{campo}:** {valor}, {_texto(v.get('justificativa'))}"
    return f"**{campo}:** {_texto(v)}"


def _bloco_do_conceito(nome: str, c: dict, ctx: MatrixCtx) -> str:
    return "\n".join([f"### {nome}", *(_linha_do_campo(campo, c.get(campo))
                                       for campo in ctx.fields[1:])])


def _linha_de_eliminado(e: object) -> str:
    if not isinstance(e, dict):
        raise ValueError("eliminado não é objeto")
    nome = _texto(e.get("nome"))
    if not nome:
        raise ValueError("eliminado sem nome")
    return f"ELIMINADO — {nome}: {_texto(e.get('motivo'))}"


def render_matrix(raw: str, ctx: MatrixCtx) -> str:
    """JSON validado → o markdown que o caminho de texto produziria.

    Valida DE NOVO o que o schema prometeu: um fallback no meio da cadeia de
    providers pode ter ignorado o `response_format`, e o render é a última
    fronteira antes de o texto virar registro. Qualquer desvio levanta
    ValueError e o chamador cai no caminho de texto.
    """
    data = _parse_json(raw)
    if not isinstance(data, dict):
        raise ValueError("payload não é objeto")
    conceitos = data.get("conceitos")
    if not isinstance(conceitos, list):
        raise ValueError("payload sem 'conceitos'")
    eliminados = data.get("eliminados") if ctx.eliminates else []
    eliminados = eliminados if isinstance(eliminados, list) else []
    if not conceitos and not eliminados:
        raise ValueError("payload vazio")

    blocos: list[str] = []
    notas: list[str] = []
    for c in conceitos:
        if not isinstance(c, dict):
            raise ValueError("conceito não é objeto")
        nome = _texto(c.get(ctx.heading))
        if not nome:
            raise ValueError(f"'{ctx.heading}' vazio")
        blocos.append(_bloco_do_conceito(nome, c, ctx))
        # A NOTA repete o MESMO inteiro do bloco — a mesma célula do JSON. O
        # travessão é intencional: `_clean_dash` preserva linhas-MARCADOR.
        notas += [f"NOTA {label} — {nome}: {c[campo]}" for label, campo in ctx.markers]

    linhas_elim = [_linha_de_eliminado(e) for e in eliminados]

    partes = []
    if blocos:
        partes.append("\n\n".join(blocos))
    if notas:
        partes.append("\n".join(notas))
    if linhas_elim:
        partes.append("\n".join(linhas_elim))
    return "\n\n".join(partes)
