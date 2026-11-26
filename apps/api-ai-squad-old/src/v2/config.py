"""
Config do Crew Engine — lê tudo do ambiente / .env (mesmo estilo do
api-personas-sinteticas-quali, porém sem AWS/DB: protótipo local).
"""

import os

from dotenv import load_dotenv

# ⚠ RE-ÂNCORA DO PORT (ver .specs/features/squad-endpoints-v2/design.md §4).
#
# No `aira-demo-febraban` este arquivo mora na RAIZ do backend, e `_script_dir` era essa
# raiz — a mesma pasta de `.env`, `crew_data/` e `data/`. Aqui ele mora em `src/v2/`, e o
# mesmo `dirname(__file__)` apontaria para `<app>/src/v2/crew_data`, que não existe.
#
# O erro NÃO estoura no boot: o `loader` só levantaria `FileNotFoundError` ao carregar o
# primeiro time, e `timing.record` é fail-soft e perderia a medição em silêncio. Daí o
# teste `tests/v2/test_config_ancoras.py`, que carrega um squad de verdade do disco.
#
# A raiz do app é o AVÔ da pasta deste arquivo: src/v2/config.py → src/v2 → src → <app>.
_script_dir = os.path.dirname(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
)

# Carrega .env local antes de qualquer getenv (override=False preserva vars do shell).
# É o MESMO `.env` que a v1 já carregou no import dela; com `override=False`, nada é
# sobrescrito — quem chegou primeiro venceu, e a v1 sempre chega primeiro (o import da v2
# acontece dentro do boot dela).
load_dotenv(os.path.join(_script_dir, ".env"), override=False)

# ── Servidor ──────────────────────────────────────────────────────────────
# Bind em todas as interfaces por padrão: o motor é acessado de fora da máquina
# (front no totem, túnel ngrok, container). Trocar o default por 127.0.0.1
# quebraria esses três caminhos — quem precisa de bind restrito passa API_HOST.
# Hotspot S104/B104 revisado e aceito; a exposição é controlada pela rede, não
# pelo processo.
API_HOST = os.getenv("API_HOST", "0.0.0.0")  # nosec B104
API_PORT = int(os.getenv("API_PORT", "5810"))

# ── LLM ───────────────────────────────────────────────────────────────────
# Provider: "ollama" (padrão, local) · "groq" · "openai" · "stub" (testes)
LLM_PROVIDER = os.getenv("CREW_LLM_PROVIDER", "ollama").lower()
# ⛔ NÃO reintroduzir `LLM_FALLBACK` aqui. O `FallbackProvider` foi removido de
# propósito (ver o bloco em `llm/provider.py`, acima de `get_llm_provider`): encadear
# providers respondia com um modelo que ninguém escolheu, indistinguível na resposta —
# a violação mais direta do princípio do serviço. A indisponibilidade do provider
# escolhido continua tratada, mas VISÍVEL: o fail-soft do runner marca a contribuição
# como indisponível e o entregável sai `degraded=true`.
#
# A chave chegou de volta no porte da v2 e ficou aqui LIDA POR NINGUÉM, com um
# comentário que prometia "o motor tenta este antes de cair no placeholder" —
# comportamento que não existe. `test_no_default_provider` guardava contra a volta, mas
# só olhava o `config` de topo, então a reintrodução passou por baixo do guard. O teste
# agora cobre os dois módulos.
LLM_TEMPERATURE = float(os.getenv("CREW_LLM_TEMPERATURE", "0.8"))
LLM_MAX_TOKENS = int(os.getenv("CREW_LLM_MAX_TOKENS", "3500"))
# Retries do cliente LLM. No 429 o Groq devolve retry-after; o cliente openai
# respeita o header e espera — com spawn serializado, isto deixa cada chamada
# "cavalgar" a janela de TPM em vez de falhar.
LLM_MAX_RETRIES = int(os.getenv("CREW_LLM_MAX_RETRIES", "6"))
# Timeout (segundos) por chamada ao LLM. Sem isto, uma geração travada (Ollama
# pendurado, rede num buraco negro) bloqueia a thread da sessão pra sempre e o
# stream SSE faz keepalive infinito — a sessão fica presa em "running". O cliente
# openai aborta a request no limite; aí o fail-soft segue e a sessão encerra.
LLM_TIMEOUT = float(os.getenv("CREW_LLM_TIMEOUT", "120"))

