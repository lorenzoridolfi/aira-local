"""
Renderiza a captura de auditoria (JSONL de engine/audit.py) num logs.md legível.

Separado de engine/audit.py de propósito: o formato do relatório evolui sem
re-rodar sessão. O que este arquivo entrega e o zip de fases (SquadFilesView.
downloadAll) NÃO tem: o prompt efetivo de cada disparo, as slices de dossiê
que entraram (e as que o cap cortou), o modelo e a duração por disparo, e o
veredito do gate por dimensão. NÃO repete o texto consolidado das fases — isso
o zip já dá.

Os sete `kind`s gravados pelo runner (engine/runner.py): session_start,
dossier, spawn, round_robin, orch, quality_gate, session_end. Os outros dois,
"deliverable" e "repair", vêm de engine/deliverable.py — o primeiro cronometra a
estruturação e o segundo explica o que aconteceu entre um passe de verificação e
o seguinte.

Um décimo, "usage", vem de llm/provider.py e é o único que não é do motor: é o
que o FORNECEDOR cobrou (tokens de entrada, quantos vieram do cache, tokens de
saída e de raciocínio) mais a contagem de RODADAS. Ele existe porque o resto do
log descreve o que o motor mandou, e o motor não sabe o que a API cobrou — nem
que a 2ª rodada do laço de ferramenta reenvia o prompt inteiro.

Mais três, de 2026-08-10, que fecham buracos que este arquivo tinha:

· **"synthesis"** (engine/deliverable.py) e **"gate_prompt"** (engine/verification.py)
  são o achado F1: `system`/`user` eram gravados para `spawn` e `orch` e para
  mais ninguém. O bloco que a seção de tempo aponta como ~47% da sessão — a
  estruturação e o juiz — vinha ao log **sem o prompt**, e portanto sem como
  medir, reconstruir ou comparar. As duas seções novas aqui embaixo são o
  literal (o que o modelo leu) e o `sha` (isto ainda é o mesmo prompt?).
· **"degradacao"** (engine/runner.py), mais os campos `degradacoes` no `usage` e
  `sem_fallback` no `session_start`, são o outro lado: o log inteiro descreve o
  que o motor ANUNCIOU, e um guard fail-soft desligava o caminho anunciado sem
  deixar rastro. Foi assim que a retenção de 24h do cache ficou inerte desde que
  nasceu. A seção de degradações vem ANTES de tudo de propósito: uma recusa
  muda o significado de todo número abaixo dela.

Sobre tempo: `dur_s` existe em todo evento que faz chamada de LLM, e o resumo do
cabeçalho o decompõe. Somar os `dur_s` NÃO dá o total da sessão — com
CREW_MAX_WORKERS>1 os spawns de uma fase se sobrepõem (medido em 0a94fda9c127:
593s de soma contra 561s de parede) —, então o total vem medido do
`session_end`, e a soma aparece ao lado como carga de modelo.
"""

from __future__ import annotations


# O selo de disparo que falhou, repetido em três cabeçalhos (`python:S1192`).
# Constante e não literal solto porque os três TÊM de sair iguais: um deles
# divergindo faria a leitura do log tratar duas falhas como coisas diferentes.
_FALHOU = " · **falhou**"


def _bloco(texto: str, lang: str = "") -> str:
    """Texto longo em fence, sem quebrar o markdown de fora.

    Um prompt de milhares de chars pode conter crases (código, JSON de
    exemplo); a fence cresce até não colidir com nenhuma sequência de crases
    já presente no corpo.
    """
    corpo = (texto or "").rstrip()
    if not corpo:
        return "_(vazio)_\n"
    fence = "```"
    while fence in corpo:
        fence += "`"
    return f"{fence}{lang}\n{corpo}\n{fence}\n"


def _lista(refs, vazio: str = "_(nenhuma)_") -> str:
    refs = list(refs or [])
    return ", ".join(f"`{r}`" for r in refs) if refs else vazio


def _prompt(e: dict) -> list[str]:
    """Os DOIS lados do prompt: system e user.

    O log mostrava só o `user` sob o rótulo "Prompt efetivo" — e o system, que
    carrega a persona do agente (a lente), o contexto de domínio do time, a
    regra de rastreabilidade e o teto de palavras, ficava invisível. Quem
    revisava concluía que a lente não estava sendo injetada quando estava
    (revisão do designer, 2026-08-05, itens 6 e 10). "Efetivo" agora quer
    dizer efetivo: os dois blocos que foram ao provider, nesta ordem.
    """
    sistema = e.get("system")
    out: list[str] = []
    if sistema:
        out += [
            f"**System — identidade e regras** ({len(sistema):,} chars):".replace(",", "."),
            "", _bloco(sistema),
        ]
    out += ["**User — insumo e tarefa:**", "", _bloco(e.get("user", ""))]
    return out


def _gate_legado(ini: dict) -> list[str]:
    """A linha do modo do gate, só para log ANTERIOR a 2026-08-12.

    O gate tinha dois modos (`fast`/`full`) e um env que sobrepunha o manifesto;
    os três campos saíram do motor junto com a feature. Renderizá-los quando
    existem mantém os logs velhos legíveis — é para eles que o audit existe —, e
    omiti-los quando não existem evita uma linha "—" em toda sessão nova.
    """
    if "gate_mode" not in ini and "gate_mode_env" not in ini:
        return []
    env = str(ini.get("gate_mode_env") or "").strip()
    manifesto = str(ini.get("gate_mode_manifest") or "").strip()
    origem = (
        f"`{env}` (sobrepôs o manifesto: `{manifesto or 'não declarado'}`)" if env
        else f"_(vazio)_ — valeu o manifesto: `{manifesto or 'não declarado'}`"
    )
    return [
        f"- **Modo do gate _(campo aposentado)_:** {ini.get('gate_mode', '—')} · "
        f"**CREW_GATE_MODE:** {origem}"
    ]


def _cabecalho(session: str, ini: dict) -> list[str]:
    ts = str(ini.get("ts", ""))
    data, _, hora = ts.partition("T")
    modelos = sorted({m for m in (ini.get("model"), ini.get("synth_model")) if m})
    return [
        f"# Log de auditoria — sessão `{session}`",
        "",
        f"**Data:** {data or '—'} · **Hora:** {hora or '—'} · "
        f"**Modelo(s) do disparo:** {', '.join(modelos) or '—'}",
        "",
        f"- **Squad:** {ini.get('squad', '—')} (`{ini.get('squad_slug', '—')}`)",
        f"- **Receita:** {ini.get('recipe', '—')}",
        f"- **Modo da sessão:** {'manual (HITL)' if ini.get('interactive') else 'autônomo'}",
        *_gate_legado(ini),
        f"- **CREW_DOSSIER_MODE:** `{ini.get('dossier_mode', '—')}` · "
        f"**cap por agente:** {ini.get('agent_cap', '—')} chars · "
        f"**cap por slice:** {ini.get('file_cap', '—')} chars",
        f"- **Desafio:** {ini.get('challenge', '—')}",
        "",
    ]


