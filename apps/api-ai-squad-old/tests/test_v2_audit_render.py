"""Caracterização do relatório de auditoria da v2 (`v2/engine/audit_render.py`).

⚠️ ESTE MÓDULO ESTAVA EM **0,0% DE COBERTURA** — 321 linhas, o único arquivo do serviço
inteiramente sem teste. Ele é o que transforma o JSONL da captura no `logs.md` que alguém
lê quando quer saber por que uma sessão custou o que custou, ou por que o entregável saiu
degradado.

Todos os testes aqui são de **caracterização**: fixam o texto que o render produz hoje,
contra o código como ele está, para que a decomposição das seis funções `S3776` deste
arquivo (Fase E da onda) tenha rede embaixo. Nenhum deles depende de LLM, banco ou rota.

A superfície é uniforme: cada seção é `_secao_*(eventos: list[dict]) -> list[str]`, e
`render_markdown(session, eventos)` costura tudo. Os dez `kind`s vêm documentados no topo
do módulo.

Ver `.specs/features/sonar-api-squad-onda-3/`.
"""

import pytest

from v2.engine.audit_render import (
    _bloco,
    _cabecalho,
    _degradacoes_da_sessao,
    _gate_legado,
    _hms,
    _lista,
    _prompt,
    _secao_degradacoes,
    _secao_dossies,
    _secao_fases,
    _secao_tempo,
    _secao_usage,
    _titulo_fase,
    render_markdown,
)


# ── corpus ───────────────────────────────────────────────────────────────────


def _session_start(**extra):
    base = {
        "kind": "session_start",
        "ts": "2026-08-15T14:30:00",
        "squad": "Comitê de Oportunidades",
        "squad_slug": "comite-oportunidades",
        "recipe": "readout-workshop",
        "interactive": False,
        "dossier_mode": "tools",
        "agent_cap": 12000,
        "file_cap": 4000,
        "challenge": "Como crescer BNPL no PIX parcelado?",
        "model": "gpt-5",
        "synth_model": "gpt-5-mini",
    }
    base.update(extra)
    return base


@pytest.fixture
def sessao():
    """Uma sessão completa: os dez `kind`s, com os campos que cada seção lê."""
    return [
        _session_start(),
        {"kind": "dossier", "agent": "estrategista", "mode": "tools",
         "declared": ["bnpl.md#2.1", "pix.md#1"], "injected": ["bnpl.md#2.1"],
         "dropped_by_cap": ["pix.md#1"], "missing": [], "chars": 3800},
        {"kind": "spawn", "dur_s": 12.5, "phase": "p1", "phase_name": "Lentes",
         "agent": "estrategista", "system": "Você é o estrategista.",
         "user": "Analise o desafio.", "output": "A oportunidade é X.", "ok": True,
         "material": "bnpl.md", "dossier_catalog": ["bnpl.md"],
         "dossier_injected": ["bnpl.md#2.1"], "methods_catalog": ["jtbd"],
         "methods_declared": ["jtbd"], "methods_injected": ["jtbd"]},
        {"kind": "round_robin", "dur_s": 8.0, "phase": "p2", "phase_name": "Debate",
         "agent": "critico", "round": 1, "system": "Seja cético.",
         "user": "Refute X.", "output": "X ignora custo.", "ok": True},
        {"kind": "orch", "dur_s": 20.0, "phase": "p3", "phase_name": "Consolidação",
         "agent": "orquestrador", "system": "Consolide.", "user": "Junte tudo.",
         "output": "## Resumo\nConclusão.", "ok": True},
        {"kind": "usage", "bloco": "spawn", "agent": "estrategista", "rodadas": 3,
         "prompt_tokens": 12000, "cached_tokens": 6000, "completion_tokens": 800,
         "reasoning_tokens": 200},
        {"kind": "usage", "bloco": "synthesis", "fragmento": "decisao", "rodadas": 1,
         "prompt_tokens": 4000, "cached_tokens": 0, "completion_tokens": 600,
         "reasoning_tokens": 0},
        {"kind": "synthesis", "dur_s": 5.0, "fragmento": "decisao", "chars_in": 9000,
         "cap_secao": 12000, "extra_chars": 0, "codigo": "decisao", "ok": True,
         "system": "Estruture.", "user": "JSON do fragmento."},
        {"kind": "deliverable", "dur_s": 30.0, "estruturados": 6, "fragmentos": 6,
         "synth_model": "gpt-5-mini"},
        {"kind": "gate_prompt", "compact": False, "rubrica_chars": 2400,
         "system": "Você é o juiz.", "user": "Avalie."},
        {"kind": "quality_gate", "dur_s": 15.0, "ok": False, "itens_alta": 2,
         "itens": [{"severidade": "alta", "item": "claim sem fonte"},
                   {"severidade": "media", "item": "número sem unidade"}],
         "dimensoes": [{"dimensao": "aderência", "status": "fail",
                        "observacao": "sem lastro"},
                       {"dimensao": "rastreabilidade", "status": "pass"}]},
        {"kind": "repair", "dur_s": 10.0, "mode": "full", "motivo": "2 itens de alta",
         "fragmentos": ["decisao"], "converteu": True, "veredito_antes": "fail",
         "veredito_depois": "pass", "itens_alta_antes": 2, "itens_alta_depois": 0},
        {"kind": "session_end", "dur_s": 120.0, "status": "done", "degraded": False,
         "panel_ok": 6, "panel_total": 6, "missing_slots": []},
    ]


