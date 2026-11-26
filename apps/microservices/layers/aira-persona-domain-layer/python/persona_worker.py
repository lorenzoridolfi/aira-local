"""
persona_worker.py — Construção completa de 1 persona (5 chamadas LLM).

Portado de `apps/api-personas-sinteticas-quali/services/persona.py::_worker_persona`
(linhas ~171-359) para uso pela lambda `aira-persona-generate` via este layer
de domínio.

Diferenças em relação ao original:
- A parte de fila/thread/SSE (`event_queue`, `_emit`) foi REMOVIDA — esta
  lambda processa 1 persona por invocação, não N em threads. O progresso
  granular por sub-etapa é entregue pelo callback opcional `on_etapa`
  (ver abaixo): `aira-persona-generate` passa uma função que grava a
  `sub_etapa` no Redis, e o SSE do job na api-personas lê dali.
- `db.inserir_persona(...)` foi REMOVIDO — a persistência em Postgres migrou
  para `services/persistir_personas_geradas.py` (api-personas), disparada
  pelo callback de conclusão do job. Esta função apenas retorna o dict
  `dados_completos` (mesmo shape usado por `db.inserir_persona` hoje).
- `instrucoes` segue na assinatura (o payload do job o carrega), mas desde a
  PC-13 nem ele nem `contexto_produto` vão como `tema=` do prompt de simulação:
  os dois descrevem o PÚBLICO, e viravam "pesquisa qualitativa sobre <perfil>"
  no prompt gravado. A API remonta o prompt na entrevista, e é lá que o assunto
  da pesquisa entra.

- `on_etapa` (opcional, ROLL-15): chamado com a chave da etapa ao FIM de cada
  uma das 7 etapas, nas mesmas chaves de `ETAPAS_PADRAO` (`progress.py` da
  api-personas) menos `perfis`. Sem callback, o comportamento é idêntico ao
  anterior. Exceção levantada dentro do callback é engolida: a persona vale
  mais que a barra de progresso.
- Etapas obrigatórias (narrativa, personalidade+axiomas, conhecimento+
  ignorância, âncoras+mídia) NÃO são protegidas por try/except — uma falha
  nelas propaga a exceção para o chamador (a lambda decide como marcar a
  persona como `erro` no Redis). Etapas opcionais (resumo, prompt de
  simulação) continuam toleradas via try/except, exatamente como no
  original.
"""

from datetime import datetime
from typing import Any, Callable, Dict, Optional