# Concorrência dos spawns por fase (membros do time). O free tier do Groq tem
# teto baixo de tokens/min (~8000 TPM): com spawn paralelo o burst estoura e
# derruba membros (429). Serializado (1) é o default seguro; suba em tier pago.
MAX_WORKERS = int(os.getenv("CREW_MAX_WORKERS", "1"))

# Teto de sessões rodando ao mesmo tempo (vários testers). Acima disso o POST
# /sessions devolve 429. Protege a máquina (threads/conexões) e o rate limit do
# provider. Sessões são independentes: cada uma roda na própria thread.
MAX_CONCURRENT_SESSIONS = int(os.getenv("CREW_MAX_CONCURRENT_SESSIONS", "4"))

# Teto de palavras nas contribuições das lentes (spawns/round-robin). 0 = sem teto
# (comportamento clássico, "profundidade sobre brevidade"). O wall-time é dominado
# pelo volume gerado (medições no timing.jsonl): ~250 corta a sessão quase pela
# metade. Não afeta orquestrador, síntese nem entregável.
SPAWN_WORD_CAP = int(os.getenv("CREW_SPAWN_WORD_CAP", "0"))

# Truncagem do contexto enviado ao GROQ (spawns + orquestrador): o prior acumulado
# estoura o teto de REQUEST do free tier (413, ~8k tokens = input + saída). Cap por
# seção (cada fase) + cap total mantém todas as fases representadas, mas bounded.
# ~12000 chars ≈ ~3,4k tokens de input, com folga pro system + prompt + saída.
# O entregável final (qwen local) NÃO é truncado — recebe o prior completo.
ORCH_SECTION_MAX_CHARS = int(os.getenv("CREW_ORCH_SECTION_MAX_CHARS", "2800"))
ORCH_CONTEXT_MAX_CHARS = int(os.getenv("CREW_ORCH_CONTEXT_MAX_CHARS", "12000"))

# Ollama expõe API compatível com OpenAI em /v1 — reusamos o cliente openai.
OLLAMA_BASE_URL = os.getenv("CREW_OLLAMA_BASE_URL", "http://localhost:11434/v1")
OLLAMA_MODEL = os.getenv("CREW_OLLAMA_MODEL", "qwen3:8b")
# Thinking do modelo. Modelos da linha qwen3.5 põem o raciocínio no campo
# reasoning_content e gastam a geração inteira nele (~12k chars de raciocínio pra
# ~3k de resposta): a chamada estoura o LLM_TIMEOUT e a fase volta VAZIA. "none"
# desliga o thinking no compat OpenAI do Ollama (medido: 312s → 75s, com MAIS
# conteúdo). Vazio = não manda o campo, preservando o default do modelo.
# Não confundir com enable_thinking via chat_template_kwargs: aquele o Ollama ignora.
OLLAMA_REASONING_EFFORT = os.getenv("CREW_OLLAMA_REASONING_EFFORT", "")

# Esforço de raciocínio do provider PRINCIPAL, qualquer um que fale o compat
# OpenAI (openai, groq, ollama). O campo só era enviado para o Ollama, então o
# perfil cloud rodava o gpt-5.4 no default da API em TODAS as fases — e as fases
# não pedem o mesmo: divergir (gerar 5 ideias por lente) não precisa do mesmo
# raciocínio que agrupar 20 ideias em conceitos ou pontuar uma matriz.
# Vazio = não manda o campo, preservando o default do modelo.
REASONING_EFFORT = os.getenv("CREW_REASONING_EFFORT", "")


def _phase_effort(raw: str) -> dict[str, str]:
    """`CREW_PHASE_EFFORT` no formato 'id:esforço,id:esforço' (ex.: '2:low,5:high').

    Entrada malformada é ignorada em silêncio, par a par: um typo no .env não
    pode derrubar o carregamento do motor, e o default do modelo é um lugar
    seguro para cair.
    """
    out: dict[str, str] = {}
    for par in (raw or "").split(","):
        fase, sep, esforco = par.partition(":")
        if sep and fase.strip() and esforco.strip():
            out[fase.strip()] = esforco.strip().lower()
    return out


# Override de esforço POR FASE (id da fase → esforço), sobre o REASONING_EFFORT.
PHASE_EFFORT = _phase_effort(os.getenv("CREW_PHASE_EFFORT", ""))