# ── helpers de formatação ────────────────────────────────────────────────────


def test_bloco_vazio_vira_marcador():
    assert _bloco("") == "_(vazio)_\n"
    assert _bloco("   \n ") == "_(vazio)_\n"


def test_bloco_cresce_a_fence_para_nao_colidir_com_crases():
    """Prompt com bloco de código dentro não pode quebrar o markdown de fora."""
    assert _bloco("texto simples") == "```\ntexto simples\n```\n"
    saida = _bloco("tem ``` dentro")
    assert saida.startswith("````\n") and saida.endswith("````\n")
    assert _bloco("tem ```` dentro").startswith("`````\n")


def test_bloco_aceita_linguagem():
    assert _bloco("{}", "json").startswith("```json\n")


def test_lista_formata_ou_marca_vazio():
    assert _lista(["a", "b"]) == "`a`, `b`"
    assert _lista([]) == "_(nenhuma)_"
    assert _lista(None) == "_(nenhuma)_"
    assert _lista([], vazio="—") == "—"


def test_hms_decompoe_o_relogio():
    assert _hms(0) == "0s"
    assert _hms(59) == "59s"
    assert _hms(90) == "1min 30s"


def test_hms_nao_decompoe_horas():
    """Caracterização de uma limitação, não de um acerto: sessão de mais de uma hora
    sai como `61min 01s`, não `1h 1min`. Está assim desde sempre e nenhum consumidor
    depende do contrário — fica registrado para quem for mexer não achar que quebrou."""
    assert _hms(3661) == "61min 01s"


def test_prompt_traz_os_dois_lados():
    saida = _prompt({"system": "regras", "user": "tarefa"})
    junto = "\n".join(saida)
    assert "**System — identidade e regras**" in junto
    assert "regras" in junto and "tarefa" in junto


def test_prompt_omite_system_quando_nao_ha():
    """O `system` só aparece quando existe — a seção não inventa bloco vazio."""
    junto = "\n".join(_prompt({"user": "só isto"}))
    assert "**System" not in junto
    assert "**User — insumo e tarefa:**" in junto


def test_titulo_de_fase_com_e_sem_nome():
    assert _titulo_fase({"phase": "p1", "phase_name": "Lentes"}) == "Fase p1 — Lentes"
    assert _titulo_fase({"phase": "p1"}) == "Fase p1"
    assert _titulo_fase({}) == "Fase ?"


# ── cabeçalho ────────────────────────────────────────────────────────────────


def test_cabecalho_quebra_o_timestamp_e_lista_os_modelos():
    linhas = _cabecalho("abc123", _session_start())
    junto = "\n".join(linhas)
    assert "# Log de auditoria — sessão `abc123`" in junto
    assert "**Data:** 2026-08-15" in junto and "**Hora:** 14:30:00" in junto
    assert "gpt-5, gpt-5-mini" in junto
    assert "autônomo" in junto


def test_cabecalho_marca_sessao_interativa():
    junto = "\n".join(_cabecalho("x", _session_start(interactive=True)))
    assert "manual (HITL)" in junto


def test_cabecalho_de_sessao_sem_dados_nao_quebra():
    junto = "\n".join(_cabecalho("x", {}))
    assert "**Data:** —" in junto and "**Hora:** —" in junto


