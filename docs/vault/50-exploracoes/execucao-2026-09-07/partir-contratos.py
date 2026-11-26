"""Parte os quatro `readout-*.context.json` em `modulos/<slug>/contrato.json` + `modulo.yaml`
e escreve o `layout.json` ao lado de cada template — a migração do passo 2.

Ferramenta de UMA vez, guardada aqui (e não em `apps/api-ai-squad/scripts/`) porque depois
dela a fonte passa a ser `modulos/`; um gerador que produz módulos A PARTIR do `.context.json`
inverteria a direção. O `.context.json` continua no disco como gêmeo conferido:
`test_v2_exemplo_montado.py` prova que `_exemplo_montado(rel)` reproduz cada um deles,
chave a chave e na mesma ordem.

    cd apps/api-ai-squad && python ../../.tasks/obsidian-vault/50-exploracoes/execucao-2026-09-07/partir-contratos.py
"""

from __future__ import annotations

import io
import json
import os
import sys
from collections import OrderedDict

AQUI = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.normpath(os.path.join(AQUI, "..", "..", "..", ".."))
VA = os.path.join(REPO, "apps", "api-ai-squad", "crew_data", "library", "visual-artifacts")
MODULOS = os.path.join(VA, "modulos")

# slug → (nome, descricao, origem, modes, requer, [paths que o módulo possui])
# Um path é `secao` ou `secao.subchave`; a ordem dos módulos em cada layout reproduz a
# ordem das chaves do `.context.json` original.
M = {
    # ── cabeçalhos ──
    "cabecalho-do-comite": ("Cabeçalho do comitê", "Título curto e neutro do tema da sessão; o comitê não repete o desafio no lead.", "orquestrador", ["synthesis"], [], ["titulo"]),
    "cabecalho-da-ideacao": ("Cabeçalho da ideação", "Título do tema e o problema reenquadrado em uma frase (o HMW), que abre o documento como lead.", "orquestrador", ["synthesis"], [], ["titulo", "problem_statement_hmw"]),
    "cabecalho-da-crise": ("Cabeçalho da simulação", "Manchete de impacto e a frase de contexto que a expande.", "orquestrador", ["synthesis"], [], ["titulo", "contexto_uma_linha"]),
    "cabecalho-do-sprint": ("Cabeçalho do sprint", "Título do sprint e a pergunta de abertura validada no reenquadramento.", "orquestrador", ["synthesis"], [], ["titulo", "pergunta_de_abertura"]),
    # ── sistema ──
    "verificacao": ("Verificação independente", "O veredito do juiz sobre o entregável; o motor injeta fora do contrato quando a verificação está ativa.", "sistema", ["verification"], [], []),
    "experts-da-sessao": ("Experts na sessão", "Quem estava na mesa, a partir de meta.members; não é dado da síntese.", "sistema", [], [], []),
    # ── comitê ──
    "enquadramento": ("Reenquadramento do desafio", "O desafio qualificado, o 'Como podemos' que a leitura setorial produziu e o contexto de mercado.", "metodo", ["opening", "inquiry"], [], ["brief"]),
    "cartoes-de-oportunidade": ("Cards de oportunidade", "Um card por conceito priorizado: síntese, justificativa, maturidade, sizing, próximo passo, notas por lente e parceiro sugerido.", "metodo", ["synthesis", "convergence"], ["criterios-de-priorizacao"], ["conceitos"]),
    "criterios-de-priorizacao": ("Critérios de priorização", "As seis lentes canônicas do comitê, na ordem que a receita pede ao modelo.", "metodo", ["inquiry", "opening"], [], ["decisao.criterios"]),
    "dispersao-impacto-esforco": ("Mapa impacto × esforço", "O ranking dos conceitos com impacto e esforço 0-100, lido por quadrante.", "metodo", ["convergence"], ["matriz-de-priorizacao"], ["decisao.ranking"]),
    "matriz-de-priorizacao": ("Matriz de priorização", "Uma linha por conceito com as células 1-5 por lente, a justificativa por célula e o total normalizado.", "metodo", ["convergence"], ["criterios-de-priorizacao"], ["decisao.matriz"]),
    "eliminados": ("Descartados fora do mapa", "Conceitos eliminados antes da matriz por violação regulatória crítica, com o motivo.", "metodo", ["convergence"], [], ["decisao.eliminados"]),
    "riscos-por-oportunidade": ("Riscos por oportunidade", "Risco regulatório, de mercado e técnico por conceito, com nível e mitigação, mais as premissas críticas declaradas.", "metodo", ["inquiry", "critique", "convergence"], ["cartoes-de-oportunidade"], ["riscos"]),
    "veredito-do-comite": ("Veredito do comitê", "A recomendação executiva, o racional, a primeira ação com o critério de sucesso, e quem avança.", "orquestrador", ["synthesis"], ["matriz-de-priorizacao"], ["recomendacao.principal", "recomendacao.racional", "recomendacao.primeira_acao", "recomendacao.criterio_de_sucesso", "recomendacao.recomendados"]),
    "ideias-descartadas": ("Ideias descartadas", "O que não avança, com o motivo sucinto.", "orquestrador", ["synthesis"], [], ["recomendacao.descartados"]),
    "plano-de-acao": ("Plano de ação", "Uma linha por conceito recomendado: ação, responsável e parceiro.", "orquestrador", ["synthesis"], [], ["recomendacao.plano_de_acao"]),
    "percurso-do-comite": ("Percurso do comitê", "O que cada fase descobriu, narrado para quem não esteve na sessão.", "sistema", ["synthesis"], [], ["bastidores"]),
    # ── ideação ──
    "recomendacao-da-ideacao": ("Recomendação da ideação", "O conceito vencedor com racional e primeira ação, e a síntese: convergências, divergências, pontos cegos e critérios de sucesso.", "orquestrador", ["synthesis"], ["ranking-de-ideias"], ["sintese"]),
    "ideias-por-lente": ("Ideias por lente", "As ideias concretas que cada participante gerou na divergência.", "metodo", ["divergence"], [], ["bastidores.ideias_por_participante"]),
    "ranking-de-ideias": ("Ranking das ideias", "O ranking por score, com impacto e viabilidade 0-100 por ideia.", "metodo", ["convergence"], ["matriz-de-decisao"], ["decisao.ranking"]),
    "matriz-de-decisao": ("Matriz de decisão", "Uma linha por ideia com as células e o total.", "metodo", ["convergence"], ["criterios-de-avaliacao"], ["decisao.matriz"]),
    "criterios-de-avaliacao": ("Critérios de avaliação", "Os critérios-guia da matriz de decisão.", "metodo", ["inquiry", "opening"], [], ["decisao.criterios"]),
    "plano-de-teste": ("Plano de teste", "A hipótese falsificável, o formato do teste, com quem, o que medir, responsáveis, recursos e riscos de adoção.", "metodo", ["inquiry"], [], ["plano"]),
    "enquadramento-da-ideacao": ("Como o problema foi enquadrado", "O resumo do enquadramento e da definição do problema.", "metodo", ["inquiry"], [], ["bastidores.resumo_problem_definition"]),
    "critica-por-pares": ("Crítica por pares", "O resumo da crítica cega e a crítica mais afiada de cada lente, atribuída.", "sistema", ["critique"], [], ["bastidores.critica_resumida", "bastidores.critica_por_participante"]),
    "decisao-da-ideacao": ("Como o time decidiu", "O resumo do racional da decisão final.", "sistema", ["convergence"], [], ["bastidores.resumo_decisao"]),
    # ── crise ──
    "enquadramento-da-crise": ("Enquadramento do cenário", "O cenário como o usuário o trouxe, a preocupação central e o recorte autorado na orquestração.", "orquestrador", ["opening"], [], ["cenario"]),
    "deliberacao-por-especialista": ("Deliberação por especialista", "Uma linha por especialista do painel: impactos, efeitos e recomendações na cadeia causal do futures wheel.", "metodo", ["inquiry", "divergence"], [], ["matriz_impacto"]),
    "leitura-transversal": ("Leitura transversal", "O que a deliberação revelou entre lentes: convergência, divergência dura, ponto cego ou tensão.", "orquestrador", ["synthesis"], ["deliberacao-por-especialista"], ["leitura_transversal"]),
    "mapa-de-impactos": ("Mapa de impactos", "De 5 a 8 impactos priorizados, classificados em horizonte × severidade com probabilidade.", "orquestrador", ["synthesis"], ["deliberacao-por-especialista"], ["mapa_impactos"]),
    "recomendacao-estrategica": ("Recomendação estratégica", "A postura, a síntese executiva, as 3 a 5 ações prioritárias, o custo de inação e a confiança.", "orquestrador", ["synthesis"], ["mapa-de-impactos"], ["recomendacao_estrategica"]),
    "percurso-da-crise": ("Percurso da simulação", "Como o cenário foi estreitado e como as lentes se comportaram.", "sistema", ["synthesis"], [], ["processo"]),
    # ── sprint ──
    "territorios": ("Territórios de solução", "Os clusters temáticos, o que agrupa cada um e as ideias que pertencem a ele.", "metodo", ["synthesis", "convergence"], [], ["territorios"]),
    "cartoes-de-conceito": ("Cards de conceito", "Um concept card por cluster detalhado: proposta de valor, tecnologia habilitadora, lógica financeira e primeiro passo.", "metodo", ["synthesis", "convergence"], ["territorios"], ["conceitos"]),
    "criterios-360": ("Critérios da avaliação 360º", "Um critério por lente avaliadora da matriz 360º.", "metodo", ["inquiry", "opening"], [], ["decisao.criterios"]),
    "ranking-de-conceitos": ("Ranking dos conceitos", "O ranking por score com impacto e viabilidade por conceito.", "metodo", ["convergence"], ["matriz-360"], ["decisao.ranking"]),
    "dispersao-de-conceitos": ("Mapa de impacto e viabilidade", "A segunda leitura do ranking, por quadrante; não possui contrato próprio.", "sistema", [], ["ranking-de-conceitos"], []),
    "matriz-360": ("Matriz de priorização 360º", "Uma linha por conceito com as células por lente e o total.", "metodo", ["convergence"], ["criterios-360"], ["decisao.matriz"]),
    "veredito-do-sprint": ("Veredito do sprint", "O conceito vencedor com a condição de avanço, o racional e os próximos passos.", "orquestrador", ["synthesis"], ["ranking-de-conceitos"], ["recomendacao"]),
    "percurso-do-sprint": ("Percurso do sprint", "Como o desafio bruto virou a pergunta de abertura, o que cada lente trouxe na divergência e o critério de agrupamento.", "sistema", ["synthesis"], [], ["processo"]),
}