# ── Provider de síntese (estruturação do entregável) ────────────────────────
# Split: as fases rodam no provider principal (ex.: Groq, rápido); a
# estruturação final (JSON → template HTML) roda num LLM local robusto, sem rate
# limit e podendo demorar. Tudo configurável; default = Ollama qwen3:14b.
SYNTH_PROVIDER = os.getenv("CREW_SYNTH_PROVIDER", "ollama").lower()
SYNTH_MODEL = os.getenv("CREW_SYNTH_MODEL", "qwen3:14b")
SYNTH_BASE_URL = os.getenv("CREW_SYNTH_BASE_URL", OLLAMA_BASE_URL)
SYNTH_MAX_TOKENS = int(os.getenv("CREW_SYNTH_MAX_TOKENS", "4000"))
# Estruturação roda num LLM local robusto que pode demorar — timeout mais folgado.
SYNTH_TIMEOUT = float(os.getenv("CREW_SYNTH_TIMEOUT", "300"))
# Teto do contexto da síntese: o Ollama (compat OpenAI) ignora num_ctx e carrega o
# modelo com janela de 8192 tokens — um prior grande (sessão longa) ESTOURA a janela
# (erro 400 "exceeds context size") e derruba o entregável inteiro. Capamos o prior
# por seção (## fase) + total, mantendo todas as fases representadas mas bounded.
# ~24000 chars ≈ ~6500 tokens, com folga pro system + schema + saída dentro de 8192.
SYNTH_PRIOR_SECTION_MAX_CHARS = int(os.getenv("CREW_SYNTH_PRIOR_SECTION_MAX_CHARS", "5000"))
SYNTH_PRIOR_MAX_CHARS = int(os.getenv("CREW_SYNTH_PRIOR_MAX_CHARS", "24000"))

# Focar o prior por seção (`_focused_prior`): cada fragmento recebe só as fases
# que alimentam as seções dele. Ligado é o certo — MEDIDO, não suposto.
#
# A suspeita era de que o foco custasse caro em cache: focado, os 7 fragmentos
# compartilham 860 chars e divergem onde o prior começa, então não sobra prefixo
# comum (3% de cache no bloco `synthesis` de d2919eb70bb8, contra 30% estável no
# `spawn`). Fiz a conta em chars e previ que desligar custaria 49% do atual.
#
# O A/B derrubou a previsão nos DOIS eixos (d2919eb70bb8, 3 corridas por braço):
#
#   foco ligado    slots [0, 0, 0]      US$ 0,197/corrida
#   foco desligado slots [10, 12, 11]   US$ 0,172/corrida
#
# Economia real de 13%, não 51% — a conta em chars supôs que o braço focado não
# cacheava NADA, e ele cacheia. E os 10 a 12 campos vazios do contrato decidem
# sozinhos: é o dobro do estrago que reprovou o modelo barato. Precisão e custo
# se movem em direções opostas aqui, e a precisão vale mais.
#
# A chave fica porque a medição precisa de um interruptor, e porque o câmbio pode
# virar se o prior encolher: `tools/ab_entregavel.py <sessao> --chave
# SYNTH_PRIOR_FOCUS --bracos 1 0 --n 3`. Cuidado ao ler — as corridas 2 e 3 de
# CADA braço repetem chamada idêntica e cacheiam 95%+ por isso, o que não existe
# em produção; a corrida #1 é a única comparável (20% contra 88%).
SYNTH_PRIOR_FOCUS = os.getenv("CREW_SYNTH_PRIOR_FOCUS", "1").strip() not in ("0", "false", "off")

# N de amostras do juiz, sobrepondo o manifesto quando setado. Vazio (0) =
# respeita QualityGate.samples do squad.
#
# Eixo de OPERADOR, e não de identidade do time: quantas vezes o juiz opina
# sobre o MESMO entregável é decisão de quem opera no dia, não identidade do
# time. Medir a dispersão entre amostras (o item é sorteio ou é estável?) pede
# 3; a feira quer 1, porque cada amostra é uma chamada de juiz inteira.
#
# Sem este env, subir para 3 obrigava editar `manifest.yaml` — que é VERSIONADO
# e gerado de team.md por gen_manifest.py numa via só. Ou seja: a edição some no
# próximo regen, e enquanto não some ela viaja pro git, com risco de a feira
# rodar pagando 3x juiz por sessão porque alguém esqueceu de reverter. Um env é
# efêmero por construção.
GATE_SAMPLES = int(os.getenv("CREW_GATE_SAMPLES", "0") or 0)