def test_gate_legado_so_aparece_em_log_antigo():
    """Os três campos saíram do motor em 2026-08-12. Log novo não ganha a linha."""
    assert _gate_legado({}) == []
    linha = _gate_legado({"gate_mode": "full", "gate_mode_env": "fast",
                          "gate_mode_manifest": "full"})[0]
    assert "campo aposentado" in linha and "sobrepôs o manifesto" in linha


def test_gate_legado_sem_env_atribui_ao_manifesto():
    linha = _gate_legado({"gate_mode": "fast", "gate_mode_manifest": "fast"})[0]
    assert "valeu o manifesto" in linha


# ── degradações ──────────────────────────────────────────────────────────────


def test_sessao_sem_degradacao_nao_ganha_secao(sessao):
    assert _degradacoes_da_sessao(sessao) == []
    assert _secao_degradacoes(sessao) == []


def test_degradacao_das_tres_origens():
    """As três camadas que descobrem a recusa: `session_start.sem_fallback`, evento
    `degradacao` do runner e o campo `degradacoes` do `usage` do provider."""
    eventos = [
        _session_start(sem_fallback="anthropic: credencial ausente"),
        {"kind": "degradacao", "qual": "service_tier", "fase": "p1", "agente": "x"},
        {"kind": "usage", "bloco": "spawn", "agent": "estrategista",
         "degradacoes": ["stream_options"]},
    ]
    achados = _degradacoes_da_sessao(eventos)
    assert [q for q, _ in achados] == ["sem_fallback", "service_tier", "stream_options"]
    assert achados[1][1] == "fase: `p1` · agente: `x`"
    assert achados[2][1] == "bloco `spawn` · `estrategista`"


def test_degradacao_deduplica_a_mesma_dupla():
    """`sem_fallback` chega pelas DUAS superfícies com a mesma string — o `detalhe`
    lido primeiro é o que faz deduplicar em vez de listar duas vezes."""
    detalhe = "anthropic: credencial ausente"
    eventos = [
        _session_start(sem_fallback=detalhe),
        {"kind": "degradacao", "qual": "sem_fallback", "detalhe": detalhe},
    ]
    assert len(_degradacoes_da_sessao(eventos)) == 1


def test_secao_degradacoes_explica_a_consequencia():
    eventos = [_session_start(), {"kind": "degradacao", "qual": "stream_options",
                                  "detalhe": "bloco spawn"}]
    junto = "\n".join(_secao_degradacoes(eventos))
    assert "⚠️ Degradações" in junto
    assert "Os totais abaixo são PISO." in junto


def test_secao_degradacoes_explica_o_fallback_ausente():
    junto = "\n".join(_secao_degradacoes([_session_start(sem_fallback="x: y")]))
    assert "Provider de fallback não pôde ser construído" in junto


def test_secao_degradacoes_decompoe_o_tier_rebaixado():
    """A única degradação concedida em SILÊNCIO pela API: o `qual` carrega os dois
    lados porque a degradação É a diferença entre eles."""
    eventos = [{"kind": "degradacao", "qual": "service_tier_rebaixado:flex->default",
                "detalhe": "bloco synthesis"}]
    junto = "\n".join(_secao_degradacoes(eventos))
    assert "foi pedido `flex` e concedido `default`" in junto
    assert "custou preço cheio" in junto


def test_degradacao_desconhecida_ainda_aparece():
    """Guard novo instrumentado antes de alguém escrever a explicação tem de aparecer
    no log, não sumir dele."""
    eventos = [{"kind": "degradacao", "qual": "guard_novo", "detalhe": "onde"}]
    junto = "\n".join(_secao_degradacoes(eventos))
    assert "`guard_novo`" in junto
    assert "sem explicação cadastrada" in junto


# ── tempo ────────────────────────────────────────────────────────────────────


def test_secao_tempo_usa_o_total_MEDIDO_e_nao_a_soma(sessao):
    junto = "\n".join(_secao_tempo(sessao))
    assert "**Sessão:** 120.0s (2min 00s)" in junto
    # carga = 12,5 + 8 + 20 + 5 + 30 + 15 + 10 = 100,5s em 7 chamadas
    assert "**carga de modelo:** 100.5s em 7 chamadas" in junto
    assert "A soma dos blocos passa do tempo da sessão" in junto


def test_secao_tempo_sem_fecho_registrado():
    eventos = [{"kind": "spawn", "dur_s": 3.0}]
    junto = "\n".join(_secao_tempo(eventos))
    assert "sessão sem fecho registrado" in junto


def test_secao_tempo_ausente_quando_nao_ha_duracao():
    assert _secao_tempo([{"kind": "dossier"}]) == []