# O que cada degradação SIGNIFICA para quem lê o resto do log. O `qual` cru
# ("stream_options") não responde a pergunta que se faz ao encontrá-lo — "e daí?"
# —, e sem a consequência escrita o leitor ou ignora a linha ou inventa uma.
#
# Um `qual` fora desta tabela renderiza mesmo assim, com o nome cru e sem
# consequência: guard novo instrumentado antes de alguém escrever a explicação
# tem de aparecer no log, não sumir dele.
_DEGRADACOES = {
    "prompt_cache_retention": (
        "retenção longa do cache de prefixo",
        "o SDK instalado recusou o campo e valeu a retenção padrão (minutos, não "
        "24h). A coluna **Em cache** abaixo mede um cache de vida curta — comparar "
        "com uma sessão de horas antes mede a expiração, não o prompt.",
    ),
    "service_tier": (
        "tier de fila (`flex`, metade do preço)",
        "o provider recusou o campo e a chamada foi refeita no tier padrão. A "
        "conta desta sessão veio pelo **dobro** do que foi pedido — é a única "
        "degradação das seis cujo efeito é direto na fatura.",
    ),
    "stream_options": (
        "contagem de tokens em streaming",
        "o provider recusou `stream_options` e a chamada foi repetida sem ele. Essa "
        "repetição volta **sem `usage`**: o custo desta chamada não entrou na tabela "
        "do fornecedor. Os totais abaixo são PISO.",
    ),
    "tool_choice_required": (
        "obrigar o uso de ferramenta",
        "o provider recusou `tool_choice=required`. O agente pôde responder **sem "
        "abrir slice nenhuma** — uma lista curta de slices abertas, mais abaixo, "
        "não distingue 'escolheu pouco' de 'não foi obrigado a escolher'.",
    ),
    "synthesizer_ausente": (
        "sintetizador declarado pelo squad",
        "o agente não pôde ser carregado e a fase consolidou sem ele. A voz que o "
        "manifesto promete na síntese não está no texto.",
    ),
    "modelo_da_fase_indisponivel": (
        "modelo declarado para a fase",
        "não pôde ser construído e a fase rodou com o modelo padrão da sessão. A "
        "coluna `model` dos disparos desta fase mostra o que ROLOU, não o que a "
        "receita pediu.",
    ),
}


def _onde_da_degradacao(e: dict) -> str:
    """A localização de um evento `kind="degradacao"`.

    `detalhe` primeiro: o `sem_fallback` chega pelas DUAS superfícies (campo no
    `session_start` e evento próprio no timing), e as duas carregam a mesma
    string. Lê-lo aqui faz a deduplicação valer, em vez de listar a mesma
    degradação duas vezes com rótulos diferentes numa sessão com auditoria ligada.
    """
    detalhe = str(e.get("detalhe") or "").strip()
    if detalhe:
        return detalhe
    partes = " · ".join(
        f"{rotulo}: `{e[campo]}`"
        for campo, rotulo in (("fase", "fase"), ("agente", "agente"), ("modelo", "modelo"))
        if e.get(campo)
    )
    return partes or "—"


def _degradacoes_do_usage(e: dict) -> list[tuple[str, str]]:
    """As que o PROVIDER reportou, no campo `degradacoes` do evento de custo."""
    bloco = e.get("bloco") or "?"
    alvo = e.get("agent") or e.get("fragmento") or ""
    onde = f"bloco `{bloco}`" + (f" · `{alvo}`" if alvo else "")
    return [(str(qual), onde) for qual in (e.get("degradacoes") or [])]


def _degradacoes_da_sessao(eventos: list[dict]) -> list[tuple[str, str]]:
    """As três origens de degradação, numa lista só de (qual, onde).

    Três origens porque três camadas diferentes descobrem a recusa: o provider
    (campo `degradacoes` no `usage`), o runner (evento `kind="degradacao"`) e a
    construção do provider (campo `sem_fallback` no `session_start`). Renderizar
    só uma delas foi o defeito que criou este parágrafo — a instrumentação
    existia nas três e o log não mostrava nenhuma.
    """
    brutos: list[tuple[str, str]] = []
    ini = next((e for e in eventos if e.get("kind") == "session_start"), {})
    if str(ini.get("sem_fallback") or "").strip():
        brutos.append(("sem_fallback", str(ini["sem_fallback"]).strip()))
    for e in eventos:
        if e.get("kind") == "degradacao":
            brutos.append((str(e.get("qual") or ""), _onde_da_degradacao(e)))
        elif e.get("kind") == "usage":
            brutos += _degradacoes_do_usage(e)
    # Ordem de descoberta preservada; par repetido entra uma vez só.
    achados: list[tuple[str, str]] = []
    for qual, onde in brutos:
        if qual and (qual, onde) not in achados:
            achados.append((qual, onde))
    return achados


def _secao_degradacoes(eventos: list[dict]) -> list[str]:
    """Onde o motor prometeu um caminho e entregou outro.

    Vem no topo, antes de tempo e de custo, porque não é um detalhe do fim: uma
    recusa muda o que os números abaixo QUEREM DIZER. Um `usage` sem
    `stream_options` subestima o custo; um cache sem retenção longa não é
    comparável com o de outra sessão; uma fase que perdeu o modelo declarado não
    é o A do A/B que alguém veio conferir.

    Sessão sem degradação não ganha seção — e isso é diferente de sessão gravada
    por um motor anterior à instrumentação, que também não ganha. Os dois casos
    se leem igual aqui e a diferença está no `session_start`: só o campo
    `sem_fallback` distingue, e ele é o único dos três que sempre é gravado.
    """
    achados = _degradacoes_da_sessao(eventos)
    if not achados:
        return []
    out = [
        "## ⚠️ Degradações — o motor prometeu e não entregou", "",
        f"{len(achados)} caminho(s) anunciado(s) foram desligados em runtime. "
        "Leia o resto do log com isto em mente.",
        "",
    ]
    for qual, onde in achados:
        if qual == "sem_fallback":
            out += [
                "- **Provider de fallback não pôde ser construído** — "
                f"`{onde}`. Uma falha do provider principal **derruba a chamada** "
                "em vez de cair para o reserva: uma lente vazia nesta sessão pode "
                "ser isso, e não o modelo se recusando a responder.",
            ]
            continue
        if qual.startswith("service_tier_rebaixado:"):
            # `qual` carrega os dois lados (`pedido->concedido`) porque a
            # degradação É a diferença entre eles; uma etiqueta fixa não diria
            # quanto se perdeu. É a única das degradações que a API concede em
            # SILÊNCIO: sem erro, sem 400, sem nada para o guard capturar.
            pedido, _, concedido = qual.split(":", 1)[1].partition("->")
            out.append(
                f"- **Tier de fila rebaixado pela API** em {onde} — foi pedido "
                f"`{pedido}` e concedido `{concedido}`. Não houve erro: a fila "
                "estava sem capacidade e a chamada rodou no tier normal. **Esta "
                "chamada custou preço cheio**, e é a única degradação que não "
                "aparece como recusa."
            )
            continue
        rotulo, consequencia = _DEGRADACOES.get(
            qual, (f"`{qual}`", "_(degradação sem explicação cadastrada em `_DEGRADACOES`)_")
        )
        out.append(f"- **{rotulo}** desligado em {onde} — {consequencia}")
    out.append("")
    return out


