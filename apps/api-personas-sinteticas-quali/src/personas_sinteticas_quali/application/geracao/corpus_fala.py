"""Corpus de padrões linguísticos por perfil demográfico.

Transcrições reais, Curitiba 2024. Vive num módulo PRÓPRIO — e não junto do código
que o consome — por dois motivos:

  1. É dado, não lógica. `camada_psicografica.py` sorteia destas listas; nada aqui
     decide coisa alguma.

  2. Isola a supressão do `python:S1192` (literal duplicado). Um marcador que
     aparece em sete perfis NÃO é duplicação no sentido que a regra combate: cada
     aparição é uma entrada independente do corpus, e extrair uma constante
     compartilhada criaria justamente o acoplamento que a regra deveria evitar —
     editar "sei lá" para um perfil mudaria os outros seis de uma vez. A supressão
     está em `sonar-project.properties`, apontada para ESTE arquivo. Enquanto o
     corpus morava no módulo de 2.280 linhas, suprimir ali teria mascarado
     também toda S1192 legítima futura daquele arquivo.

⚠️ Ao editar: as listas são amostradas por `random.choice`. Repetição dentro de uma
mesma lista é PESO, não engano — remover a duplicata muda a distribuição da fala.
"""

from __future__ import annotations

from typing import Dict, List


# ============================
# Banco de padrões linguísticos (corpus: transcrições reais, Curitiba 2024)
# ============================
_FILLERS: Dict[str, List[str]] = {
    "jovem_M_superior":    ["tipo assim", "digamos", "talvez", "enfim", "né", "meio que", "de certa forma", "sei lá"],
    "jovem_M_pos":         ["digamos", "de certa forma", "na verdade", "assim", "tipo", "sei lá", "enfim"],
    "jovem_F_superior":    ["né?", "tipo assim", "sei lá", "nossa", "aham", "meio que", "sabe?", "então"],
    "jovem_F_medio":       ["né?", "tipo", "nossa", "gente", "aham", "sabe?", "cara", "então assim"],
    "jovem_M_medio":       ["tipo", "cara", "né", "então", "daí", "aí"],
    "adulto_F_superior":   ["né?", "sabe?", "aham", "olha", "então assim", "de certa forma", "na verdade", "pois é"],
    "adulto_F_medio":      ["né?", "sabe?", "nossa", "gente", "então", "pois é"],
    "adulto_M_superior":   ["assim", "né", "então", "olha", "na verdade", "de certa forma", "pois é"],
    "adulto_M_medio":      ["cara", "né", "então", "daí", "sabe", "tipo assim"],
    "meia_idade_M_superior": ["assim", "eh", "digamos", "né", "olha", "de certa forma", "pois é", "veja bem"],
    "meia_idade_M_medio":    ["cara", "p****", "tá", "entendeu?", "bicho", "pô", "né", "aí", "sabe"],
    "meia_idade_M_pos":      ["assim", "eh", "digamos", "né", "olha", "veja", "de certa forma", "pois é"],
    "meia_idade_F_superior": ["né?", "sabe como?", "aham", "nossa", "olha", "pois é", "então assim", "sabe?"],
    "meia_idade_F_medio":    ["né?", "nossa", "gente", "aham", "sabe?", "pois é"],
    "senior_M_superior":     ["olha", "veja bem", "pois é", "de certa forma", "né", "assim"],
    "senior_F_superior":     ["olha", "né?", "pois é", "nossa senhora", "aham", "sabe?"],
    "senior_M_medio":        ["cara", "tá", "né", "pô", "entendeu", "sabe"],
    "senior_F_medio":        ["né?", "nossa", "aham", "gente", "sabe?"],
}

_HEDGERS: Dict[str, List[str]] = {
    "jovem_superior":      ["talvez", "acho que", "meio que", "de certa forma", "pode ser que", "aparentemente"],
    "jovem_medio":         ["acho que", "não sei não", "depende", "talvez", "sei lá", "tipo assim"],
    "adulto_superior":     ["acredito que", "na minha visão", "pela minha experiência", "talvez"],
    "adulto_medio":        ["acho que", "não sei", "depende", "talvez", "sei lá"],
    "meia_idade_superior": ["ao meu ver", "pela minha experiência", "acredito que", "se não me engano"],
    "meia_idade_medio":    ["acho que", "deve ser", "sei lá", "não sei não", "me parece que"],
    "senior_qualquer":     ["na minha época", "pelo que sei", "acho que", "se não me engano"],
}