# Groq (opt-in) — API OpenAI-compatível, inferência rápida, free tier sem cartão.
# Modelos fortes p/ os readouts (ver /v1/models): openai/gpt-oss-120b (mais forte),
# llama-3.3-70b-versatile, qwen/qwen3.6-27b. A key vive só no .env (gitignored).
GROQ_API_KEY = os.getenv("CREW_GROQ_API_KEY", "")
GROQ_BASE_URL = os.getenv("CREW_GROQ_BASE_URL", "https://api.groq.com/openai/v1")
GROQ_MODEL = os.getenv("CREW_GROQ_MODEL", "openai/gpt-oss-120b")

# Espera máxima por um lock do SQLite, em segundos. O default do módulo é 5, e
# escrita grande (o `readout` de uma sessão passa de 100 KB) com leitor
# concorrente estourava — medido: a suíte perdia UM teste por rodada, sempre
# outro, sempre `database is locked`. Pareia com o WAL em store._conn().
DB_TIMEOUT_S = float(os.getenv("CREW_DB_TIMEOUT_S", "30"))

# OpenAI (opt-in)
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "")
OPENAI_MODEL = os.getenv("CREW_OPENAI_MODEL", "gpt-4o-mini")

# Retenção do cache de prefixo (linha gpt-5.4). Default da API é `in_memory`,
# que expira em 5-10 min de inatividade; `24h` é o teto documentado. Vazio = não
# manda o campo e o provider fica no default dele.
#
# Não é parâmetro de qualidade: retenção não altera a resposta, só quanto do
# prompt é relido do cache em vez de reprocessado. Provider que não conhece o
# campo (Ollama, Groq, linha gpt-4) o recusa uma vez e llm/provider.py desliga na
# instância — mesma mecânica do `stream_options`.
PROMPT_CACHE_RETENTION = os.getenv("CREW_PROMPT_CACHE_RETENTION", "24h").strip()

# Tier de serviço da chamada (linha OpenAI). `flex` custa ~50% do padrão e
# MANTÉM o cache de prefixo; o preço é fila — a doc trabalha em minutos, não
# segundos. Vazio (default) = não manda o campo, e nada muda.
#
# Viaja em `extra_body`, não como argumento nomeado: o `openai 1.58.1` instalado
# tipa `service_tier` como `Literal['auto','default']`, e `flex` não está lá. Em
# runtime passaria (Literal não é validado), mas foi exatamente esse tipo de
# suposição que deixou o `prompt_cache_retention` inerte desde que nasceu — o
# campo não existia na assinatura e o `create()` não aceita `**kwargs`, então
# toda chamada levantava `TypeError` engolido por um `logger.info`.
SERVICE_TIER = os.getenv("CREW_SERVICE_TIER", "").strip().lower()

# Tiers em que a chamada ENTRA EM FILA e o timeout de produção não serve.
_TIERS_DE_FILA = {"flex", "batch", "priority_low"}

# Timeout das chamadas em tier de fila. Ligar `flex` mantendo os 120s de
# produção é trocar 50% de custo por fase voltando VAZIA — o timeout dispara
# antes de a fila andar, e o fail-soft do motor grava a fase sem contribuição.
# São dois botões porque são duas decisões: subir o timeout global atrasaria em
# 15 min a percepção de um provider morto no caminho normal.
SERVICE_TIER_TIMEOUT = float(os.getenv("CREW_SERVICE_TIER_TIMEOUT", "900"))


def _com_fila(base: float) -> float:
    """O timeout de `base` esticado quando a chamada entra em fila.

    `max` e não substituição: um `CREW_SERVICE_TIER_TIMEOUT` menor que o timeout
    do caminho não pode ENCURTAR nada — ligar o tier de fila só pode dar mais
    prazo, nunca menos.
    """
    return max(base, SERVICE_TIER_TIMEOUT) if SERVICE_TIER in _TIERS_DE_FILA else base


def llm_timeout() -> float:
    """O timeout das FASES. Função e não constante porque `SERVICE_TIER` é ligado
    em runtime pelo `rebuild_deliverables.py --flex`, depois de o módulo já ter
    sido lido."""
    return _com_fila(LLM_TIMEOUT)


def synth_timeout() -> float:
    """O timeout da SÍNTESE — e o caminho que o `--flex` de fato usa.

    Os dois existem porque são clientes diferentes: o rebuild constrói só
    `get_synth_provider()`, que sempre usou `SYNTH_TIMEOUT` e nunca
    `LLM_TIMEOUT`. A 1ª versão do `--flex` esticava apenas o das fases e
    anunciava `timeout=900s` na tela enquanto o cliente que ia rodar tinha 300 —
    número falso no log, e o acoplamento que o item existia para consertar
    seguindo quebrado, agora um andar abaixo.

    O teste que devia ter pego era tautológico: passava `timeout=llm_timeout()`
    na mão e conferia que o cliente guardou o que recebeu, sem tocar em call site
    nenhum de produção. Achado pelo revisor de cobertura em 2026-08-10.
    """
    return _com_fila(SYNTH_TIMEOUT)