# Rótulo legível por `kind`, na ordem em que a sessão os executa. Um kind fora
# desta tabela some do resumo de tempo, e é de propósito: os eventos sem chamada
# de LLM (session_start, dossier) não têm tempo a reportar.
_BLOCOS_TEMPO = [
    ("spawn", "Lentes (spawns em paralelo)"),
    ("round_robin", "Debate (round-robin)"),
    ("orch", "Orquestrador (enquadramento, consolidações, síntese)"),
    ("deliverable", "Estruturação do entregável"),
    ("quality_gate", "Quality gate"),
    ("repair", "Reparo do entregável"),
]


# As seis colunas da tabela de custo, e o campo do evento que alimenta cada uma.
_CAMPOS_DE_CONSUMO = ("chamadas", "rodadas", "in", "cache", "out", "think")
_DE_ONDE_VEM = (("rodadas", "rodadas"), ("in", "prompt_tokens"),
                ("cache", "cached_tokens"), ("out", "completion_tokens"),
                ("think", "reasoning_tokens"))


def _consumo_por_bloco(usos: list[dict]) -> dict[str, dict]:
    """Soma os eventos de `usage` por bloco. Campo corrompido entra como zero —
    telemetria não pode derrubar o relatório."""
    por_bloco: dict[str, dict] = {}
    for e in usos:
        acc = por_bloco.setdefault(
            str(e.get("bloco") or "?"), dict.fromkeys(_CAMPOS_DE_CONSUMO, 0)
        )
        acc["chamadas"] += 1
        for chave, campo in _DE_ONDE_VEM:
            try:
                acc[chave] += int(e.get(campo) or 0)
            except (TypeError, ValueError):
                pass
    return por_bloco


def _linha_de_consumo(rotulo: str, v: dict, *, negrito: bool = False) -> str:
    pct = f"{100 * v['cache'] / v['in']:.0f}%" if v["in"] else "—"
    m = "**" if negrito else ""
    return (
        f"| {m}{rotulo}{m} | {m}{v['chamadas']:,}{m} | {m}{v['rodadas']:,}{m} "
        f"| {m}{v['in']:,}{m} | {m}{v['cache']:,} ({pct}){m} "
        f"| {m}{v['out']:,}{m} | {m}{v['think']:,}{m} |"
    )


def _secao_usage(eventos: list[dict]) -> list[str]:
    """O que o FORNECEDOR cobrou — não o que o motor estimou.

    Até 2026-08-08 nada aqui existia: o `usage` da resposta era descartado, e
    toda conta de token desta base era reconstrução offline. Duas coisas só esta
    seção responde:

    · **cacheou?** O prompt do entregável foi reordenado (prior antes da tarefa)
      para o cache de prefixo render. Sem `cached_tokens` o ganho seria projeção
      da doc para sempre.
    · **quantas rodadas?** O laço de ferramenta é sem estado: a 2ª rodada reenvia
      `system+user` inteiros e nunca aparecia em log nenhum — o bloco de spawn
      estava subestimado em ~3×. `rodadas` é contagem, não estimativa.
    """
    usos = [e for e in eventos if e.get("kind") == "usage"]
    if not usos:
        return []
    por_bloco = _consumo_por_bloco(usos)
    tot = {k: sum(v[k] for v in por_bloco.values()) for k in _CAMPOS_DE_CONSUMO}
    out = [
        "## Custo do fornecedor", "",
        "| Bloco | Chamadas | Rodadas | Entrada | Em cache | Saída | Raciocínio |",
        "|---|---:|---:|---:|---:|---:|---:|",
        *(_linha_de_consumo(b, por_bloco[b])
          for b in sorted(por_bloco, key=lambda x: -por_bloco[x]["in"])),
        _linha_de_consumo("total", tot, negrito=True),
        "",
    ]
    if tot["rodadas"] > tot["chamadas"]:
        out += [
            f"> {tot['rodadas'] - tot['chamadas']} rodada(s) além da primeira — "
            "laço de ferramenta ou retentativa. Cada uma reenvia o prompt "
            "INTEIRO: a API é sem estado.",
            "",
        ]
    if tot["in"] and not tot["cache"]:
        out += [
            "> ⚠️ **Zero token em cache nesta sessão.** O cache de prefixo exige "
            "1.024 tokens idênticos desde o byte zero; um caractere de diferença "
            "zera tudo. Confira se algo voltou a variar no começo do prompt.",
            "",
        ]
    return out


def _hms(s: float) -> str:
    """Segundos em '9min 21s' — o número cru serve para comparar sessões, este
    serve para responder 'quanto isso demorou'."""
    m, seg = divmod(int(round(s)), 60)
    return f"{m}min {seg:02d}s" if m else f"{seg}s"


