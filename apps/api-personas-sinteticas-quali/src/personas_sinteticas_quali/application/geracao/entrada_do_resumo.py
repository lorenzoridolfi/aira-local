"""Entrada da etapa Resumo com orçamento de caracteres, sem corte cego.

O resumo recebe o JSON acumulado da persona (perfil, identidade e calibração).
Até aqui ele era cortado em 14.000 caracteres depois de serializado: o perfil
vem primeiro e carrega o contexto do produto inteiro, então um briefing longo
empurrava a identidade e a calibração para fora do prompt, e o corte ainda
deixava o JSON inválido no meio de uma string.

Agora só o texto que veio do briefing encolhe, em dois passos:

1. sai o trecho literal entre aspas (as citações do público), e a marca de
   fonte entre colchetes fica;
2. se ainda não couber, o campo perde linhas inteiras do fim.

O que as etapas anteriores geraram nunca é cortado: é saída de LLM, com
tamanho limitado pelo schema, e é o que o resumo existe para consolidar.
"""

import json
import re
from typing import Any, Dict

RESUMO_ENTRADA_MAX_CHARS = 14000

# Campos do perfil que vêm do texto do briefing (`_agregar_metadata`).
CAMPOS_DO_BRIEFING = ("contexto_produto_servico", "resumo_grupo")

# Citação de 5 palavras ou mais: menos que isso é nome de coisa ("Onde aceita").
# Colchete fica fora do trecho para a citação nunca engolir uma marca de fonte
# quando a aspa que fecha uma citação curta é lida como a que abre outra.
_LITERAL = re.compile(
    r'"(?:[^"\s\[\]]+[ \t]+){4,}[^"\n\[\]]*?"'
    r"|“(?:[^”\s\[\]]+[ \t]+){4,}[^”\n\[\]]*?”"
)
LITERAL_OMITIDO = '"[…]"'
LINHAS_OMITIDAS = "[…]"


def _serializar(dump: Dict[str, Any]) -> str:
    return json.dumps(dump, ensure_ascii=False, indent=2)


def _tamanho_serializado(texto: str) -> int:
    """Quanto a string ocupa dentro do JSON, com escapes e sem as aspas."""
    return len(json.dumps(texto, ensure_ascii=False)) - 2


def sem_literais(texto: str) -> str:
    """Troca cada citação longa por `"[…]"` e mantém as marcas `[fonte, ...]`."""
    return _LITERAL.sub(LITERAL_OMITIDO, texto)


def _cortar_na_palavra(linha: str, cota: int) -> str:
    """Prefixo da linha que cabe na cota, terminado em espaço e fora de colchete."""
    prefixo = linha
    while prefixo and _tamanho_serializado(prefixo) > cota:
        prefixo = prefixo[: max(len(prefixo) - (_tamanho_serializado(prefixo) - cota), 0)]
    corte = prefixo.rfind(" ")
    prefixo = prefixo[:corte] if corte > 0 else ""
    # Uma marca de fonte pela metade é pior que marca nenhuma.
    if prefixo.rfind("[") > prefixo.rfind("]"):
        prefixo = prefixo[: prefixo.rfind("[")]
    return prefixo.rstrip()


def cortar_por_linha(texto: str, cota: int) -> str:
    """Guarda as primeiras linhas inteiras que cabem na cota serializada.

    Texto de um parágrafo só (o caso comum de quem digita direto na tela) não
    tem linha que caiba inteira: aí a primeira é cortada na última palavra.
    """
    if _tamanho_serializado(texto) <= cota:
        return texto
    marca = "\n" + LINHAS_OMITIDAS
    disponivel = cota - _tamanho_serializado(marca)
    guardadas = []
    usado = 0
    for linha in texto.split("\n"):
        custo = _tamanho_serializado(linha) + (2 if guardadas else 0)
        if usado + custo > disponivel:
            break
        guardadas.append(linha)
        usado += custo
    if not guardadas:
        sobra = cota - _tamanho_serializado(" " + LINHAS_OMITIDAS)
        prefixo = _cortar_na_palavra(texto.split("\n", 1)[0], sobra)
        return f"{prefixo} {LINHAS_OMITIDAS}" if prefixo else LINHAS_OMITIDAS
    return "\n".join(guardadas) + marca


def montar_entrada_do_resumo(
    dump: Dict[str, Any], limite: int = RESUMO_ENTRADA_MAX_CHARS
) -> str:
    texto = _serializar(dump)
    if len(texto) <= limite:
        return texto

    perfil = dict(dump.get("perfil") or {})
    campos = [k for k in CAMPOS_DO_BRIEFING if isinstance(perfil.get(k), str) and perfil[k]]
    if not campos:
        return texto

    for k in campos:
        perfil[k] = sem_literais(perfil[k])
    texto = _serializar({**dump, "perfil": perfil})
    if len(texto) <= limite:
        return texto

    fixo = len(_serializar({**dump, "perfil": {**perfil, **{k: "" for k in campos}}}))
    cota = max(limite - fixo, 0) // len(campos)
    for k in campos:
        perfil[k] = cortar_por_linha(perfil[k], cota)
    return _serializar({**dump, "perfil": perfil})