# Anthropic / Claude (opt-in) — usa o SDK oficial `anthropic`, NÃO o cliente openai.
# Default de modelo = claude-opus-4-8 (o mais capaz); escolha o tier por sessão na UI
# (ex.: anthropic:claude-sonnet-4-6, anthropic:claude-haiku-4-5). A key vive só no .env.
ANTHROPIC_API_KEY = os.getenv("ANTHROPIC_API_KEY", "")
ANTHROPIC_MODEL = os.getenv("CREW_ANTHROPIC_MODEL", "claude-opus-4-8")
ANTHROPIC_BASE_URL = os.getenv("ANTHROPIC_BASE_URL", "")  # vazio = endpoint padrão da Anthropic
# Campo `thinking` das chamadas Claude. "disabled" (default) é OBRIGATÓRIO com
# claude-sonnet-5: omitir o campo liga adaptive thinking, que come o max_tokens
# inteiro pensando e devolve fase vazia (ver AnthropicProvider). "adaptive" liga
# de propósito; vazio omite o campo (Fable 5 rejeita disabled explícito).
ANTHROPIC_THINKING = os.getenv("CREW_ANTHROPIC_THINKING", "disabled")

# LiteLLM (opt-in) — gateway OpenAI-compatível; só o alias do modelo das fases, para
# o rótulo do /sessions. A seleção e as credenciais vivem no `config` principal.
LITELLM_MODEL = os.getenv("CREW_LITELLM_MODEL", "")


def active_model() -> str:
    """Modelo do provider ativo — usado pelo /health e logs."""
    return {
        "groq": GROQ_MODEL,
        "openai": OPENAI_MODEL,
        "anthropic": ANTHROPIC_MODEL,
        "ollama": OLLAMA_MODEL,
        "litellm": LITELLM_MODEL,
    }.get(LLM_PROVIDER, LLM_PROVIDER)

# ── Dados do crew_v1 (markdown = dado) ──────────────────────────────────────
# O motor lê a receita/agentes do crew_v1. Por padrão usa a cópia vendorizada
# em crew_data/ (auto-contida, versionada com o protótipo); aponte CREW_SKILL_DIR
# para o skill vivo se quiser editar lá e refletir aqui.
_default_skill = os.path.join(_script_dir, "crew_data")
# Caminho relativo no CREW_SKILL_DIR resolve contra a pasta do motor (não o CWD),
# permitindo um .env portátil que aponta o skill vivo do repo
# (ex.: ../../docs/_Testes_V1.7_Times_Agentes_Claude_Code). Absoluto passa intacto.
CREW_SKILL_DIR = os.path.abspath(
    os.path.join(_script_dir, os.getenv("CREW_SKILL_DIR", _default_skill))
)

# Manifestos de time (o binding papel→agente). Por padrão vivem em crew_data/squads
# (layout flat <slug>.yaml, junto do resto do dado vendorizado — movidos de
# data/squads em 2026-07-31 a pedido do dev; slugs de produção preservados).
# CREW_SQUADS_DIR aponta para outra home — ex.: a pasta do designer no kit de
# handoff (teams/, layout aninhado <slug>/manifest.yaml). Relativo resolve contra
# a pasta do motor (não o CWD), como CREW_SKILL_DIR; absoluto passa intacto.
SQUADS_DIR = os.path.abspath(
    os.path.join(_script_dir, os.getenv("CREW_SQUADS_DIR", os.path.join("crew_data", "squads")))
)

# Times ocultos do catálogo (GET /api/squads) — a demo do totem da Febraban vai
# ao ar só com o Comitê de Oportunidades e a Simulação de Impactos, mas os outros
# manifestos continuam instalados em SQUADS_DIR e carregáveis: uma sessão que
# peça o slug explicitamente roda normalmente. É esconder, não desinstalar —
# religar um time é tirá-lo desta lista (ou passar CREW_HIDDEN_SQUADS="" para
# devolver o catálogo inteiro).
_DEFAULT_HIDDEN_SQUADS = [
    "innovation-crew-v3",
    "comite-de-crise-comportamento-do-consumidor",
    "comite-de-crise-risco",
    "comite-de-crise-pensadores",
    "squad-inteligencia-estrategica-claro",
]
_hidden_env = os.getenv("CREW_HIDDEN_SQUADS")
HIDDEN_SQUADS = (
    [s.strip() for s in _hidden_env.split(",") if s.strip()]
    if _hidden_env is not None
    else list(_DEFAULT_HIDDEN_SQUADS)
)