def _secao_tempo(eventos: list[dict]) -> list[str]:
    """Onde a sessão gastou o relógio.

    O log já trazia `dur_s` por disparo, mas espalhado: para saber quanto custou
    a estruturação do entregável era preciso somar à mão, e o reparo nem tinha o
    campo. Medido em 0a94fda9c127, 144s de 561 (26% da sessão) não apareciam em
    `dur_s` nenhum.

    O total é MEDIDO (`session_end.dur_s`), nunca somado: com spawns em paralelo
    a soma passa da parede, e é isso que a nota embaixo da tabela explica.
    """
    fim = next((e for e in eventos if e.get("kind") == "session_end"), {})
    total = fim.get("dur_s")
    somas: dict[str, tuple[float, int]] = {}
    for e in eventos:
        d = e.get("dur_s")
        if not isinstance(d, (int, float)) or e.get("kind") == "session_end":
            continue
        s, n = somas.get(e["kind"], (0.0, 0))
        somas[e["kind"]] = (s + d, n + 1)
    if not somas and total is None:
        return []
    carga = sum(s for s, _ in somas.values())
    chamadas = sum(n for _, n in somas.values())

    cabeca = (
        f"**Sessão:** {total:.1f}s ({_hms(total)})" if isinstance(total, (int, float))
        else "**Sessão:** — _(sessão sem fecho registrado)_"
    )
    out = [
        "## Tempo", "",
        f"{cabeca} · **carga de modelo:** {carga:.1f}s em {chamadas} chamadas",
        "",
        "| Bloco | Tempo | Chamadas |" + (" % da sessão |" if total else ""),
        "|---|---:|---:|" + ("---:|" if total else ""),
    ]
    for kind, rotulo in _BLOCOS_TEMPO:
        if kind not in somas:
            continue
        s, n = somas[kind]
        pct = f" {s / total * 100:.1f}% |" if total else ""
        out.append(f"| {rotulo} | {s:.1f}s | {n} |{pct}")
    out += [
        "",
        "> A soma dos blocos passa do tempo da sessão quando as lentes rodam em "
        "paralelo (`CREW_MAX_WORKERS`): as durações se sobrepõem no relógio de "
        "parede. Use o total da sessão para custo de espera e a carga de modelo "
        "para custo de inferência.",
        "",
    ]
    return out


def _secao_dossies(eventos: list[dict]) -> list[str]:
    doss = [e for e in eventos if e.get("kind") == "dossier"]
    if not doss:
        return ["## Dossiês", "", "_(nenhum agente recebeu dossiê nesta sessão)_", ""]
    out = [
        "## Dossiês injetados", "",
        "| Agente | Modo | Declaradas | Injetadas | Cortadas pelo cap | "
        "Declaradas inexistentes | Chars |",
        "|---|---|---:|---:|---:|---:|---:|",
    ]
    for e in doss:
        out.append(
            f"| `{e.get('agent')}` | {e.get('mode')} | {len(e.get('declared') or [])} "
            f"| {len(e.get('injected') or [])} | {len(e.get('dropped_by_cap') or [])} "
            f"| {len(e.get('missing') or [])} | {e.get('chars', 0)} |"
        )
    out.append("")
    for e in doss:
        out += [
            f"### `{e.get('agent')}`", "",
            f"- **Injetadas:** {_lista(e.get('injected'))}",
            f"- **Cortadas pelo cap:** {_lista(e.get('dropped_by_cap'))}",
            f"- **Declaradas que não existem no disco:** {_lista(e.get('missing'))}",
            "",
        ]
    return out


def _titulo_fase(e: dict) -> str:
    nome = e.get("phase_name") or ""
    pid = e.get("phase") or "?"
    return f"Fase {pid}" + (f" — {nome}" if nome else "")


def _consumo_por_spawn(eventos: list[dict]) -> dict[tuple, dict]:
    """Índice (fase, agente) → evento de `usage` do bloco de spawn.

    O prompt gravado é o da PRIMEIRA rodada. No caminho de ferramenta há mais
    rodadas, e cada uma reenvia `system + user + resultados` inteiros — a API é
    sem estado. Medido na sessão 8a27c493157c: 30 rodadas em 16 chamadas, e o
    texto gravado corresponde a 2,55× MENOS tokens do que o fornecedor cobrou.

    Não gravamos o texto das rodadas extras (multiplicaria o log por pouca
    informação nova). Gravamos o FATOR, que o `usage` já tem. Sem esta linha,
    quem soma os prompts do log conclui um custo que não é o real — foi
    exatamente assim que a 1ª versão do plano de correção calculou 2,27× a
    partir do próprio log que ela apontava como incompleto.
    """
    return {
        (e.get("phase"), e.get("agent")): e
        for e in eventos
        if e.get("kind") == "usage" and e.get("bloco") == "spawn"
    }


def _selo_de_falha(e: dict) -> str:
    return "" if e.get("ok", True) else _FALHOU


def _cabecalho_do_disparo(e: dict) -> str:
    """A linha `####` de uma lente ou de uma rodada de debate."""
    rodada = f" · rodada «{e.get('round')}»" if e.get("round") else ""
    return (
        f"#### {e.get('agent_name') or e.get('agent')} "
        f"({e.get('role', '—')}){rodada} · {e.get('dur_s', '—')}s · "
        f"`{e.get('model', '—')}`" + _selo_de_falha(e)
    )


def _aviso_de_rodadas(e: dict, u: dict | None) -> list[str]:
    """O aviso de que o prompt abaixo é só da 1ª rodada — com o FATOR medido."""
    if not u or (u.get("rodadas") or 0) <= 1:
        return []
    pt = u.get("prompt_tokens", 0)
    gravado = (len(e.get("system") or "") + len(e.get("user") or "")) / 4.495
    fator = f"{pt / gravado:.2f}×" if gravado else "—"
    return [
        f"> ⚠️ **O prompt abaixo é só da 1ª rodada.** Esta chamada teve "
        f"{u['rodadas']} rodadas e custou **{pt:,} tokens de entrada** "
        f"({u.get('cached_tokens', 0):,} em cache) — {fator} o que o texto "
        "gravado aqui representa. As rodadas seguintes reenviam "
        "`system + user` inteiros mais os resultados de ferramenta, "
        "porque a API é sem estado.".replace(",", "."),
        "",
    ]


def _linhas_de_metodos(e: dict, por_ferramenta: bool) -> list[str]:
    """Métodos recebidos/abertos e a declaração de uso.

    O denominador da escolha, do mesmo jeito que a linha de slices já fazia.
    "abriu 1" sozinho é ambíguo entre "1 de 1" (não havia escolha, e aí o laço
    de ferramenta é rodada paga por nada) e "1 de 4" (escolheu). Ler isso errado
    já custou uma proposta.
    """
    if e.get("methods_injected") is None:
        return []
    recebidos = e.get("methods_injected") or []
    usados = e.get("methods_declared") or []
    cat = e.get("methods_catalog")
    out = [
        f"- **Métodos {'abertos' if por_ferramenta else 'injetados'}:** "
        f"{_lista(recebidos)}"
        + (f" _(de {len(cat)} no catálogo)_" if por_ferramenta and cat else "")
    ]
    # Receber (ou abrir) um card não é evidência de ter aplicado a técnica. A
    # linha abaixo é a única que responde "usou?", e o aviso aparece quando o
    # agente não declarou nada tendo material.
    if usados:
        sobra = [m for m in recebidos if m not in usados]
        extra = f" _(abertos e não usados: {', '.join(sobra)})_" if sobra else ""
        out.append(f"- **Declarados em uso:** {_lista(usados)}{extra}")
    elif recebidos:
        out.append(
            "- **Declarados em uso:** _(o agente não declarou — recebeu "
            "o repertório e não disse se aplicou)_"
        )
    return out