# template → (módulos na ORDEM DO CONTRATO, abas na ordem de leitura com os módulos de cada uma)
LAYOUTS = {
    "readout-opportunity-committee": (
        "cabecalho-do-comite",
        ["cabecalho-do-comite", "enquadramento", "cartoes-de-oportunidade", "criterios-de-priorizacao",
         "dispersao-impacto-esforco", "matriz-de-priorizacao", "eliminados", "riscos-por-oportunidade",
         "veredito-do-comite", "ideias-descartadas", "plano-de-acao", "percurso-do-comite"],
        [
            ("recomendacao", "Recomendação", ["veredito-do-comite", "plano-de-acao", "riscos-por-oportunidade", "ideias-descartadas"]),
            ("mapa", "Mapa de oportunidades", ["criterios-de-priorizacao", "matriz-de-priorizacao", "cartoes-de-oportunidade", "eliminados", "dispersao-impacto-esforco"]),
            ("contexto", "Processo", ["enquadramento", "percurso-do-comite"]),
        ],
    ),
    "readout-ideation-workshop": (
        "cabecalho-da-ideacao",
        ["cabecalho-da-ideacao", "recomendacao-da-ideacao", "criterios-de-avaliacao", "ranking-de-ideias",
         "matriz-de-decisao", "enquadramento-da-ideacao", "ideias-por-lente", "critica-por-pares",
         "decisao-da-ideacao", "plano-de-teste", "verificacao", "experts-da-sessao"],
        [
            ("recomendacao", "Recomendação", ["recomendacao-da-ideacao"]),
            ("ideias", "Ideias", ["ideias-por-lente"]),
            ("priorizacao", "Priorização", ["ranking-de-ideias", "matriz-de-decisao", "criterios-de-avaliacao"]),
            ("plano", "Plano de ação", ["plano-de-teste"]),
            ("bastidores", "Bastidores", ["enquadramento-da-ideacao", "critica-por-pares", "decisao-da-ideacao", "verificacao", "experts-da-sessao"]),
        ],
    ),
    "readout-crisis-committee": (
        "cabecalho-da-crise",
        ["cabecalho-da-crise", "enquadramento-da-crise", "deliberacao-por-especialista", "leitura-transversal",
         "mapa-de-impactos", "recomendacao-estrategica", "percurso-da-crise"],
        [
            ("recomendacao", "Recomendação", ["recomendacao-estrategica"]),
            ("mapa", "Mapa de impactos", ["mapa-de-impactos", "leitura-transversal", "deliberacao-por-especialista"]),
            ("contexto", "Processo", ["enquadramento-da-crise", "percurso-da-crise"]),
        ],
    ),
    "readout-concept-ideation-sprint": (
        "cabecalho-do-sprint",
        ["cabecalho-do-sprint", "territorios", "cartoes-de-conceito", "criterios-360", "ranking-de-conceitos",
         "matriz-360", "veredito-do-sprint", "percurso-do-sprint", "dispersao-de-conceitos", "experts-da-sessao"],
        [
            ("recomendacao", "Recomendação", ["veredito-do-sprint", "ranking-de-conceitos"]),
            ("conceitos", "Conceitos priorizados", [["dispersao-de-conceitos", "matriz-360", "criterios-360"], "cartoes-de-conceito"]),
            ("territorios", "Territórios", ["territorios"]),
            ("bastidores", "Bastidores", ["percurso-do-sprint", "experts-da-sessao"]),
        ],
    ),
}