# ── Dossiês (grounding) ─────────────────────────────────────────────────────
# Cap do texto de dossiê injetado no spawn de um membro (binding `dossier:` no
# manifesto). Cap por arquivo + total mantém todas as slices representadas, cada
# uma bounded.
#
# 2.500 → 45.000 em 2026-08-11. O valor antigo foi calibrado para a janela de
# 8.192 tokens do modelo local (qwen3.5:9b via Ollama), onde dossiê + prior +
# persona + saída tinham de caber juntos. O acervo que existe hoje não cabe nele:
# medidas as 26 slices de `setor-financeiro`, TODAS passam de 2.500 — a menor tem
# 2.904 e a maior 43.537. O default truncava 100% do corpus com "[…]", em
# silêncio e sem log, e só o `.env` desta máquina (que já praticava 45.000) fazia
# o acervo chegar inteiro ao agente. Default que só funciona com override não é
# default: é um defeito latente esperando um clone, uma CI ou outra máquina.
#
# O 45.000 é "caber o maior arquivo do acervo" — `pme-mercado-2026.md`, o único
# acima de 15.000. Não é um teto medido; encolhê-lo é decisão separada e pede
# medição. ATENÇÃO ao rollback para Ollama documentado no `.env`: a janela de 8k
# volta a valer, e os dois caps precisam descer JUNTO com o provider.
DOSSIER_FILE_MAX_CHARS = int(os.getenv("CREW_DOSSIER_FILE_MAX_CHARS", "45000"))
DOSSIER_MAX_CHARS = int(os.getenv("CREW_DOSSIER_MAX_CHARS", "6000"))

# Modo de seleção do dossiê. "declared" (default) = injeta o que o card declara
# em '## Seus dossiês', na ordem do card, respeitando DOSSIER_AGENT_MAX_CHARS.
# "legacy" = comportamento histórico: concatena a pasta inteira em ordem
# alfabética (INDEX.md primeiro) e corta no DOSSIER_MAX_CHARS.
#
# legacy → declared em 2026-08-11. O default era o modo que este comentário já
# descrevia como defeituoso: das 25 slices de setor-financeiro sempre as mesmas 3
# chegavam ao agente, e o INDEX entrava inteiro listando as 25 por nome — o
# modelo lia os nomes e citava como se tivesse lido o conteúdo. Medido no disparo
# `ab-legacy` (2026-08-04): SETE fontes citadas e não injetadas num só spawn, e a
# régua de fonte reprovando o agente por um comportamento que o default induziu.
# `engine/dossier.py` existe para substituir esse modo; mantê-lo como default
# deixava a correção dependendo de um `.env` que não é versionado. "legacy" segue
# disponível por env para reproduzir sessão antiga.
DOSSIER_MODE = os.getenv("CREW_DOSSIER_MODE", "declared").strip().lower()

# Cap TOTAL por agente no modo "declared" — e ORÇAMENTO de leitura no caminho de
# ferramenta (`toolbox.build` → `_dossier_budget`), onde o freio que morde
# primeiro é o `inject: dossier: N` da fase, não este número.
#
# 12.000 → 100.000 em 2026-08-11, pelo mesmo motivo do cap por arquivo acima: o
# valor antigo era o orçamento da janela de 8.192 tokens do qwen3.5:9b local
# (~600 tok de saída + ~800 de persona + ~3,4k de prior deixavam ~3,4k tokens
# para o dossiê), e a produção roda gpt-5.4 com `.env` em 100.000 desde então.
# Com 12.000 uma única slice do acervo atual consome o orçamento inteiro e a
# segunda abertura volta recusada por falta de espaço — degradação que não
# aparece em teste porque as fixtures são pequenas.
DOSSIER_AGENT_MAX_CHARS = int(os.getenv("CREW_DOSSIER_AGENT_MAX_CHARS", "100000"))