def _bloco_de_material(e: dict) -> list[str]:
    """Slices e métodos que entraram no disparo.

    No caminho de ferramenta o agente ESCOLHE o que ler: a mesma lista significa
    coisas diferentes, e o log tem de dizer qual das duas — senão uma slice
    ausente é ambígua entre "o agente não quis" e "o cap cortou".
    """
    if e.get("dossier_injected") is None:
        return ["_Sem dossiê neste disparo (o debate round-robin não recebe dossiê)._", ""]
    por_ferramenta = e.get("material") == "tools"
    rotulo = "Slices abertas pelo agente" if por_ferramenta else "Slices injetadas"
    catalogo = e.get("dossier_catalog") or []
    return [
        f"- **{rotulo}:** {_lista(e.get('dossier_injected'))}"
        + (f" _(de {len(catalogo)} no catálogo)_" if por_ferramenta and catalogo else ""),
        f"- **Cortadas pelo cap:** {_lista(e.get('dossier_dropped'))}",
        *_linhas_de_metodos(e, por_ferramenta),
        "",
    ]


def _disparo_do_orquestrador(e: dict) -> list[str]:
    return [
        f"#### Consolidação da fase · {e.get('dur_s', '—')}s · "
        f"`{e.get('model', '—')}`" + _selo_de_falha(e),
        "",
        *_prompt(e),
        "**Saída:**", "", _bloco(e.get("output", "")),
    ]


def _disparo_de_lente(e: dict, consumo: dict[tuple, dict]) -> list[str]:
    return [
        _cabecalho_do_disparo(e),
        "",
        *_aviso_de_rodadas(e, consumo.get((e.get("phase"), e.get("agent")))),
        *_bloco_de_material(e),
        *_prompt(e),
        "**Saída:**", "", _bloco(e.get("output", "")),
    ]


def _secao_fases(eventos: list[dict]) -> list[str]:
    """Disparos em ordem cronológica (a ordem do JSONL), agrupados por fase.

    Não repete o texto consolidado da fase (o `output` do artefato final) —
    isso é o que o zip de fases já entrega. Aqui vai o prompt efetivo e a
    saída crua de CADA disparo (cada lente, cada rodada de debate, cada
    consolidação do orquestrador).
    """
    disparos = [e for e in eventos if e.get("kind") in ("spawn", "round_robin", "orch")]
    out: list[str] = ["## Fases — disparos individuais", ""]
    if not disparos:
        out += ["_(nenhum disparo capturado nesta sessão)_", ""]
        return out
    consumo = _consumo_por_spawn(eventos)
    fase_atual = object()
    for e in disparos:
        if e.get("phase") != fase_atual:
            fase_atual = e.get("phase")
            out += [f"### {_titulo_fase(e)}", ""]
        if e["kind"] == "orch":
            out += _disparo_do_orquestrador(e)
        else:
            out += _disparo_de_lente(e, consumo)
    return out


def _tabela_de_fragmentos(evs: list[dict]) -> list[str]:
    out = [
        "| Fragmento | Tentativas | Resultado | Chars de entrada | do prior | `sha` |",
        "|---|---:|---|---:|---:|---|",
    ]
    for e in evs:
        chars = e.get("chars_in") or 0
        extra = e.get("extra_chars") or 0
        out.append(
            f"| `{e.get('fragmento', '—')}` | {e.get('tentativas', '—')} "
            f"| {'ok' if e.get('ok') else '**falhou**'} | {chars:,} | {extra:,} "
            f"| `{e.get('sha', '—')}` |".replace(",", ".")
        )
    out.append("")
    return out


def _aviso_de_fragmentos_falhos(evs: list[dict]) -> list[str]:
    falhos = [e for e in evs if not e.get("ok")]
    if not falhos:
        return []
    return [
        f"> **{len(falhos)} fragmento(s) não voltaram estruturados.** O prompt "
        "de cada um está abaixo — é o único jeito de separar prior truncado de "
        "prompt torto sem re-rodar a sessão.",
        "",
    ]


def _proveniencia_da_estruturacao(evs: list[dict]) -> list[str]:
    """A proveniência é da SESSÃO, não do fragmento: os quatro campos são os
    mesmos em todo evento. Sem eles a reconstrução usa os caps do motor de HOJE e
    mede outra coisa — foi o que aconteceu duas vezes nesta revisão."""
    prov = evs[0]
    linhas = [
        f"- **Código que gerou:** `{prov['codigo']}`" if prov.get("codigo") else "",
        f"- **Cap por seção do prior:** {prov['cap_secao']:,} chars · "
        f"**cap do prior inteiro:** {prov.get('cap_prior', 0):,} chars · "
        f"**teto de saída:** {prov.get('synth_max_tokens', 0):,} tokens"
        if prov.get("cap_secao") is not None else "",
    ]
    if not any(linhas):
        return []
    return [
        "**Proveniência** _(sem isto, reconstruir o prompt mede o motor de hoje)_:",
        "", *[x.replace(",", ".") for x in linhas if x], "",
    ]


def _blocos_de_system(evs: list[dict]) -> list[str]:
    """System distinto (na prática, um só) antes dos users.

    O pareamento é por CONTEÚDO, não por ordem, para o dia em que houver mais de
    um. Repetir dez vezes o mesmo bloco de milhares de chars é o oposto do que
    este arquivo existe para fazer, e não acrescenta um bit.
    """
    sistemas: dict[str, list[str]] = {}
    for e in evs:
        sistemas.setdefault(e.get("system") or "", []).append(str(e.get("fragmento", "—")))
    out: list[str] = []
    for n, (sistema, frags) in enumerate(sistemas.items(), 1):
        titulo = "### System da estruturação" + (f" ({n})" if len(sistemas) > 1 else "")
        out += [
            titulo, "",
            f"_Idêntico nos {len(frags)} fragmentos: {_lista(frags)}_"
            if len(frags) > 1 else f"_Fragmento: {_lista(frags)}_",
            "", _bloco(sistema),
        ]
    return out


def _blocos_de_user(evs: list[dict]) -> list[str]:
    out: list[str] = []
    for e in evs:
        out += [
            f"### User — `{e.get('fragmento', '—')}`"
            + ("" if e.get("ok") else _FALHOU),
            "", _bloco(e.get("user", "")),
        ]
    return out