def construir_persona(
    perfil: Dict[str, Any],
    grupo: Optional[str],
    grupo_id: Optional[str],
    user_id: Optional[str],
    contexto_produto: Optional[str],
    *,
    camada,
    instrucoes: Optional[str] = None,
    on_etapa: Optional[Callable[[str], None]] = None,
) -> Dict[str, Any]:
    """
    Constrói 1 persona completa a partir de um perfil básico (Etapa 2).

    Cópia fiel de `_worker_persona` (`services/persona.py:171-359`), sem a
    parte de fila/thread/persistência (ver docstring do módulo).

    Args:
        perfil: perfil básico (saída de `gerador_personas.gerar_perfis_basicos`).
        grupo, grupo_id, user_id: contexto do job — não usados para computar
            `dados_completos` (esses campos vivem no `meta` do job, ver
            design.md::Data Models), aceitos aqui só para manter a mesma
            superfície de chamada do worker original.
        contexto_produto: contexto de produto/serviço; carimbado nos dados
            (`contexto_produto_servico`), não vai como `tema` (PC-13).
        camada: instância de `CamadaPsicografica`.
        instrucoes: instruções do job; aceitas pela superfície de chamada, não
            vão ao prompt de simulação (PC-13).
        on_etapa: callback opcional `(chave_da_etapa) -> None`, chamado ao fim
            de cada etapa (ROLL-15).

    Returns:
        dict `dados_completos` (mesmo shape de `persona.py:299-321`).

    Raises:
        Exception: se uma etapa obrigatória (narrativa, personalidade+axiomas,
            conhecimento+ignorância, âncoras+mídia) falhar — propagada sem
            tratamento, cabe ao chamador decidir como registrar o erro.
    """
    from camada_psicografica import generate_psychological_profile, _MOTIVACOES, RandomizationUtil

    def _etapa(chave: str) -> None:
        """Notifica o fim de uma etapa. NUNCA propaga erro do callback.

        O callback grava no Redis; se o Redis estiver instável, perder a barra de
        progresso é aceitável, perder a persona já construída não é.
        """
        if on_etapa is None:
            return
        try:
            on_etapa(chave)
        except Exception as e:  # noqa: BLE001
            print(f"  ⚠️ Callback de progresso falhou na etapa {chave}: {e}")

    nome = perfil.get("nome_completo", "Persona")

    # ── 0. Perfil de voz (sem LLM — estático) — falha tolerada ──
    perfil_voz = {}
    try:
        perfil_voz = camada.perfil_voz(
            idade=perfil.get("idade", 30),
            genero=perfil.get("genero", ""),
            escolaridade=perfil.get("escolaridade", ""),
            classe_social=perfil.get("classe_social", ""),
        )
    except Exception:
        pass

    _etapa("voz")

    # Injeta perfil_voz no perfil acumulado para prompts v3 que o usam
    perfil_acc = {**perfil, "perfil_voz": perfil_voz}

    # ── 1. Motivação JTBD (sem LLM) ──
    motivacao_key = RandomizationUtil.randomize_list_field(list(_MOTIVACOES.keys()))
    motivacao_jtbd = {"chave": motivacao_key, "descricao": _MOTIVACOES.get(motivacao_key, "")}
    perfil_acc["motivacao_jtbd"] = motivacao_jtbd

    # ── 2. Narrativa (LLM call 1) — obrigatória ──
    narrativa = camada.criar_narrativa(perfil_acc, {}, completar_campos=True)
    perfil_acc["narrativa"] = narrativa
    _etapa("narrativa")

    # ── 3. Personalidade + Axiomas (LLM call 2) — obrigatória ──
    big_five = generate_psychological_profile()["personality"]
    personalidade_axiomas = camada.gerar_personalidade_e_axiomas(perfil_acc, big_five)
    personalidade = personalidade_axiomas.get("personalidade", {})
    axiomas = personalidade_axiomas.get("axiomas", {})
    perfil_acc["personalidade"] = personalidade
    perfil_acc["axiomas"] = axiomas
    _etapa("personalidade_axiomas")

    # ── 4. Conhecimento + Ignorância (LLM call 3) — obrigatória ──
    conhecimento_ignorancia = camada.gerar_conhecimento_e_ignorancia(perfil_acc)
    conhecimento = conhecimento_ignorancia.get("conhecimento", {})
    mapa_ignorancia = conhecimento_ignorancia.get("mapa_ignorancia", {})
    perfil_acc["conhecimento"] = conhecimento
    perfil_acc["mapa_ignorancia"] = mapa_ignorancia
    _etapa("conhecimento_ignorancia")

    # ── 5. Âncoras + Mídia (LLM call 4) — obrigatória ──
    ancoras_midia = camada.gerar_ancoras_e_hierarquia_midia(perfil_acc)
    ancoras = ancoras_midia.get("ancoras", {})
    hierarquia_midia = ancoras_midia.get("hierarquia_midia", {})
    perfil_acc["ancoras"] = ancoras
    perfil_acc["hierarquia_midia"] = hierarquia_midia
    _etapa("ancoras_midia")

    # Monta identidade e enriquecimento para resumo e prompt
    enriquecimento = {
        "perfil_voz": perfil_voz,
        "ancoras_contexto": ancoras,
        "mapa_ignorancia": mapa_ignorancia,
        "hierarquia_midia": hierarquia_midia,
    }

    identity_core = {
        "narrative_bio": narrativa,
        "psychometrics": personalidade,
        "axioms": axiomas,
        "knowledge_domain": conhecimento,
    }

    identidade = {
        "metadata": {
            "version": "3.0",
            "model_base": camada.model,
            "last_updated": datetime.now().isoformat(),
            "source": "perfil_etapa_2",
        },
        "identity_core": identity_core,
    }

    # ── 6. Resumo (LLM call 5) — opcional, falha tolerada ──
    resumo_persona = None
    try:
        resumo_persona = camada.gerar_resumo_persona(perfil, identity_core, enriquecimento)
    except Exception as e:
        print(f"  ⚠️ Resumo falhou para {nome}: {e}")
    _etapa("resumo")

    # ── 7. Prompt de simulação (sem LLM — template) — opcional, falha tolerada ──
    prompt_simulacao = None
    try:
        # Sem `tema` (PC-13): `instrucoes`/`contexto_produto` descrevem o PÚBLICO, não o
        # assunto da pesquisa, e viravam "pesquisa qualitativa sobre <perfil>" no prompt.
        # A pesquisa ainda não existe aqui; o assunto chega na entrevista, que remonta
        # o prompt na API.
        prompt_simulacao = camada.gerar_prompt_simulacao(
            perfil, enriquecimento,
            identidade=identity_core, resumo_persona=resumo_persona,
        )
    except Exception as e:
        print(f"  ⚠️ Prompt de simulação falhou para {nome}: {e}")
    _etapa("prompt")

    # ── Monta dados_completos (mesmo shape de persona.py:299-321) ──
    descricao = perfil.get("descricao", "")
    dados_completos = {
        "identidade_completa": identidade,
        "narrativa": narrativa,
        "personalidade": personalidade,
        "axiomas": axiomas,
        "conhecimento": conhecimento,
        "mapa_ignorancia": mapa_ignorancia,
        "perfil_basico": perfil,
        "descricao_contextual": descricao,
        "nome_grupo": perfil.get("nome_grupo"),
        "resumo_grupo": perfil.get("resumo_grupo"),
        "contexto_produto_servico": perfil.get("contexto_produto_servico"),
        "ganhos": perfil.get("ganhos", []),
        "dores": perfil.get("dores", []),
        "necessidades": perfil.get("necessidades", []),
        "tipo_publico": perfil.get("tipo_publico", "B2C"),
        "atributos_comportamentais": perfil.get("atributos_comportamentais", []),
        "atributos_definidos": perfil.get("atributos_definidos"),
        "motivacao_jtbd": motivacao_jtbd,
        "arco_na_categoria": narrativa.get("arco_na_categoria", []),
        "episodio_marcante_categoria": narrativa.get("episodio_marcante_categoria"),
        "calibracao": enriquecimento,
    }

    if isinstance(resumo_persona, dict):
        dados_completos["resumo_persona"] = resumo_persona
    if prompt_simulacao and isinstance(prompt_simulacao, str):
        dados_completos["prompt_simulacao"] = prompt_simulacao

    return dados_completos