# ── Composição do prior (BLOCO 6 do spawn-protocol) ─────────────────────────
# O insumo entre fases era o acumulado CRU de todas as fases, truncado pelo
# começo — text[:max], que descarta o FIM. Na síntese isso jogava fora
# justamente clustering, refinamento e priorização: medido na sessão de
# 2026-08-04, o prompt da fase 6 continha só até a Geração de Ideias, e o
# readout foi escrito sem os conceitos e sem o ranking.
# O protocolo pede o contrário: resumo por artefato (~300 tokens) e o insumo
# DIRETO da tarefa inteiro (~500). É o que estes dois tetos implementam —
# nada é silenciosamente cortado do fim, porque nada além do insumo direto
# entra em texto integral.
PRIOR_DIRECT_MAX_CHARS = int(os.getenv("CREW_PRIOR_DIRECT_MAX_CHARS", "8000"))
# O cabeçalho de uma fase `consolidate: record` carrega '## Resumo' + um
# parágrafo POR LENTE + o que só o orquestrador produz: com 4-5 lentes passa de
# 3.000 chars, e o default antigo (1.200) cortaria as últimas. O perfil ajusta
# (a bancada local aperta de propósito); este é o valor sem perfil aplicado.
PRIOR_SUMMARY_MAX_CHARS = int(os.getenv("CREW_PRIOR_SUMMARY_MAX_CHARS", "3500"))
# Quantos artefatos recentes entram INTEIROS na síntese final. A síntese decide
# a partir de clustering + refinamento + priorização; com 1 só ela perderia o
# caminho que levou ao vencedor.
PRIOR_DIRECT_SYNTHESIS = int(os.getenv("CREW_PRIOR_DIRECT_SYNTHESIS", "3"))

# ── Métodos / repertório (BLOCO 2 do spawn-protocol) ────────────────────────
# "declared" = injeta os métodos que o card declara em '## Seus instrumentos',
# filtrados pelo `mode` da primitiva da fase. "off" = comportamento anterior
# (nenhum método chega ao agente). Cards em library/knowledge/methods/: 44 no
# corpus, mediana 2.684 chars, maior 6.046 — por isso o teto por arquivo em
# 6.500 não trunca nenhum. O teto por agente segura o caso do card generalista
# (design-thinker declara 11) quando o filtro de modo deixa muitos elegíveis.
METHODS_MODE = os.getenv("CREW_METHODS_MODE", "declared").strip().lower()
# FALLBACK de quantas unidades cabem numa fase cujo `record.unit` se repete
# (ideias, clusters). A receita manda (`units:` da fase, RecipePhase.units); este
# número só vale onde ela não declara nada.
#
# Ele dimensiona o teto de palavras (budget_per_unit × N) e, em DIVERGÊNCIA, vira
# o "produza exatamente N" do contrato de saída. Em convergência não vira alvo
# nenhum — mas mesmo assim ensinava o número por aritmética, e é por isso que
# quantidade virou decisão de receita: com 5 fixo aqui, a clusterização do comitê
# entregou 5 conceitos onde antes entregava 8.
UNITS_PER_SPAWN = int(os.getenv("CREW_UNITS_PER_SPAWN", "5"))
# Folga entre o teto SUAVE (palavras, no prompt) e o DURO (max_tokens, no
# provider). Sem folga os dois coincidem e o corte acontece justamente quando o
# modelo entrega o tamanho pedido. 1.4 dá espaço para fechar o último bloco.
SPAWN_TOKEN_HEADROOM = float(os.getenv("CREW_SPAWN_TOKEN_HEADROOM", "1.4"))
# Tokens reservados ao RACIOCÍNIO, somados ao teto duro em modelo que os cobra do
# mesmo orçamento da resposta (linha gpt-5/o-series, onde o campo é
# `max_completion_tokens`). O 1.4 acima foi calibrado quando teto duro era teto de
# RESPOSTA: com raciocínio dentro do mesmo número, o modelo pensa, o orçamento
# acaba e a resposta sai cortada no meio — exatamente o "sempre tá vindo
# truncado" (revisão do designer, 2026-08-06, item 14), agora pelo outro lado.
# A reserva mantém o teto de palavras significando o que ele diz: tamanho do que
# o leitor vê. 0 desliga.
REASONING_TOKEN_RESERVE = int(os.getenv("CREW_REASONING_TOKEN_RESERVE", "2000"))
METHOD_FILE_MAX_CHARS = int(os.getenv("CREW_METHOD_FILE_MAX_CHARS", "6500"))
METHOD_AGENT_MAX_CHARS = int(os.getenv("CREW_METHOD_AGENT_MAX_CHARS", "9000"))