def _secao_sintese(eventos: list[dict]) -> list[str]:
    """Metade do F1: o prompt de cada fragmento da estruturação.

    A seção de tempo já dizia que a estruturação é um dos blocos mais caros da
    sessão, e o log parava aí: `deliverable` trazia quantos fragmentos saíram
    estruturados e em quantos segundos, sem uma linha do que o modelo leu. Sem
    isso não dá pra responder a pergunta que se faz quando um fragmento volta
    vazio — caiu por prior truncado, por prompt torto ou por azar do parse.
    """
    evs = [e for e in eventos if e.get("kind") == "synthesis"]
    if not evs:
        return []
    return [
        "## Estruturação do entregável — prompts", "",
        *_tabela_de_fragmentos(evs),
        *_aviso_de_fragmentos_falhos(evs),
        *_proveniencia_da_estruturacao(evs),
        *_blocos_de_system(evs),
        *_blocos_de_user(evs),
    ]


def _cabecalho_do_prompt_do_juiz(rotulo: str, e: dict) -> list[str]:
    rub = e.get("rubrica_chars") or 0
    # `compact` só existe em log anterior a 2026-08-12, quando o gate tinha o
    # modo `fast`. Ausente = passe completo, o único que há.
    # ⚠ Dois ternários aninhados aqui abriram `python:S3358` (a T5.2 fechou um no
    # runner e criou este). Separados, cada um responde uma pergunta: existe o
    # campo? e, existindo, ele está ligado?
    compacto = "sim" if e.get("compact") else "não"
    modo_compacto = f"**modo compacto:** {compacto} · " if "compact" in e else ""
    rubrica = (
        f"**rubrica de domínio:** {rub:,} chars".replace(",", ".") if rub
        else "**sem rubrica de domínio** _(só as dimensões canônicas)_"
    )
    return [
        f"#### {rotulo} · {e.get('chars_in', 0):,} chars · "
        f"`{e.get('sha', '—')}`".replace(",", "."),
        "",
        f"- **Dimensões cobradas:** {e.get('dimensoes', '—')} · " + rubrica,
        f"- **Saída estruturada (json_schema):** "
        f"{'sim' if e.get('estruturado') else 'não — prosa'} · "
        + modo_compacto
        + f"**amostras pedidas:** {e.get('samples', '—')}",
        "",
    ]


def _aviso_de_pareamento_do_juiz(evs: list[dict], gates: list[dict]) -> list[str]:
    return [
        f"> ⚠️ {len(evs)} prompt(s) gravado(s) para {len(gates)} passe(s) do "
        "gate. O registro do prompt é fail-soft e um deles pode ter se "
        "perdido — **não dá para dizer qual prompt é de qual passe**. Abaixo, "
        "na ordem em que foram gravados.",
        "",
    ]


def _secao_prompt_do_juiz(eventos: list[dict], gates: list[dict]) -> list[str]:
    """A outra metade do F1: o prompt que o juiz leu.

    Pareado POSICIONALMENTE com os passes do gate — um `gate_prompt` por
    chamada de `verify_deliverable`, um `quality_gate` por chamada, na mesma
    ordem. O pareamento só é afirmado quando as contagens batem: o registro do
    prompt é fail-soft (um `except` que engole) e pode faltar, e parear na marra
    atribuiria o prompt do passe 1 à re-verificação. Quando não bate, os prompts
    aparecem numa lista própria e o log DIZ que não sabe qual é de qual.
    """
    evs = [e for e in eventos if e.get("kind") == "gate_prompt"]
    if not evs:
        return []
    casa = len(evs) == len(gates) and bool(gates)
    out = ["### Prompt do juiz", ""]
    if not casa:
        out += _aviso_de_pareamento_do_juiz(evs, gates)
    for i, e in enumerate(evs, 1):
        rotulo = f"Passe {i}" if casa else f"Gravado #{i}"
        out += [*_cabecalho_do_prompt_do_juiz(rotulo, e), *_prompt(e)]
    return out


def _efeito_do_reparo(r: dict) -> list[str]:
    """O que a onda de reparo MUDOU — não só o que ela custou.

    A seção de reparo nasceu contando preço: modo, duração, motivo, fragmentos
    regerados. Quem lia o log ficava sabendo que o motor gastou uma onda inteira
    e não sabia se ela adiantou — para descobrir era preciso comparar à mão o
    passe de gate de cima com o de baixo. Medido dessa forma em 11 sessões
    reais: o reparo geral do `full` **não converteu nenhum veredito**, e em 3
    delas o entregável saiu com MAIS itens graves do que entrou.

    Evento antigo (sem os campos) continua renderizando como antes: captura
    gravada por uma versão anterior do motor não pode virar linha em branco nem
    afirmação inventada.
    """
    if r.get("veredito_antes") is None and r.get("veredito_depois") is None:
        return []
    antes = r.get("veredito_antes") or "—"
    depois = r.get("veredito_depois") or "—"
    altas_a = r.get("itens_alta_antes")
    altas_d = r.get("itens_alta_depois")
    linhas = [f"- **Veredito:** {antes} → {depois}"]
    if altas_a is not None and altas_d is not None:
        linhas[-1] += f" · itens graves {altas_a} → {altas_d}"
    conv = r.get("converteu")
    if conv is True:
        linhas.append("- **Efeito:** o reparo converteu a reprovação.")
    elif conv is False:
        linhas.append(
            "- **Efeito:** ⚠️ o reparo **não** converteu a reprovação — a onda "
            "re-estruturou os fragmentos acima e o veredito seguiu reprovando."
        )
    else:
        # `fast`: repara por defeito determinístico ANTES do único passe do
        # juiz. Não existe veredito anterior, logo não existe conversão a
        # afirmar — e dizer "não converteu" seria inventar um fracasso.
        linhas.append(
            "- **Efeito:** sem passe de gate anterior a este reparo "
            "(modo `fast`), então não há conversão a medir."
        )
    return linhas


def _cabecalho_do_passe(n: int, g: dict) -> list[str]:
    rotulo = "verificação inicial" if n == 1 else f"re-verificação {n - 1}"
    return [
        f"### Passe {n} — {rotulo} · {g.get('dur_s', '—')}s · "
        f"juiz `{g.get('judge_model', '—')}` · modo {g.get('mode', '—')} · "
        f"{g.get('samples', '—')} amostra(s)",
        "",
        f"**Veredito:** {g.get('veredito', '—')} "
        f"(veredito do juiz: {g.get('veredito_llm', '—')}) · "
        f"**grounding:** {g.get('grounding', '—')}",
        "",
    ]