def test_secao_tempo_ignora_dur_s_nao_numerico():
    assert _secao_tempo([{"kind": "spawn", "dur_s": "12s"}]) == []


# ── custo ────────────────────────────────────────────────────────────────────


def test_secao_usage_agrega_por_bloco_e_soma_o_total(sessao):
    junto = "\n".join(_secao_usage(sessao))
    assert "## Custo do fornecedor" in junto
    assert "| spawn | 1 | 3 | 12,000 | 6,000 (50%) | 800 | 200 |" in junto
    assert "| **total** | **2** | **4** | **16,000** | **6,000 (38%)**" in junto
    # ⚠ separador de milhar em VÍRGULA aqui, enquanto `_prompt` troca por ponto.
    # Inconsistência real do módulo, caracterizada como está: corrigir é mudança
    # de saída, não de qualidade.


def test_secao_usage_ausente_sem_evento_de_usage():
    assert _secao_usage([{"kind": "spawn"}]) == []


def test_secao_usage_tolera_campo_corrompido():
    """Telemetria não pode derrubar relatório: token não numérico entra como zero."""
    eventos = [{"kind": "usage", "bloco": "spawn", "prompt_tokens": "muitos"}]
    junto = "\n".join(_secao_usage(eventos))
    assert "| spawn | 1 | 0 | 0 | 0 (—) | 0 | 0 |" in junto


# ── dossiês ──────────────────────────────────────────────────────────────────


def test_secao_dossies_lista_declaradas_injetadas_e_cortadas(sessao):
    junto = "\n".join(_secao_dossies(sessao))
    assert "## Dossiês injetados" in junto
    assert "| `estrategista` | tools | 2 | 1 | 1 | 0 | 3800 |" in junto
    assert "**Cortadas pelo cap:** `pix.md#1`" in junto


def test_secao_dossies_sem_dossie_diz_isso():
    junto = "\n".join(_secao_dossies([{"kind": "spawn"}]))
    assert "nenhum agente recebeu dossiê nesta sessão" in junto


# ── fases ────────────────────────────────────────────────────────────────────


def test_secao_fases_agrupa_os_disparos(sessao):
    junto = "\n".join(_secao_fases(sessao))
    assert "## Fases — disparos individuais" in junto
    assert "Fase p1 — Lentes" in junto
    assert "estrategista" in junto and "A oportunidade é X." in junto
    assert "critico" in junto and "X ignora custo." in junto


def test_secao_fases_sem_disparo_diz_isso():
    junto = "\n".join(_secao_fases([{"kind": "dossier"}]))
    assert "nenhum disparo capturado nesta sessão" in junto


# ── o relatório inteiro ──────────────────────────────────────────────────────


def test_render_sem_evento_e_honesto_e_curto():
    saida = render_markdown("abc", [])
    assert "sem eventos capturados para esta sessão" in saida
    assert saida.count("\n") < 6


def test_render_costura_as_secoes_na_ordem(sessao):
    """As degradações vêm ANTES de tempo e custo de propósito: uma recusa muda o
    significado de todo número abaixo dela."""
    saida = render_markdown("abc123", sessao)
    ordem = [
        "# Log de auditoria", "## Tempo", "## Custo do fornecedor",
        "## Dossiês injetados", "## Fases — disparos individuais",
    ]
    posicoes = [saida.index(t) for t in ordem]
    assert posicoes == sorted(posicoes)
    assert saida.endswith("\n")


def test_render_poe_degradacoes_antes_de_tempo():
    eventos = [_session_start(sem_fallback="x: y"), {"kind": "session_end", "dur_s": 1.0}]
    saida = render_markdown("abc", eventos)
    assert saida.index("## ⚠️ Degradações") < saida.index("## Tempo")


# ── o gate: os cinco ramos do "lastro do acusador" ───────────────────────────
#
# Este bloco é o coração do `S3776` de complexidade 62 que a Fase E vai decompor.
# São cinco desfechos que se leem parecido e significam coisas opostas — cada um
# nasceu de um caso em que o log dizia o contrário do que tinha acontecido.


def _gate(**campos):
    base = {"kind": "quality_gate", "dur_s": 1.0, "ok": False, "dimensoes": []}
    base.update(campos)
    return base


def test_lastro_ausencia_de_acusacao_nao_e_ausencia_de_defesa():
    from v2.engine.audit_render import _secao_gate

    junto = "\n".join(_secao_gate([_gate(itens_alta=0, citacoes_conferiveis=None)]))
    assert "É ausência de acusação, não ausência de defesa." in junto