# ── Ferramentas de spawn (o agente escolhe o que ler) ───────────────────────
# "auto" (default) = quando o provider fala function calling, o spawn deixa de
# receber dossiê e métodos prontos e passa a receber o CATÁLOGO, abrindo o que
# quiser via ferramenta (engine/toolbox.py). "off" = pré-injeção, o
# comportamento anterior. Provider sem suporte (stub, Anthropic) cai na
# pré-injeção sozinho — "auto" nunca deixa a lente sem material.
SPAWN_TOOLS = os.getenv("CREW_SPAWN_TOOLS", "auto").strip().lower()
# Rodadas de ferramenta por spawn. Cada rodada é uma chamada; 4 dá folga para o
# agente abrir 2-3 slices e um método antes de responder, e é o freio contra um
# modelo que entra em laço pedindo tudo.
SPAWN_TOOL_ROUNDS = int(os.getenv("CREW_SPAWN_TOOL_ROUNDS", "4"))
# Obriga a PRIMEIRA rodada a chamar uma ferramenta. Sem isso um modelo mais
# fraco responde de cara sem abrir nada, e a lente sai com MENOS material do que
# saía com pré-injeção — a autonomia viraria regressão silenciosa.
SPAWN_TOOLS_FORCE = os.getenv("CREW_SPAWN_TOOLS_FORCE", "1").strip() in ("1", "true", "on")

# ── Saída estruturada da fase de pontuação (json_schema) ────────────────────
# "auto" (default) = na fase converge-decision-matrix, quando o provider anuncia
# suporte (OpenAI-compat; verificado no gpt-5.4 em 2026-08-06, inclusive junto
# de tools e temperature), a lente responde JSON conforme schema e o MOTOR rende
# o markdown — bloco '**score:**' e linha NOTA saem da mesma célula, e o
# contrato dispensa o fields.example (o canal por onde o gabarito vazava).
# "off" = contrato de texto para todo mundo, comportamento anterior.
# Nunca é promessa, é permissão para tentar (mesma régua do SPAWN_TOOLS):
# derivação impossível na receita, recusa do provider ou JSON inválido caem no
# contrato de texto da própria lente, sem perder a fase. Cada spawn em que o
# caminho foi TENTADO sai marcado no timing.jsonl (structured=true/false) — é
# por aí que o A/B contra 6527b12c4b50 se mede. Pendente medir no qwen local.
PHASE_JSON_SCHEMA = os.getenv("CREW_PHASE_JSON_SCHEMA", "auto").strip().lower()

# Mesma régua para o JUIZ do quality-gate. Ele era a última extração estruturada
# do motor pedindo JSON em PROSA (`json.dumps(_SCHEMA)` dentro do user), e o
# preço disso estava medido: 60 de 731 nomes de dimensão no banco (8,2%)
# voltaram com o texto de ajuda colado dentro do nome, porque o formato da lista
# convida a cópia. Com `enum` no schema o conjunto de nomes fica fechado por
# construção — o vazamento deixa de ser possível em vez de ser proibido por uma
# frase. "off" volta ao contrato de prosa; provider que não anuncia suporte cai
# nele sozinho.
GATE_JSON_SCHEMA = os.getenv("CREW_GATE_JSON_SCHEMA", "auto").strip().lower()

# ── Auditoria de sessão (opt-in) ────────────────────────────────────────────
# Captura por sessão do prompt efetivo, das slices injetadas, da saída de cada
# agente, do veredito do gate, do tempo e do modelo. DESLIGADA por default: a
# suíte roda 232 testes com StubProvider e encheria a pasta de lixo (foi o que
# aconteceu com o timing.jsonl). Ligada: cria crew_data/logs/ no primeiro
# evento e habilita GET /api/sessions/{sid}/logs.md — sem o flag o endpoint é 404.
AUDIT_LOG = os.getenv("CREW_AUDIT_LOG", "0").strip() in ("1", "true", "on")
# Os logs moram em crew_data/ (e não em data/, onde o timing.jsonl vive) para
# viajarem junto no kit de handoff exportado ao designer. Gitignorado.
AUDIT_LOG_DIR = os.path.abspath(
    os.path.join(_script_dir, os.getenv("CREW_AUDIT_LOG_DIR", os.path.join("crew_data", "logs")))
)

# ⚠ `DB_PATH` (SQLite) foi REMOVIDO no port. A v2 não tem persistência própria: o worker
# grava pelo `src/store.py` da v1, nas tabelas que já existem (spec RF-4). Deixar a
# constante aqui seria um convite a alguém religar o SQLite e ter duas fontes de verdade
# para a mesma sessão.