def _aviso_de_corpus_cortado(g: dict) -> list[str]:
    """O verificador julgou o corpus INTEIRO, ou um recorte?

    A frase que ele escreve é "afirmação sem lastro nos registros da sessão", e
    ela só é verdadeira se ele recebeu os registros. Medido em 351ac18cc0fc:
    143.737 chars de artefatos, 28% cortados pelo cap, e a afirmação acusada
    estava VERBATIM no pedaço que sumiu — a sessão foi degradada por isso e nada
    no log dizia que ele tinha visto meio corpus.
    """
    cortado = g.get("corpus_grounding_cortado") or 0
    if not cortado:
        return []
    return [
        f"> ⚠️ **O verificador de lastro NÃO viu o corpus inteiro:** "
        f"{cortado:,} chars foram cortados pelo cap antes de ele olhar. "
        "\"Não achei nos registros\" e \"não me deram os registros\" "
        "produzem a MESMA acusação — leia os itens de grounding abaixo "
        "com isso em mente.".replace(",", "."),
        "",
    ]


def _aviso_de_verificacao_ausente(g: dict) -> list[str]:
    """Verificação que não aconteceu não pode parecer verificação que passou.

    `ok=False` é o fail-soft de `verify_deliverable`: provider caiu ou o JSON não
    parseou em NENHUMA amostra, e o veredito vira o rótulo literal "não
    disponível" com dimensões e itens vazios. Renderizado como as outras linhas,
    isso lia como um passe magro em vez de um passe ausente. Medido no banco: 4
    de 78 sessões com veredito gravado (5,1%) saíram assim, e ninguém foi avisado.
    """
    if g.get("ok", True):
        return []
    return [
        "> **Atenção: a verificação não rodou neste passe.** O provider ou o "
        "parse do JSON falhou em todas as amostras e o fail-soft devolveu "
        "`não disponível`. O entregável seguiu **sem ser verificado** — a "
        "linha de veredito acima não é um julgamento, é a ausência de um. "
        "Não conte este passe como aprovação nem como reprovação.",
        "",
    ]


def _linha_de_lastro(g: dict) -> list[str]:
    """Lastro do acusador: os cinco desfechos que se leem parecido e significam
    coisas opostas.

    `None` em `citacoes_conferiveis` tem DOIS significados, e separá-los exige o
    denominador (`itens_alta`). Sem ele, o log dizia "a defesa não rodou" para o
    melhor resultado possível — nenhuma acusação grave. Cada ramo abaixo nasceu
    de um caso em que o log afirmou o contrário do que tinha acontecido; a ordem
    entre eles é significativa e está fixada em `tests/test_v2_audit_render.py`.
    """
    cit = g.get("citacoes_conferiveis", "ausente")
    if cit == "ausente":
        # Captura antiga: o log não tem o número, e inventar um seria pior.
        return []
    if cit is not None:
        return [
            f"- **Lastro do acusador:** {cit} citação(ões) conferem com o "
            f"entregável · {g.get('itens_rebaixados', 0)} item(ns) `alta` "
            "rebaixado(s) por citação que não confere",
            "",
        ]
    altas = g.get("itens_alta")
    if altas != 0:
        quantos = f"Os {altas}" if altas else "Os"
        return [
            "> **A conferência de lastro do acusador não rodou nesta "
            "amostra**: o juiz não devolveu citação em item nenhum, e o "
            "rebaixamento se desarma de propósito (desligar o gate em "
            f"silêncio porque o modelo não colaborou seria pior). {quantos} "
            "itens `alta` seguem intactos e decidindo o selo.",
            "",
        ]
    # O dente do GROUNDING não entra em `itens_alta` — aquele campo é fechado
    # antes do bloco de grounding, que anexa `alta` depois. Sem esta linha, uma
    # sessão reprovada POR ele lia "não havia acusação grave" logo acima de um
    # `fail`, que é o oposto do que aconteceu.
    do_codigo = g.get("itens_alta_grounding") or 0
    if do_codigo:
        return [
            f"- **Lastro do acusador:** não se aplica — os {do_codigo} "
            "item(ns) `alta` desta sessão vieram do **grounding**, que é "
            "código: ele não devolve citação porque não julga texto, "
            "confere afirmação contra os registros das fases. O juiz não "
            "acusou nada de grave; o selo foi decidido pelo dente.",
            "",
        ]
    # Rebaixada NÃO é ausente. Desde o `5a7c8af`, acusação de grounding cujo
    # lastro o cap escondeu vira `media` e sai de `itens_alta_grounding` — que é
    # a semântica certa para o selo e a errada para esta linha. Sem este ramo, o
    # log voltava a dizer "não havia acusação grave a lastrear" numa sessão em
    # que havia uma, provada, e desarmada de propósito.
    rebaixadas = g.get("claims_rebaixadas_por_corte") or 0
    if rebaixadas:
        return [
            f"- **Lastro do acusador:** não se aplica — a(s) {rebaixadas} "
            "acusação(ões) de grounding desta sessão foram **rebaixadas "
            "para `media`**: o trecho acusado estava no corpus inteiro e "
            "não no recorte que o verificador recebeu. Não é ausência de "
            "acusação, é acusação desarmada por prova de que o corte "
            "escondeu a evidência — o item segue visível e vai ao reparo.",
            "",
        ]
    return [
        "- **Lastro do acusador:** não se aplica — o juiz não "
        "apontou nenhum item `alta`, então não havia acusação grave "
        "a lastrear. É ausência de acusação, não ausência de defesa.",
        "",
    ]


def _aviso_de_amostras_perdidas(g: dict) -> list[str]:
    """Amostra perdida ANTES da linha de amostras: sem este aviso, uma lista mais
    curta que `samples` se lê como consenso, quando é o oposto."""
    perdidas = g.get("amostras_perdidas") or 0
    if not perdidas:
        return []
    pedidas = g.get("samples") or (len(g.get("vereditos_por_amostra") or []) + perdidas)
    return [
        f"> ⚠️ **{perdidas} de {pedidas} amostras do juiz se perderam** "
        "(falha de provider, JSON ou coerção). O voto abaixo saiu do que "
        "sobrou — uma lista curta aqui **não** é consenso.",
        "",
        f"> Motivo da primeira: `{g.get('amostras_perdidas_motivo') or '—'}`",
        "",
    ]