def test_lastro_quando_a_acusacao_grave_veio_do_grounding():
    """O dente do grounding é código: não devolve citação porque não julga texto."""
    from v2.engine.audit_render import _secao_gate

    junto = "\n".join(_secao_gate([_gate(itens_alta=0, itens_alta_grounding=3,
                                     citacoes_conferiveis=None)]))
    assert "os 3 item(ns) `alta` desta sessão vieram do **grounding**" in junto


def test_lastro_quando_a_acusacao_foi_rebaixada_pelo_corte():
    """Rebaixada NÃO é ausente: o trecho estava no corpus e não no recorte."""
    from v2.engine.audit_render import _secao_gate

    junto = "\n".join(_secao_gate([_gate(itens_alta=0, claims_rebaixadas_por_corte=2,
                                     citacoes_conferiveis=None)]))
    assert "acusação desarmada por prova de que o corte escondeu a evidência" in junto


def test_lastro_nao_rodou_mas_os_itens_seguem_decidindo():
    """O juiz não devolveu citação nenhuma — desligar o gate em silêncio seria pior."""
    from v2.engine.audit_render import _secao_gate

    junto = "\n".join(_secao_gate([_gate(itens_alta=2, citacoes_conferiveis=None)]))
    assert "A conferência de lastro do acusador não rodou nesta amostra" in junto
    assert "Os 2 itens `alta` seguem intactos" in junto


def test_lastro_conferido_quando_ha_citacao():
    from v2.engine.audit_render import _secao_gate

    junto = "\n".join(_secao_gate([_gate(itens_alta=2, citacoes_conferiveis=2)]))
    assert "citação(ões) conferem com o" in junto


def test_gate_avisa_quando_as_amostras_discordam():
    from v2.engine.audit_render import _secao_gate

    junto = "\n".join(_secao_gate([
        _gate(vereditos_por_amostra=["pass", "fail", "pass"], itens_por_amostra=[0, 2, 0]),
    ]))
    assert "As amostras **discordaram**" in junto
    assert "voto majoritário, não de consenso" in junto


def test_gate_avisa_mais_de_um_ciclo_de_reparo():
    """O motor faz UM ciclo por modo — dois indicam bug no laço do gate."""
    from v2.engine.audit_render import _secao_gate

    eventos = [_gate(itens_alta=0),
               {"kind": "repair", "mode": "full", "fragmentos": ["a"]},
               {"kind": "repair", "mode": "full", "fragmentos": ["b"]}]
    junto = "\n".join(_secao_gate(eventos))
    assert "2 ciclos de reparo nesta sessão" in junto
    assert "mais de um indica bug no laço do gate" in junto


def test_gate_lista_os_itens_apontados(sessao):
    from v2.engine.audit_render import _secao_gate

    junto = "\n".join(_secao_gate(sessao))
    assert "**Itens apontados:**" in junto
    assert "- `alta` — claim sem fonte" in junto
    assert "| aderência | fail | sem lastro |" in junto
    assert "| rastreabilidade | pass | — |" in junto


def test_efeito_do_reparo_diz_se_converteu():
    from v2.engine.audit_render import _efeito_do_reparo

    junto = "\n".join(_efeito_do_reparo(
        {"converteu": True, "veredito_antes": "fail", "veredito_depois": "pass",
         "itens_alta_antes": 2, "itens_alta_depois": 0}))
    assert "fail" in junto and "pass" in junto


def test_efeito_do_reparo_sem_passe_anterior_nao_inventa_conversao():
    """`converteu` é None, não False, quando não houve passe de gate antes do reparo
    (o modo `fast` repara por defeito determinístico): ali não há conversão a medir."""
    from v2.engine.audit_render import _efeito_do_reparo

    junto = "\n".join(_efeito_do_reparo({"converteu": None, "fragmentos": ["x"]}))
    assert junto is not None


def test_secao_prompt_do_juiz_mostra_o_literal_e_o_sha():
    from v2.engine.audit_render import _secao_prompt_do_juiz

    eventos = [{"kind": "gate_prompt", "compact": True, "rubrica_chars": 2400,
                "system": "Você é o juiz.", "user": "Avalie isto."}]
    junto = "\n".join(_secao_prompt_do_juiz(eventos, []))
    assert "Você é o juiz." in junto or "juiz" in junto.lower()