def _pega(ctx: dict, path: str):
    secao, _, sub = path.partition(".")
    return ctx[secao] if not sub else ctx[secao][sub]


def _poe(dest: dict, path: str, valor) -> None:
    secao, _, sub = path.partition(".")
    if not sub:
        dest[secao] = valor
    else:
        dest.setdefault(secao, OrderedDict())[sub] = valor


def _yaml_lista(xs: list[str]) -> str:
    return "[" + ", ".join(xs) + "]"


def main() -> int:
    os.makedirs(MODULOS, exist_ok=True)
    escritos: dict[str, dict] = {}
    for template, (cabecalho, ordem, abas) in LAYOUTS.items():
        with io.open(os.path.join(VA, f"{template}.context.json"), encoding="utf-8") as f:
            ctx = json.load(f, object_pairs_hook=OrderedDict)
        opcionais = list(ctx.get("_opcionais") or [])
        for slug in ordem:
            nome, desc, origem, modes, requer, paths = M[slug]
            contrato: OrderedDict = OrderedDict()
            # `_opcionais` do template vão para o módulo dono do path (sem índices).
            meus_opcionais = [p for p in opcionais if any(p == q or p.startswith(q + ".") for q in paths)]
            if meus_opcionais:
                contrato["_opcionais"] = meus_opcionais
            for p in paths:
                _poe(contrato, p, _pega(ctx, p))
            if slug in escritos and escritos[slug] != contrato:
                print(f"CONFLITO: {slug} difere entre templates", file=sys.stderr)
                return 1
            escritos[slug] = contrato
            pasta = os.path.join(MODULOS, slug)
            os.makedirs(pasta, exist_ok=True)
            with io.open(os.path.join(pasta, "contrato.json"), "w", encoding="utf-8", newline="\n") as f:
                json.dump(contrato, f, ensure_ascii=False, indent=2)
                f.write("\n")
            linhas = [
                f"nome: {nome}",
                f"descricao: >-\n  {desc}",
                f"componente: {slug}",
                f"origem: {origem}",
                f"modes: {_yaml_lista(modes)}",
                f"requer: {_yaml_lista(requer)}",
            ]
            with io.open(os.path.join(pasta, "modulo.yaml"), "w", encoding="utf-8", newline="\n") as f:
                f.write("\n".join(linhas) + "\n")
        layout = OrderedDict(
            cabecalho=cabecalho,
            modulos=ordem,
            abas=[OrderedDict(valor=v, rotulo=r, modulos=ms) for v, r, ms in abas],
        )
        with io.open(os.path.join(VA, f"{template}.layout.json"), "w", encoding="utf-8", newline="\n") as f:
            json.dump(layout, f, ensure_ascii=False, indent=2)
            f.write("\n")
    faltam = sorted(set(M) - set(escritos))
    if faltam:
        print(f"módulos declarados sem layout: {faltam}", file=sys.stderr)
        return 1
    print(f"{len(escritos)} módulos em {MODULOS}; {len(LAYOUTS)} layouts")
    return 0


if __name__ == "__main__":
    sys.exit(main())