def _aviso_de_releitura(g: dict) -> list[str]:
    """A releitura é o sucesso que esconde o problema: a sessão sai íntegra e nada
    no relatório diria que uma resposta do juiz veio ilegível. Sem esta linha, a
    taxa de ilegibilidade só existiria num `logger.warning` que ninguém lê."""
    relidas = g.get("amostras_relidas") or 0
    if not relidas:
        return []
    # "Deu certo" só se pode afirmar quando não há perda: com perda, o que se
    # sabe é que houve releitura e houve amostra perdida, e se as duas são a
    # mesma o log não diz. Prometer o desfecho bom nos dois casos seria a mesma
    # classe de rótulo que já mentiu antes.
    desfecho = (
        "A releitura deu certo e o veredito abaixo é dela — não houve perda."
        if not (g.get("amostras_perdidas") or 0) else
        "Houve também amostra perdida (acima): a releitura pode ter sido "
        "justamente a que não se recuperou."
    )
    return [
        f"> ℹ️ **{relidas} amostra(s) do juiz precisaram de segunda "
        f"leitura**: a resposta chegou e não deu para ler. {desfecho}",
        "",
    ]


def _linhas_de_amostras(g: dict) -> list[str]:
    amostras = g.get("vereditos_por_amostra") or []
    if len(amostras) <= 1:
        return []
    out = [
        f"- **Amostras:** {' · '.join(amostras)} "
        f"(itens por amostra: {g.get('itens_por_amostra')})",
        "",
    ]
    if len(set(amostras)) > 1:
        out += [
            "> ⚠️ As amostras **discordaram** — o selo saiu de voto "
            "majoritário, não de consenso.",
            "",
        ]
    return out


def _tabela_de_dimensoes(g: dict) -> list[str]:
    out = ["| Dimensão | Status | Observação |", "|---|---|---|"]
    for d in g.get("dimensoes") or []:
        out.append(
            f"| {d.get('dimensao', '—')} | {d.get('status', '—')} "
            f"| {d.get('observacao', '') or '—'} |"
        )
    out.append("")
    return out


def _itens_apontados(g: dict) -> list[str]:
    itens = g.get("itens") or []
    if not itens:
        return []
    return [
        "**Itens apontados:**", "",
        *(f"- `{i.get('severidade', 'sem-severidade')}` — {i.get('item', '')}"
          for i in itens),
        "",
    ]


def _passe_do_gate(n: int, g: dict) -> list[str]:
    """Um passe de verificação inteiro, na ordem em que se lê."""
    return [
        *_cabecalho_do_passe(n, g),
        *_aviso_de_corpus_cortado(g),
        *_aviso_de_verificacao_ausente(g),
        *_linha_de_lastro(g),
        *_aviso_de_amostras_perdidas(g),
        *_aviso_de_releitura(g),
        *_linhas_de_amostras(g),
        *_tabela_de_dimensoes(g),
        *_itens_apontados(g),
    ]


def _ciclos_de_reparo(eventos: list[dict]) -> list[str]:
    """O que o gate mandou refazer e quais fragmentos foram regerados.

    É o que responde "o que mudou depois de cada reparo" — sem isto, o passe 1 e
    o passe 2 aparecem no log sem nada explicando o que aconteceu entre eles. O
    reparo é ciclo ÚNICO nos dois modos (fast e full): dois eventos numa sessão
    indicam bug, e o log mostra isso.
    """
    reparos = [e for e in eventos if e.get("kind") == "repair"]
    if not reparos:
        return []
    out = ["### Ciclos de reparo", ""]
    for n, r in enumerate(reparos, 1):
        out += [
            f"**Reparo {n}** · modo {r.get('mode', '—')} · "
            f"{r.get('dur_s', '—')}s",
            "",
            f"- **Disparado por:** {r.get('motivo') or '—'}",
            f"- **Fragmentos regerados:** {_lista(r.get('fragmentos'))}",
            *_efeito_do_reparo(r),
            "",
        ]
    if len(reparos) > 1:
        out += [
            f"> ⚠️ {len(reparos)} ciclos de reparo nesta sessão. O motor faz "
            "UM ciclo por modo — mais de um indica bug no laço do gate.",
            "",
        ]
    return out


def _fecho_da_sessao(eventos: list[dict], fim: dict) -> list[str]:
    ent = next((e for e in eventos if e.get("kind") == "deliverable"), {})
    return [
        "### Fecho da sessão", "",
        f"- **Estruturação:** {ent.get('estruturados', '—')}/"
        f"{ent.get('fragmentos', '—')} fragmentos · {ent.get('dur_s', '—')}s · "
        f"modelo `{ent.get('synth_model', '—')}`",
        f"- **Status:** {fim.get('status', '—')}",
        f"- **Degradado:** {fim.get('degraded', '—')}"
        + (f" — {fim['degraded_reason']}" if fim.get("degraded_reason") else ""),
        f"- **Painel:** {fim.get('panel_ok', '—')}/{fim.get('panel_total', '—')}",
        f"- **Slots faltando:** {_lista(fim.get('missing_slots'))}",
        "",
    ]


def _secao_gate(eventos: list[dict]) -> list[str]:
    gates = [e for e in eventos if e.get("kind") == "quality_gate"]
    fim = next((e for e in eventos if e.get("kind") == "session_end"), {})
    out = ["## Quality gate", ""]
    if not gates:
        out += ["_(o gate não rodou nesta sessão)_", ""]
    for n, g in enumerate(gates, 1):
        out += _passe_do_gate(n, g)
    # O prompt do juiz DEPOIS dos vereditos: quem abre esta seção vem perguntar
    # "o que o gate decidiu", e só depois "com base em quê". Invertido, o leitor
    # atravessa milhares de chars de prompt antes da tabela de dimensões.
    out += _secao_prompt_do_juiz(eventos, gates)
    out += _ciclos_de_reparo(eventos)
    out += _fecho_da_sessao(eventos, fim)
    return out


def render_markdown(session: str, eventos: list[dict]) -> str:
    """O logs.md da sessão. Sem eventos, devolve um arquivo honesto e curto."""
    if not eventos:
        return (
            f"# Log de auditoria — sessão `{session}`\n\n"
            "_(sem eventos capturados para esta sessão — a auditoria pode ter "
            "sido ligada depois que ela rodou)_\n"
        )
    ini = next((e for e in eventos if e.get("kind") == "session_start"), {})
    linhas = _cabecalho(session, ini)
    # Degradações ANTES de tempo e custo: elas mudam o significado dos números,
    # e um aviso depois do número que ele qualifica chega tarde.
    linhas += _secao_degradacoes(eventos)
    linhas += _secao_tempo(eventos)
    linhas += _secao_usage(eventos)
    linhas += _secao_dossies(eventos)
    linhas += _secao_fases(eventos)
    linhas += _secao_sintese(eventos)
    linhas += _secao_gate(eventos)
    return "\n".join(linhas).rstrip() + "\n"
