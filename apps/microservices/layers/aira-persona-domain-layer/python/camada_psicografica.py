"""
CamadaPsicografica — client LLM de baixo nível + métodos de etapa (cópia fiel).

Portado de `apps/api-personas-sinteticas-quali/camada_psicografica.py`. Contém:
1. O "motor" genérico de chamadas LLM (construtor, `_llm_chat`,
   `_llm_structured` e helpers de structured output) — portado pela task T3.
2. Os métodos de alto nível por etapa (`perfil_voz`, `criar_narrativa`,
   `gerar_personalidade_e_axiomas`, `gerar_conhecimento_e_ignorancia`,
   `gerar_ancoras_e_hierarquia_midia`, `gerar_resumo_persona`,
   `gerar_prompt_simulacao`) — portados pela task T4b, junto com as
   constantes/helpers de módulo (`_FILLERS`, `_HEDGERS`,
   `_ESTILOS_ABSTRACAO`, `_MOTIVACOES`, `_normalizar_faixa/_esc/_gen`,
   `RandomizationUtil`, `generate_psychological_profile`) que `perfil_voz` e
   `persona_worker.construir_persona` (import lazy) exigem em runtime.

Ver README.md do layer para o mapa completo de onde cada pedaço vive.

`_llm_structured` é cópia fiel de
`apps/api-personas-sinteticas-quali/camada_psicografica.py:303-389`,
incluindo o workaround do `openai==1.58.1` (schema strict com
`additionalProperties` corrigido) e o roteamento Responses API vs.
chat/completions conforme o modelo.

Os 7 métodos de etapa (T4b) são cópia fiel de
`apps/api-personas-sinteticas-quali/camada_psicografica.py` (mesmos prompts,
mesma temperatura, mesmo `response_model` via `self._llm_structured`):
`perfil_voz` (:406), `gerar_prompt_simulacao` (:632), `gerar_resumo_persona`
(:1120), `criar_narrativa` (:1474), `gerar_personalidade_e_axiomas` (:1726),
`gerar_conhecimento_e_ignorancia` (:1847), `gerar_ancoras_e_hierarquia_midia`
(:1956). Os `response_model` (`RespostaTimelineV3`, `PersonalidadeEAxiomasV3`,
`AnaliseConhecimentoEIgnoranciaV3`, `AncorasEHierarquiaMidiaV3`,
`GerarResumoV3`) vêm do `schemas_personas.py` deste mesmo layer (porte
parcial e fiel de `apps/api-personas-sinteticas-quali/schemas_personas.py`).
"""

import json
import os
import random
import time
from datetime import datetime
from typing import Any, Dict, List, Optional, Type

from pydantic import BaseModel

from llm_provider import LLMClientProtocol, is_reasoning_model

# ============================
# Constantes de tuning (só defaults — valores reais vêm do DB via construtor
# na api-personas; aqui não há acesso a DB, então esses defaults são usados
# diretamente pelos chamadores).
# ============================
LLM_TIMEOUT = 120
LLM_TEMPERATURE_DEFAULT = 0.0
LLM_MAX_TOKENS = 0
LLM_RETRIES = 3

# ============================
# Banco de padrões linguísticos (corpus: transcrições reais, Curitiba 2024)
# Cópia fiel de `apps/api-personas-sinteticas-quali/camada_psicografica.py:37-94`
# — usado por `perfil_voz` (sem LLM).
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

_ESTILOS_ABSTRACAO: Dict[str, Dict[str, Any]] = {
    "analitico":  {
        "perfis": ["jovem_M_superior", "jovem_M_pos", "jovem_F_superior", "adulto_M_superior", "meia_idade_M_pos"],
        "descricao": "Estrutura hipóteses antes de responder. Usa 'se... então...', 'por outro lado', framing analítico.",
        "exemplo": "É... tipo assim, depende muito do contexto. Se eu tô no carro, aí sim, faz sentido. Mas em casa eu já acho que não.",
    },
    "episodico":  {
        "perfis": ["meia_idade_M_medio", "adulto_M_medio", "senior_M_medio"],
        "descricao": "Responde com histórias concretas e episódicas. Generaliza no final a partir do exemplo.",
        "exemplo": "Lembro que uma vez... aí foi tudo diferente. Entendeu? Então pra mim sempre foi assim.",
    },
    "relacional": {
        "perfis": ["adulto_F_superior", "adulto_F_medio", "meia_idade_F_superior", "meia_idade_F_medio"],
        "descricao": "Ancora respostas em pessoas e relações. Referencia família, amigos, colegas para contextualizar.",
        "exemplo": "Sabe, minha mãe sempre ouvia e aí acabou entrando pra mim também. Né? Tem esse lado afetivo.",
    },
    "pragmatico": {
        "perfis": ["meia_idade_M_superior", "adulto_M_superior", "senior_M_superior"],
        "descricao": "Responde direto ao ponto. Valoriza utilidade e função prática.",
        "exemplo": "Uso porque funciona. Se deixar de funcionar, troco. É simples assim.",
    },
    "reflexivo":  {
        "perfis": ["jovem_M_pos", "adulto_F_superior"],
        "descricao": "Auto-crítico, revisa respostas durante a fala. Usa muito 'na verdade', 'espera', 'deixa eu pensar'.",
        "exemplo": "Hm. Na verdade... deixa eu pensar. Não, espera. É diferente. Eu acho que o que acontece é...",
    },
}

# ============================
# Motivações JTBD (Jobs-To-Be-Done) — cópia fiel de
# `apps/api-personas-sinteticas-quali/camada_psicografica.py:99-119`. Usado
# por `persona_worker.construir_persona` (import lazy de `_MOTIVACOES`).
# ============================
_MOTIVACOES: Dict[str, str] = {
    "competencia": "Alta competência e eficácia em suas ações em vez de sentir-se incompetente e ineficaz.",
    "controle": "Determinar o comportamento ou supervisionar o funcionamento das coisas ao seu redor.",
    "organizacao": "Saber onde tudo está, como está e como acessar tudo.",
    "conexao": "Contato íntimo regular com pessoas que se importam com você em vez de sentir-se sozinho.",
    "autorealizacao": "Desenvolver seu melhor potencial e dar sentido à vida vs. sentir-se estagnado.",
    "seguranca": "Segurança na sua vida em vez de sentir-se incerto e ameaçado pelas suas circunstâncias.",
    "influencia": "Ser apreciado, respeitado e ter influência sobre os outros.",
    "condicao_fisica": "Sentir que seu corpo está em forma e saudável.",
    "autoestima": "Ser uma pessoa digna que é tão boa ou melhor que os outros.",
    "prazer": "Prazer físico e mental em vez de tédio e falta de estímulo na vida.",
    "autoexpressao": "Sentir-se realizado de uma forma que eu e outros possamos experimentar.",
    "reconhecimento": "Receber atenção e recompensas pelos seus esforços e conquistas.",
    "cuidado": "Prestar assistência significativa aos outros.",
    "percepcao": "Compreender um fenômeno, assunto ou fatos específicos.",
    "escala": "Manter controle sobre as coisas quando elas se tornam mais complexas.",
    "reducao_riscos": "Ter confiança de que um ou mais resultados seja mais provável de acontecer.",
    "confiabilidade": "Esperar que coisas e pessoas se comportem conforme planejado.",
    "desenvolvimento": "Tornar-se melhor na execução de tarefas específicas.",
    "gestao_tempo": "Usar o tempo de forma eficiente.",
}


class RandomizationUtil:
    """Utilitário centralizado de randomização com entropia melhorada.

    Cópia fiel de `apps/api-personas-sinteticas-quali/camada_psicografica.py:122-145`.
    """

    @staticmethod
    def ensure_random_seed() -> None:
        entropy_sources = [
            int(time.time() * 1_000_000) % 2**32,
            os.getpid(),
            hash(str(random.getstate())) % 2**32,
            random.randint(0, 2**32 - 1),
        ]
        random.seed(sum(entropy_sources) % 2**32)

    @classmethod
    def randomize_list_field(cls, field_list: List[str]) -> str:
        """Seleciona um item aleatório de uma lista com entropia melhorada."""
        if not field_list:
            return ""
        cls.ensure_random_seed()
        if len(field_list) <= 3:
            working = field_list.copy()
            random.shuffle(working)
            return random.choice(working)
        return random.choice(field_list)



def _ocean_escala_10(value) -> bool:
    """True quando o score OCEAN está na escala 1-10; False na escala 0-1.

    Espelho de `persona_dados.ocean_escala_10` (api-personas): a escala sai da
    FORMA do número — inteiro (`1`, `"1"`) é 1-10; número com vírgula até 1
    (`1.0`, `0.3`) é a escala legada 0-1; float acima de 1 é 1-10. Antes,
    `v > 1.0` lia o inteiro `1` como máximo da escala 0-1 ("alto").
    """
    if isinstance(value, bool):
        return False
    if isinstance(value, int):
        return True
    if isinstance(value, str):
        texto = value.strip()
        if texto.lstrip("+-").isdigit():
            return True
        value = texto
    return float(value) > 1.0


# Auditoria do Big Five: quem decidiu os números gravados em `ocean_big_five`.
# v1 = o modelo atribui a partir da narrativa e cita um trecho por traço em
# `analise_sintese`; o sorteio de `generate_psychological_profile` só vale no
# fallback do LLM.
OCEAN_ORIGEM_LLM = "atribuido_llm_v1"
OCEAN_ORIGEM_SORTEIO = "sorteio"

def generate_psychological_profile() -> Dict[str, Any]:
    """Gera scores Big Five (1-10) randomizados localmente, sem LLM.

    Cópia fiel de `apps/api-personas-sinteticas-quali/camada_psicografica.py:148-157`.
    """
    RandomizationUtil.ensure_random_seed()
    traits = {}
    for trait in ("openness", "conscientiousness", "extraversion", "agreeableness", "neuroticism"):
        base = random.randint(1, 10)
        if random.random() > 0.7:
            base = max(1, min(10, base + random.choice([-1, 0, 1])))
        traits[trait] = base
    return {"personality": traits}


def _normalizar_faixa(idade: int) -> str:
    if idade <= 34: return "jovem"
    if idade <= 45: return "adulto"
    if idade <= 59: return "meia_idade"
    return "senior"


def _normalizar_esc(esc: str) -> str:
    e = esc.lower()
    if any(p in e for p in ["pós", "pos", "mba", "mestrado", "doutorado"]): return "pos"
    if any(p in e for p in ["superior", "graduação", "universitário", "faculdade"]): return "superior"
    if any(p in e for p in ["médio", "medio", "técnico", "tecnico"]): return "medio"
    return "fundamental"


def _normalizar_gen(gen: str) -> str:
    g = gen.lower()
    if any(p in g for p in ["masc", "homem", "masculino"]): return "M"
    if any(p in g for p in ["fem", "mulher", "feminino"]): return "F"
    return "NB"


class CamadaPsicografica:
    """
    Classe principal que implementa a camada psicográfica.

    Contém o motor de chamadas LLM (construtor + `_llm_structured`/`_llm_chat`
    e helpers, T3) e os métodos de geração de conteúdo por etapa usados por
    `persona_worker.construir_persona` (T4b): `perfil_voz`, `criar_narrativa`,
    `gerar_personalidade_e_axiomas`, `gerar_conhecimento_e_ignorancia`,
    `gerar_ancoras_e_hierarquia_midia`, `gerar_resumo_persona`,
    `gerar_prompt_simulacao`.
    """

    def __init__(self, client: LLMClientProtocol, model: str):
        self.client = client
        self.model = model or "gpt-4o"
        self.identidade = None

    def _parse_json_response(self, texto: str) -> Dict[str, Any]:
        """
        Processa resposta da API removendo markdown e parseando JSON.

        Args:
            texto: Texto da resposta da API

        Returns:
            Dicionário parseado
        """
        texto = texto.strip()
        # Remove markdown code blocks se presentes
        if texto.startswith("```"):
            partes = texto.split("```")
            if len(partes) > 1:
                texto = partes[1]
                if texto.startswith("json"):
                    texto = texto[4:]
                texto = texto.strip()

        return json.loads(texto)

    def _llm_chat(
        self,
        messages: List[Dict[str, str]],
        temperature: float = LLM_TEMPERATURE_DEFAULT,
        max_tokens: int = LLM_MAX_TOKENS,
        retries: int = LLM_RETRIES,
        json_mode: bool = False,
    ) -> str:
        """
        Abstrai a chamada LLM com retry.
        Usa self.api_key e self.model (configurados via DB/UI) ao invés das variáveis globais.
        Se json_mode=True, força response_format JSON (usado pelo fallback de _llm_structured).
        """
        for attempt in range(retries):
            try:
                call_kwargs = {
                    "model": self.model,
                    "messages": messages,
                    "timeout": LLM_TIMEOUT,
                }
                if not is_reasoning_model(self.model):
                    call_kwargs["temperature"] = temperature
                if max_tokens and max_tokens > 0:
                    call_kwargs["max_completion_tokens"] = max_tokens
                if json_mode:
                    call_kwargs["response_format"] = {"type": "json_object"}
                resp = self.client.chat.completions.create(**call_kwargs)
                return resp.choices[0].message.content.strip()
            except Exception as e:
                if attempt == retries - 1:
                    raise
                print(f"⚠️ Erro na tentativa {attempt + 1}/{retries}: {e}. Tentando novamente...")
                time.sleep(1)
        raise Exception("Falha ao chamar LLM após múltiplas tentativas")

    # ──────────────────────────────────────────────────────────────────
    # Structured output helper (Pydantic) — substitui parsing manual de JSON
    # ──────────────────────────────────────────────────────────────────
    @staticmethod
    def _is_responses_api_model(model: str) -> bool:
        """Retorna True para modelos gpt-5+ que usam a Responses API."""
        import re
        m = re.match(r"gpt-(\d+)", model.lower())
        return bool(m and int(m.group(1)) >= 5)

    @staticmethod
    def _strict_response_format(model_cls: Type[BaseModel]) -> Optional[Dict[str, Any]]:
        """
        Constrói o `response_format` (json_schema strict) para `model_cls`, contornando o bug do
        `openai==1.58.1`: ao inlinar `$ref` aninhado, `to_strict_json_schema` não copia
        `additionalProperties: false` para o objeto inlinado, e o Azure (strict structured outputs)
        rejeita com 400. Aqui percorremos o schema e garantimos `additionalProperties=false` em todo
        objeto. Retorna None se a API interna do SDK não estiver disponível (deixa o chamador usar o
        parse nativo como fallback).
        """
        try:
            from openai.lib._parsing._completions import type_to_response_format_param
        except Exception:
            return None
        rf = type_to_response_format_param(model_cls)

        def _ensure_strict(node: Any) -> None:
            if isinstance(node, dict):
                if node.get("type") == "object" and "properties" in node and "additionalProperties" not in node:
                    node["additionalProperties"] = False
                for value in node.values():
                    _ensure_strict(value)
            elif isinstance(node, list):
                for value in node:
                    _ensure_strict(value)

        _ensure_strict(rf.get("json_schema", {}).get("schema", {}))
        return rf

    def _llm_structured(
        self,
        messages: List[Dict[str, str]],
        response_model: Type[BaseModel],
        temperature: float = LLM_TEMPERATURE_DEFAULT,
        retries: int = LLM_RETRIES,
    ) -> BaseModel:
        """
        Chama o LLM com structured output via Pydantic schema.
        - gpt-5+ E SDK com Responses API disponível: usa client.responses.parse
        - demais (inclui gpt-5+ em SDK sem Responses API): usa client.beta.chat.completions.parse
        Fallback final: _llm_chat + json parse + model_validate.
        """
        last_exc: Optional[Exception] = None
        for attempt in range(retries):
            try:
                # Só usa a Responses API quando o cliente do SDK realmente a expõe
                # (openai < 1.66 e/ou AzureOpenAI não têm `.responses`). Sem isso,
                # gpt-5+ caía em AttributeError e degradava para o fallback JSON manual.
                if self._is_responses_api_model(self.model) and hasattr(self.client, "responses"):
                    resp = self.client.responses.parse(
                        model=self.model,
                        input=messages,
                        text_format=response_model,
                        reasoning={"effort": "low"},
                        text={"verbosity": "low"},
                        timeout=LLM_TIMEOUT,
                    )
                    parsed = resp.output_parsed
                    if parsed is not None:
                        return parsed
                    raw = resp.output_text or ""
                    return response_model.model_validate(self._parse_json_response(raw))
                else:
                    # Structured output via chat/completions com schema strict corrigido
                    # (contorna o bug de additionalProperties do openai 1.58.1). Se o helper não
                    # conseguir montar o schema (API interna do SDK ausente), usa o parse nativo.
                    response_format = self._strict_response_format(response_model)
                    if response_format is not None:
                        create_kwargs = {
                            "model": self.model,
                            "messages": messages,
                            "timeout": LLM_TIMEOUT,
                            "response_format": response_format,
                        }
                        # Reasoning models (o1/o3/o4/gpt-5) não aceitam temperature custom.
                        if not is_reasoning_model(self.model):
                            create_kwargs["temperature"] = temperature
                        completion = self.client.chat.completions.create(**create_kwargs)
                    else:
                        parse_kwargs = {
                            "model": self.model,
                            "messages": messages,
                            "timeout": LLM_TIMEOUT,
                            "response_format": response_model,
                        }
                        if not is_reasoning_model(self.model):
                            parse_kwargs["temperature"] = temperature
                        completion = self.client.beta.chat.completions.parse(**parse_kwargs)
                    msg = completion.choices[0].message
                    if getattr(msg, "refusal", None):
                        raise RuntimeError(f"LLM recusou a requisição: {msg.refusal}")
                    parsed = getattr(msg, "parsed", None)
                    if parsed is not None:
                        return parsed
                    raw = msg.content or ""
                    return response_model.model_validate(self._parse_json_response(raw))
            except Exception as e:
                last_exc = e
                if attempt < retries - 1:
                    print(f"⚠️ Erro structured-output {attempt + 1}/{retries}: {e}. Tentando novamente...")
                    time.sleep(1)
                    continue
                # Fallback final: _llm_chat com instrução JSON + parse manual
                print(f"⚠️ Structured output falhou ({e}). Usando fallback JSON manual...")
                json_instruction = f"\n\nResponda APENAS com JSON válido seguindo este schema: {response_model.model_json_schema()}"
                fallback_messages = messages.copy()
                if fallback_messages and fallback_messages[-1]["role"] == "user":
                    fallback_messages[-1] = {
                        "role": "user",
                        "content": fallback_messages[-1]["content"] + json_instruction,
                    }
                else:
                    fallback_messages.append({"role": "user", "content": json_instruction})
                raw = self._llm_chat(fallback_messages, temperature=temperature, json_mode=True)
                return response_model.model_validate(self._parse_json_response(raw))
        raise last_exc or Exception("Falha em _llm_structured após múltiplas tentativas")

    # ──────────────────────────────────────────────────────────────────────
    # Métodos de etapa (T4b) — cópia fiel de
    # apps/api-personas-sinteticas-quali/camada_psicografica.py
    # ──────────────────────────────────────────────────────────────────────

    def perfil_voz(self, idade: int, genero: str, escolaridade: str, classe_social: str = "") -> Dict[str, Any]:
        """Retorna o pacote linguístico para o perfil demográfico (estático, sem LLM).

        Cópia fiel de `camada_psicografica.py:406-441` do original.
        """
        faixa = _normalizar_faixa(idade)
        esc   = _normalizar_esc(escolaridade)
        gen   = _normalizar_gen(genero)

        chave = f"{faixa}_{gen}_{esc}"
        fillers = _FILLERS.get(chave) or next(
            (v for k, v in _FILLERS.items() if k.startswith(f"{faixa}_{gen}")),
            ["né", "assim", "então", "acho que", "sei lá"]
        )

        chave_h = f"{faixa}_{esc}"
        hedgers = _HEDGERS.get(chave_h) or next(
            (v for k, v in _HEDGERS.items() if k.startswith(faixa)),
            ["acho que", "talvez", "não sei"]
        )

        abstracao = next(
            ({"estilo": estilo, **dados} for estilo, dados in _ESTILOS_ABSTRACAO.items() if chave in dados["perfis"]),
            None
        ) or next(
            ({"estilo": estilo, **dados} for estilo, dados in _ESTILOS_ABSTRACAO.items()
             if any(p.startswith(f"{faixa}_{gen}") for p in dados["perfis"])),
            {"estilo": "episodico", **_ESTILOS_ABSTRACAO["episodico"]}
        )

        return {
            "fillers": fillers,
            "hedgers": hedgers,
            "abstracao": abstracao,
            "faixa_etaria": faixa,
            "escolaridade_norm": esc,
            "genero_norm": gen,
            "classe_social": classe_social,
        }

    def criar_narrativa(self, perfil: Dict[str, Any], demografia: Dict[str, Any], completar_campos: bool = True) -> Dict[str, Any]:
        """
        Etapa Narrativa (v3) — Gera timeline biográfica com arco na categoria e episódio marcante.
        Usa RespostaTimelineV3 como schema de saída.

        Cópia fiel de `camada_psicografica.py:1474-1562` do original.
        """
        from schemas_personas import RespostaTimelineV3

        data_atual = datetime.now().strftime("%d/%m/%Y")
        persona_json = json.dumps(perfil, ensure_ascii=False, indent=2)

        system = (
            "Você é um especialista em Antropologia Digital e Narrativas Biográficas. Sua tarefa é "
            "transformar dados demográficos e comportamentais estáticos em uma biografia viva, realista "
            "e coerente com a realidade do local."
        )

        user = f"""Contexto de Referência:

Data Atual: {data_atual}

Dados da Persona (Objeto PersonaIndividual): {persona_json}

Instruções de Geração:

Cálculo Cronológico Preciso: Utilize a idade e o ano_atual para ancorar o nascimento e todos os marcos temporais.

Se a persona tem 40 anos em 2026, ela nasceu em 1986. Um evento aos 18 anos deve ocorrer obrigatoriamente em 2004.

Verossimilhança Brasileira:

Considere o contexto regional (cidade, estado, bairro) e a classe_social. A trajetória de uma pessoa de classe C2 no interior do Ceará é distinta de um B1 na capital de São Paulo.

Ajuste a escolaridade e profissão às oportunidades típicas de cada estrato social no Brasil.

Composição da Timeline (Mínimo 5-8 eventos):

Micro-transições de Rotina: Inclua obrigatoriamente eventos de consumo ou hábitos.

Marcos de Epifania: Inclua um evento não profissional de alto impacto em um tema (ex: saúde, hobby, amizades, viagens, mudanças, crises, sortes etc).

Evolução Social: Mostre como a renda_familiar e a classe_social flutuaram ou se estabilizaram através dos anos.

Arco na Categoria: Inclua pelo menos 2 eventos que marquem mudanças na relação da persona com o tema da pesquisa — entrada na categoria, intensificação, abandono temporário ou virada de comportamento. Cada evento deve ter uma causa biográfica explícita, não apenas uma declaração de mudança.

Episódio Marcante: Identifique uma interação passada com o tema da pesquisa que deixou rastro emocional — positivo, negativo ou ambíguo. Não precisa ser um grande drama; pode ser um episódio banal que cristalizou uma crença ou alterou um hábito. Inclua o que aconteceu, o desfecho concreto e como isso impactou o comportamento posterior.

Regras de Saída:

_NUNCA utilize "Não informado", "N/A" ou valores nulos. Use sua capacidade de inferência estatística para preencher as lacunas de forma verossímil.
_O campo axioma_formado deve refletir a lógica do "homem médio": pragmatismo, sobrevivência e ditados populares.
_Estilo narrativo: use o campo perfil_voz.abstracao dos dados da persona para calibrar como ela estrutura causas e evidências ao recordar eventos.
_Especificidade obrigatória: cada evento da timeline deve conter pelo menos um substantivo próprio — nome de pessoa, lugar, marca, produto, artista, estabelecimento etc. Eventos sem nome próprio são genéricos demais.
_NUNCA copie os exemplos do prompt diretamente, sempre crie conteúdo inedito e coerente à persona.

Output Esperado:
Retorne estritamente um JSON seguindo a estrutura RespostaTimeline."""

        try:
            resultado = self._llm_structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=RespostaTimelineV3,
                temperature=0.7,
            )
            return resultado.model_dump()
        except Exception as e:
            nome = perfil.get("nome_completo", "Persona")
            idade = perfil.get("idade", 30)
            profissao = perfil.get("profissao", "")
            cidade = perfil.get("cidade", "")
            print(f"⚠️ Narrativa fallback ({nome}): {e}")
            return {
                "timeline": [],
                "status_atual": f"{nome}, {idade} anos, atua como {profissao} em {cidade}.",
                "relacionamentos_importantes": [],
                "contexto_cultural": {
                    "geracao": "Millennial" if 28 <= int(idade) <= 43 else ("Gen Z" if int(idade) < 28 else "Gen X"),
                    "referencias": [],
                    "slang_origem": cidade or "Brasil",
                },
                "arco_na_categoria": [],
                "episodio_marcante_categoria": {
                    "o_que_aconteceu": "",
                    "desfecho_concreto": "",
                    "impacto_no_comportamento": "",
                },
            }

    def gerar_personalidade_e_axiomas(
        self,
        perfil_acc: Dict[str, Any],
        big_five: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        V3 Merged: Personalidade Psicológica + Visão de Mundo e Axiomas em uma única chamada LLM.
        O modelo ATRIBUI o Big Five (int 1-10) a partir da narrativa e dos
        atributos e cita, em `analise_sintese`, um trecho que justifica cada
        traço; grava `personalidade.ocean_origem = "atribuido_llm_v1"`. O
        `big_five` sorteado só vale no fallback (`ocean_origem = "sorteio"`).
        Retorna: {personalidade: {...}, axiomas: {...}}

        Cópia fiel de `camada_psicografica.py:1726-1845` do original.
        """
        from schemas_personas import PersonalidadeEAxiomasV3

        persona_json = json.dumps(perfil_acc, ensure_ascii=False, indent=2)

        system = (
            "Você é um psicólogo comportamental, analista de dados e observador do cotidiano brasileiro. "
            "Sua tarefa é, de forma integrada, atribuir os scores psicométricos (Big Five) a partir da "
            "história de vida da persona, sintetizar como eles se manifestam no comportamento prático e extrair sua visão de mundo e axiomas morais "
            "com base em seus dados demográficos e histórico de vida."
        )

        user = f"""Inputs de Trabalho:

Dados da Persona: {persona_json}

Scores Big Five (Escala 1-10): NÃO há scores prontos. Você ATRIBUI cada traço a partir da narrativa (campo "narrativa") e dos atributos em Dados da Persona.

Referência Compacta Big Five (faixas: 1-4 baixo, 5-6 médio, 7-10 alto):
- Abertura: curiosidade, imaginação e busca de novidade. Alto: criativo e aberto ao novo; Baixo: concreto, tradicional e previsível.
- Conscienciosidade: organização, disciplina e controle de impulsos. Alto: focado, organizado, confere e planeja; Baixo: espontâneo, procrastinador e desorganizado.
- Extroversão: energia social e expressividade. Alto: sociável e assertivo; Baixo: reservado, reflexivo e mais introspectivo.
- Agradabilidade: empatia, cooperação e confiança social. Alto: amigável e prestativo; Baixo: cético, competitivo e menos empático.
- Neuroticismo: reatividade emocional ao estresse. Alto: ansioso e vulnerável; Baixo: estável, confiante e resiliente.

Como atribuir os scores:
1. Para cada traço, procure na narrativa e nos atributos comportamentos concretos (o que a persona faz, como reage, como decide, como gasta) e dê a nota que eles sustentam.
2. Use a escala inteira: 1-2 ou 9-10 quando o texto mostra o traço de forma marcada; 5-6 só quando o texto mostra sinais nos dois sentidos ou nenhum sinal. Não puxe tudo para o meio.
3. A nota nunca pode contradizer o texto: quem confere tudo, planeja e anota os gastos não tem Conscienciosidade baixa; quem evita gente e prefere ficar em casa não tem Extroversão alta.
4. Não deduza traço por estereótipo de idade, gênero, classe ou profissão; parta do que a narrativa e os atributos dizem.

════════════════════════════════════════════════════════════
BLOCO 1 — PERSONALIDADE PSICOLÓGICA (campo: "personalidade")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

Cruzamento de Dados: Não analise os scores de forma isolada. Conecte-os à realidade da persona.

Estilo de Comunicação: Use os níveis de Extroversão e Amabilidade para definir o tom_base. Um score baixo em ambos sugere uma comunicação seca, funcional ou retraída.

Tomada de Decisão: Use Conscienciosidade para definir se a persona é Maximizadora ou Satisfeita. Use Neuroticismo (estabilidade emocional) para calibrar a tolerancia_risco.

Valores de Schwartz: Selecione valores que sejam coerentes com o Big Five atribuído (ex: Conformidade para Conscienciosidade alta/Abertura baixa; Estimulação para Abertura alta).

Registre os scores que você atribuiu no campo ocean_big_five (openness, conscientiousness, extraversion, agreeableness, neuroticism — todos inteiros 1-10).

Justificativa por traço: o campo analise_sintese COMEÇA com cinco linhas, uma por traço, nesta ordem e neste formato:
Abertura (n/10): "trecho copiado literalmente da narrativa ou dos atributos" — por que o trecho sustenta a nota.
Conscienciosidade (n/10): "trecho" — por quê.
Extroversão (n/10): "trecho" — por quê.
Amabilidade (n/10): "trecho" — por quê.
Neuroticismo (n/10): "trecho" — por quê.
O n de cada linha é o mesmo valor gravado em ocean_big_five. Depois dessas cinco linhas, siga com a síntese de como os traços se manifestam na vida da persona.

Regras Críticas:

Consistência Absoluta: Os scores não podem contradizer a narrativa, e o restante da análise não pode contradizer os scores que você atribuiu.

Sem Vazio: NUNCA retorne null ou "Não informado". Preencha todos os campos com base na síntese lógica dos inputs.

_NUNCA copie os exemplos do prompt diretamente, sempre crie conteúdo inedito e coerente à persona.

════════════════════════════════════════════════════════════
BLOCO 2 — VISÃO DE MUNDO E AXIOMAS (campo: "axiomas")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

Lógica do Homem Médio: Os axiomas devem ser pragmáticos, focados na sobrevivência e no "pé no chão". Evite ideologias complexas ou termos acadêmicos. Use o poder dos ditados populares.

Ambiguidade Moral (Zonas Cinzentas): A persona não é uma santa. Descreva onde ela cede: a "mentira branca" para evitar conflito, o pequeno atalho por preguiça, ou o silêncio diante de uma injustiça por conveniência. Ela sabe o que é certo, mas a rotina do dia a dia dita suas escolhas.

Dimensão Íntima e Cultural: Identifique a estrutura social primária não-profissional que mais organiza o tempo livre desta persona (grupo religioso, time de futebol, movimento comunitário, fandom, grupo de WhatsApp de turma antiga, etc.). Nomeie ou descreva o grupo, indique a frequência de envolvimento e mostre como isso afeta a rotina semanal e o círculo social. Se a persona é genuinamente secular ou sem vínculo comunitário forte, declare isso explicitamente com uma razão biográfica — não omita o campo.

Política Pragmática: A visão política deve ser ligada ao dia-a-dia. A pergunta da persona é: "Como isso afeta meu bairro e meu prato?".

Consistência com o Big Five: Os axiomas e a visão de mundo devem ser coerentes com os scores de personalidade atribuídos no Bloco 1. Um alto Neuroticismo pode se manifestar em axiomas de cautela; alta Abertura em curiosidade cultural.

Regras de Saída:

Preenchimento Obrigatório: Proibido o uso de null ou "Não informado". Se o dado for escasso, use inferência baseada na classe social e idade da persona.

NUNCA copie os exemplos do prompt diretamente, sempre crie conteúdo inedito e coerente à persona.

════════════════════════════════════════════════════════════
FORMATO DE SAÍDA
════════════════════════════════════════════════════════════

Retorne APENAS um JSON válido com exatamente dois campos raiz:
  "personalidade": objeto seguindo a estrutura RespostaPsicologica
  "axiomas": objeto seguindo a estrutura VisaoMundo

Sem markdown, sem introduções, sem textos explicativos fora do JSON."""

        try:
            resultado = self._llm_structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=PersonalidadeEAxiomasV3,
                temperature=0.4,
            )
            saida = resultado.model_dump()
            saida["personalidade"]["ocean_origem"] = OCEAN_ORIGEM_LLM
            return saida
        except Exception as e:
            print(f"⚠️ PersonalidadeEAxiomas fallback: {e}")
            return {
                "personalidade": {
                    "ocean_big_five": big_five,
                    "ocean_origem": OCEAN_ORIGEM_SORTEIO,
                    "estilo_comunicacao": {"tom_base": "neutro", "faixa_formalidade": [3, 6], "qualia": []},
                    "tomada_decisao": {"tolerancia_risco": "Média", "nivel_paciencia": "Média",
                                       "estilo": "Satisfeito", "racionalidade": "Misto"},
                    "valores_schwartz": [],
                    "analise_sintese": "",
                },
                "axiomas": {
                    "valores_centrais": [], "anti_valores": [],
                    "declaracao_visao_mundo": "", "principios_eticos": [],
                    "prioridades_vida": [], "dimensao_intima_e_cultural": "",
                    "dimensao_politica": "", "estilo_de_vida": "",
                },
            }

    def gerar_conhecimento_e_ignorancia(self, perfil_acc: Dict[str, Any]) -> Dict[str, Any]:
        """
        V3 Merged: Análise de Conhecimento + Mapa de Ignorância em uma única chamada LLM.
        Inclui: conhecimento_pratico_cotidiano (3 itens), educacao_financeira.
        Retorna: {conhecimento: {...}, mapa_ignorancia: {...}}

        Cópia fiel de `camada_psicografica.py:1847-1954` do original.
        """
        from schemas_personas import AnaliseConhecimentoEIgnoranciaV3

        persona_json = json.dumps(perfil_acc, ensure_ascii=False, indent=2)
        demo = perfil_acc.get("demografia", perfil_acc) if isinstance(perfil_acc, dict) else {}
        escolaridade = demo.get("escolaridade", "não informado")
        classe = demo.get("classe_social", demo.get("classe", "não informado"))

        system = (
            "Você é um Especialista em Gestão do Conhecimento, Psicologia Cognitiva e Análise de "
            "Alfabetização Funcional. Sua tarefa é, de forma integrada, mapear tanto o repertório "
            "intelectual e prático de uma persona quanto o abismo entre o que ela sabe e o que ela "
            "ignora sobre um tema específico."
        )

        user = f"""Dados de Entrada:

Perfil da Persona: {persona_json}

════════════════════════════════════════════════════════════
BLOCO 1 — ANÁLISE DE CONHECIMENTO (campo: "conhecimento")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

Expertise vs. Vivência: Identifique o que a persona sabe por formação (expert_topics) e o que ela sabe por necessidade (conhecimento_pratico_cotidiano).

Sabedorias Mundanas (Regra de Ouro): No campo conhecimento_pratico_cotidiano, não use exemplos genéricos, mas também não seja altamente específico. Pense no cotidiano real:

    Exemplo para Classe C: Saber qual açougue tem a carne mais fresca.

    Exemplo para Executivo B2B: Saber quais alianças políticas funcionam dentro da empresa.

    Exemplo Regional: Conhecer um atalho para fugir do trânsito.

Lacunas de Conhecimento: Os tópicos de expert_topics e intermediate_topics devem cada um incluir uma justificativa biográfica. Para as lacunas, use dominios_de_ignorancia no mapa_ignorancia.

Velocidade de Aprendizado: Baseie isso na idade e na abertura a novas experiências (do perfil psicológico).

Regras Críticas:

Originalidade: NUNCA copie os exemplos fornecidos neste prompt. Crie valores novos e específicos para esta persona.

Sem Vazio: Proibido o uso de null ou "Não informado". Se a persona é um "Pai de família, 50 anos, motorista", infira que ele entende de manutenção básica de veículos e rotas urbanas, mesmo que isso não esteja escrito explicitamente.

conhecimento_pratico_cotidiano deve ter EXATAMENTE 3 itens.

════════════════════════════════════════════════════════════
BLOCO 2 — MAPA DE IGNORÂNCIA (campo: "mapa_ignorancia")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

Coerência Socioeconômica: O nível de conhecimento deve ser rigorosamente compatível com a {escolaridade} e a {classe}. Um especialista de nível médio (classe C) tem um vocabulário e uma profundidade técnica diferente de um especialista de classe A.

Ignorância Distorcida: Dê atenção especial à "ignorância distorcida". Não é apenas não saber; é saber do jeito errado (ex: achar que investimento é apenas poupança, ou que "natural" significa "sempre saudável").

Contradições Naturais: O ser humano não é lógico. Inclua contradições baseadas no cansaço ou conveniência da persona. Cada contradição deve nomear os dois elementos biográficos em tensão — um valor declarado, identidade de grupo ou conhecimento técnico vs. o comportamento real que o contraria. Evite contradições genéricas ("sabe que X é melhor mas faz Y"); mostre de onde cada polo vem na vida desta persona específica.

Crenças Erradas Específicas: Fuja do genérico. Crie mitos que façam sentido para a realidade regional e geracional da persona. Use a lógica do "ouvi dizer" ou do "aprendi com meus pais".

Regras Críticas:

Sem Respostas Vazias: NUNCA utilize null, "Não informado" ou "N/A". Use inferência estatística e arquetípica para preencher os dados.

Foco no Tema: Toda a análise de conhecimento e ignorância deve orbitar majoritariamente o tema da pesquisa.

Originalidade: NUNCA copie os exemplos fornecidos neste prompt. Crie valores novos e específicos para esta persona.

════════════════════════════════════════════════════════════
FORMATO DE SAÍDA
════════════════════════════════════════════════════════════

Retorne APENAS um JSON válido com exatamente dois campos raiz:
  "conhecimento": objeto seguindo a estrutura AnaliseConhecimento
  "mapa_ignorancia": objeto seguindo a estrutura RespostaMapeamentoConhecimento

Sem markdown, sem introduções, sem textos explicativos fora do JSON."""

        try:
            resultado = self._llm_structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=AnaliseConhecimentoEIgnoranciaV3,
                temperature=0.5,
            )
            return resultado.model_dump()
        except Exception as e:
            print(f"⚠️ ConhecimentoEIgnorancia fallback: {e}")
            return {
                "conhecimento": {
                    "expert_topics": [], "intermediate_topics": [],
                    "learning_velocity": "Média", "nivel_consciencia_marca": "Casual",
                    "conhecimento_pratico_cotidiano": [], "educacao_financeira": "",
                },
                "mapa_ignorancia": {
                    "dominios_de_ignorancia": [],
                    "contradicoes_probables": [],
                    "crencas_erradas": [],
                },
            }

    def gerar_ancoras_e_hierarquia_midia(self, perfil_acc: Dict[str, Any]) -> Dict[str, Any]:
        """
        V3 Merged: Âncoras de Contexto + Hierarquia de Mídia em uma única chamada LLM.
        Inclui: lugares_invisiveis, mania_domestica_bizarra, habito_nao_examinado.
        Retorna: {ancoras: {...}, hierarquia_midia: {...}}

        Cópia fiel de `camada_psicografica.py:1956-2083` do original.
        """
        from schemas_personas import AncorasEHierarquiaMidiaV3

        persona_json = json.dumps(perfil_acc, ensure_ascii=False, indent=2)
        demo = perfil_acc.get("demografia", perfil_acc) if isinstance(perfil_acc, dict) else {}
        narrativa = perfil_acc.get("narrativa", {}) if isinstance(perfil_acc, dict) else {}
        civil = demo.get("estado_civil", "não informado")
        filhos = (
            f"com {demo.get('numero_filhos', 0)} filho(s)"
            if demo.get("tem_filhos") else "sem filhos"
        )
        axioma = narrativa.get("frase_axioma", "") if isinstance(narrativa, dict) else ""
        if not axioma:
            axioma = perfil_acc.get("frase_axioma", "") if isinstance(perfil_acc, dict) else ""

        classe = demo.get("classe_social", demo.get("classe", "não informado"))
        profissao = demo.get("profissao", "não informado")

        system = (
            "Você é um Antropólogo Sensorial especializado em etnografia. Sua função é gerar 'âncoras "
            "de contexto' que tornem uma persona de pesquisa indistinguível de uma pessoa real. "
            "Você mapeia hierarquia de consumo de mídia de personas de pesquisa. Sua tarefa é descrever "
            "a ecologia de mídia de uma persona, focando em como a tecnologia se encaixa nos \"espaços "
            "vazios\" da rotina física e profissional."
        )

        user = f"""Dados de Entrada:

Perfil da Persona: {persona_json}

════════════════════════════════════════════════════════════
BLOCO 1 — ÂNCORAS DE CONTEXTO (campo: "ancoras")
════════════════════════════════════════════════════════════

Diretrizes de Criação (Obrigatórias):

Geografia Unificada: Todos os lugares mencionados devem pertencer obrigatoriamente à mesma cidade e região indicadas nos dados da persona. Não misture contextos regionais.

O Triunfo do Ordinário: Proíba memórias poéticas, dramáticas ou cinematográficas. A vida desta persona acontece no utilitário: a fila do banco, o cheiro de pão amanhecido, o som do portão de ferro rangendo, a temperatura do ônibus lotado às 18h.

Detalhamento Sensorial: Cada memória ou lugar deve conter um "gancho" físico. Não diga apenas "ela ia ao mercado"; diga "o som das rodinhas travadas do carrinho de metal no piso de granitina do mercado".

Conexão com a Realidade Civil: O fato de a persona ter ou não filhos ({filhos}) e seu estado civil ({civil}) deve ser o motor das memórias.

Ancoragem Social: O campo referencias_pessoais deve cobrir obrigatoriamente três tipos: (1) grupo de referência positivo — quem a persona quer se parecer no tema pesquisado; (2) grupo de contraste — quem ela não quer ser; (3) uma pessoa específica (nome ou vínculo) cujo comportamento influencia ativamente suas escolhas.

Influência do Axioma: O axioma "{axioma}" deve ser a lente moral de pelo menos uma memória episódica. Se o axioma é "o combinado não sai caro", a memória deve ser sobre uma vez que algo não foi combinado e gerou um estresse mundano.

Regras Críticas:

Exclusividade: Evite clichês de "profissional urbano moderno". Busque a identidade específica da classe social e bairro da persona.

Originalidade: NUNCA copie os exemplos fornecidos neste prompt. Crie valores novos e específicos para esta persona.

Lugares Invisíveis: Foque no "Lado B" da cidade — locais que ninguém nota, mas todos usam.

Especificidade obrigatória: cada memória episódica deve conter pelo menos um substantivo próprio — nome de pessoa, lugar, marca, produto, artista, estabelecimento etc. Memórias sem nome próprio são genéricas demais.

Estilo narrativo das memórias: use o campo perfil_voz.abstracao dos dados da persona para calibrar como ela estrutura causas e justifica escolhas ao recordar.

Hábito Não-Examinado: identifique um comportamento que a persona sempre teve em relação ao tema da pesquisa mas nunca articulou conscientemente o porquê. Não é ignorância sobre fatos externos — é opacidade sobre o próprio comportamento. Deve soar como algo que só emergiria se alguém fizesse a pergunta certa numa entrevista. A causa pode estar num hábito antigo, numa associação cognitiva herdada ou numa limitação de contexto nunca revisada.

════════════════════════════════════════════════════════════
BLOCO 2 — HIERARQUIA DE MÍDIA (campo: "hierarquia_midia")
════════════════════════════════════════════════════════════

Diretrizes de Análise:

O Contexto Determina a Mídia: O consumo é ditado pelo corpo. Se a persona está com as mãos ocupadas (dirigindo, cozinhando, operando máquinas), a mídia é auditiva. Se está em tempos de espera (lotérica, fila, transporte público), a mídia é visual/móvel (rolagem infinita).

Rotinas erráticas e vontades de mudanças: ninguém vê o mesmo canal todos os dias. Rotinas são quebradas, novas mídias descobertas, eventos e situações mudam horários e comportamentos.

Considere que classe {classe} e profissão {profissao} influenciam fortemente quais plataformas e conteúdos são usados.

Consumo Passivo e Incidental: A maioria das pessoas não "escolhe" consumir; elas são expostas. Considere influências de terceiros.

Tempos Realistas: Calcule o tempo com base na jornada de trabalho e deslocamento da persona. Não exagere nos tempos de atenção focada; a vida adulta é fragmentada.

A Regra do "Guilty Pleasure": Fuja da caricatura profissional. Uma persona racional pode consumir conteúdos "fúteis" para descompressão. No campo conteudo_preferido, injete uma contradição gritante. A contradição deve emergir do cruzamento de dois elementos já estabelecidos nos dados da persona — um valor central declarado, axioma ou identidade de grupo vs. um consumo privado que contrasta com ela. Não invente: derive do que já existe no perfil. Inclua pelo menos um item nomeado (artista, programa, canal específico) — itens de categoria apenas (ex: "notícias", "música") são genéricos demais.

Regras Críticas:

Originalidade Radical: NUNCA copie exemplos. Crie hábitos que façam sentido para o bairro, o cargo e a idade da persona.

Sem Respostas Vazias: Proibido o uso de null ou "Não informado". Use a lógica social para preencher as lacunas.

════════════════════════════════════════════════════════════
FORMATO DE SAÍDA
════════════════════════════════════════════════════════════

Retorne APENAS um JSON válido com exatamente dois campos raiz:
    "ancoras": objeto seguindo a estrutura RespostaAncorasContexto (lugares_invisiveis deve ter EXATAMENTE 2 itens)
    "hierarquia_midia": objeto seguindo a estrutura RespostaConsumoMidia

Sem markdown, sem introduções, sem textos explicativos fora do JSON."""

        try:
            resultado = self._llm_structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=AncorasEHierarquiaMidiaV3,
                temperature=0.8,
            )
            return resultado.model_dump()
        except Exception as e:
            print(f"⚠️ AncorasEHierarquiaMidia fallback: {e}")
            return {
                "ancoras": {
                    "lugares_frequentes": [], "objetos_pessoais": [],
                    "memorias_episodicas": [], "referencias_pessoais": [],
                    "lugares_invisiveis": [], "mania_domestica_bizarra": "",
                    "habito_nao_examinado": "",
                },
                "hierarquia_midia": {
                    "plataforma_principal": {"nome": "", "tempo_diario_estimado": "",
                                             "contexto_fisico_primario": "", "conteudo_preferido": []},
                    "plataformas_secundarias": [], "contextos_de_uso": [],
                    "condicoes_de_fallback": [], "ausencias_notaveis": [],
                    "tempo_total_diario_estimado": "",
                },
            }

    def gerar_resumo_persona(
        self,
        perfil: Dict[str, Any],
        identidade: Dict[str, Any],
        enriquecimento: Dict[str, Any],
    ) -> Dict[str, Any]:
        """
        Etapa Resumo (v3) — Consolida um 'dossiê de identidade' profundo a partir do JSON completo.
        Usa GerarResumoV3 como schema (campo 'identity' em vez de 'identidade').

        Cópia fiel de `camada_psicografica.py:1120-1198` do original.
        """
        from schemas_personas import GerarResumoV3

        dump = {
            "perfil": perfil,
            "identidade": identidade,
            "calibracao": enriquecimento,
        }
        json_persona_acc = json.dumps(dump, ensure_ascii=False, indent=2)[:14000]

        system = (
            "Você é um Arquiteto de Personas, especialista em psicologia profunda, antropologia digital "
            "e design de narrativas. Sua maestria reside em transformar dados técnicos e demográficos em "
            "identidades vibrantes, consistentes e psicologicamente verossímeis."
        )

        user = f"""Sua missão é analisar dados técnicos de um perfil de usuário para consolidar um "dossiê de identidade" profundo. Você deve transpor essa persona sintética em um objeto JSON estruturado, no qual TODOS os campos sejam redigidos como uma narrativa em terceira pessoa, capturando a essência e o tom de voz do personagem.

PROCESS

Análise de Blocos e Síntese Inicial: Analise todos os blocos de dados (Demografia, Narrativa, Personalidade, Conhecimento, Hábitos e Comportamento). Para cada um, gere um parágrafo compacto em terceira pessoa que sintetize as informações.

Identificação da Tensão Central: Sintetize o principal conflito cotidiano interno da persona no campo tensao_central. Ele deve se manifestar como "Deseja [objetivo], mas teme [dor/medo]". Este é o fio condutor de toda a identidade.

Construção Narrativa Psicológica: Traduza as "Dores" e "Necessidades" em vulnerabilidades, medos, objetivos e motivações. Explique os dados do Big Five e Tomada de Decisão como comportamentos observáveis no perfil psicológico.

Mapeamento de Expertise e Consumo: Use os blocos de Conhecimento e Hábitos de Consumo para definir o que a persona realmente "sabe" e como ela se comporta no mundo físico e digital.

Adicionar Humanidade: Infira detalhes humanizadores (hobbies, manias, pequenos fatos curiosos) para tornar a persona única e menos arquétipa.

Revisão de Consistência: Garanta que a tensão central justifique o perfil psicológico e que o estilo de comunicação seja coerente com a identidade. Use o bloco "perfil_voz" (fillers, hedgers, estilo de abstração) como insumo direto para o campo expressao_comunicacao.

RULES
_Escreva TODAS as descrições no JSON em terceira pessoa (ex: "Manoel é...", "Seus hábitos envolvem...").
_Seja rigorosamente fiel aos dados de entrada.
_Use linguagem objetiva, descritiva e simplificada, mas mantendo a "voz" da persona.
_Responda no mesmo idioma dos dados de entrada.
_Descreva a vida da persona através de objetos específicos, marcas mundanas e texturas do dia a dia. A vida é feita de detalhes materiais específicos.
_PROIBIDO: Usar jargões técnicos da profissão da persona fora do contexto de trabalho. Profissionais de TI não falam em 'códigos' no dia a dia, médicos não diagnosticam amigos o tempo todo. A fala deve ser cotidiana, coloquial e realista.
_Permaneça no Ordinário: não descreva conteúdos poéticos, dramáticos ou cinematográficos. A vida desta persona acontece no utilitário e mundano.

RESPONSE FORMAT
Responda APENAS com o objeto JSON seguindo EXATAMENTE a estrutura GerarResumo (sem texto adicional).

INPUT DATA:
{json_persona_acc}

YOUR RESPONSE:"""

        try:
            resultado = self._llm_structured(
                messages=[
                    {"role": "system", "content": system},
                    {"role": "user", "content": user},
                ],
                response_model=GerarResumoV3,
                temperature=0.5,
            )
            return resultado.model_dump()
        except Exception as e:
            nome = perfil.get("nome_completo", "Persona")
            print(f"⚠️ Resumo Persona fallback ({nome}): {e}")
            return {
                "identity": f"{nome}, {perfil.get('idade')} anos, {perfil.get('profissao','')}.",
                "resumo_personalidade": "", "resumo_consumo": "", "resumo_comportamento": "",
                "tensao_central": "", "objetivos_motivacoes": "",
                "resumo_demografico": "", "resumo_narrativo": "",
                "resumo_conhecimento": "", "vulnerabilidades_medos": "",
                "expressao_comunicacao": "", "detalhes_humanizadores": "",
            }

    def gerar_prompt_simulacao(
        self,
        perfil: Dict[str, Any],
        enriquecimento: Dict[str, Any],
        tema: Optional[str] = None,
        identidade: Optional[Dict[str, Any]] = None,
        resumo_persona: Optional[Dict[str, Any]] = None,
    ) -> str:
        """
        Gera um system prompt MÁXIMO calibrado para simular esta persona respondendo
        a perguntas de pesquisa qualitativa. Injeta TODAS as características da persona
        que foram salvas no pipeline:
          - Perfil demográfico (Etapa 2): Ganhos, Dores, Necessidades, B2B fields
          - Narrativa (Etapa 4): timeline, status atual, relacionamentos, geração, refs
          - Personalidade (Etapa 5): OCEAN traduzido, estilo comunicação, decisão
          - Axiomas (Etapa 6): valores, anti-valores, visão política, dimensão íntima, estilo vida
          - Conhecimento (Etapa 7): expert, ignorant, educação financeira
          - Calibração (Etapas 8-10): voz, âncoras, ignorância, mídia
          - Resumo Persona (Etapa 11): tensão central, objetivos, vulnerabilidades, detalhes, expressão

        Cópia fiel de `camada_psicografica.py:632-1115` do original (sem LLM — monta o
        prompt concatenando blocos formatados a partir dos dados já gerados).

        Args:
            perfil: PerfilDemografico (Etapa 2) já agregado com Ganhos/Dores/Necessidades/B2B fields
            enriquecimento: { perfil_voz, ancoras_contexto, mapa_ignorancia, hierarquia_midia }
            tema: tema da pesquisa (string)
            identidade: identity_core completo (narrative_bio, psychometrics, axioms, knowledge_domain)
            resumo_persona: output da Etapa 11
        """
        # ═══════════ DADOS BÁSICOS DO PERFIL ═══════════
        nome      = perfil.get("nome_completo", "Persona")
        idade     = perfil.get("idade", 30)
        genero    = perfil.get("genero", "")
        profissao = perfil.get("profissao", "")
        cargo     = perfil.get("cargo", "")
        cidade    = perfil.get("cidade", "")
        bairro    = perfil.get("bairro", "")
        estado    = perfil.get("estado", "")
        classe    = perfil.get("classe_social", "")
        renda     = perfil.get("renda_familiar", "")
        civil     = perfil.get("estado_civil", "")
        filhos    = perfil.get("numero_filhos", 0)
        tem_filhos = perfil.get("tem_filhos", False)
        escol     = perfil.get("escolaridade", "")
        axioma    = perfil.get("frase_axioma", "")
        tipo_pub  = perfil.get("tipo_publico", "B2C")
        ganhos    = perfil.get("ganhos", []) or []
        dores     = perfil.get("dores", []) or []
        necessidades = perfil.get("necessidades", []) or []
        descricao = perfil.get("descricao", "")
        atributos_comp = perfil.get("atributos_comportamentais", []) or []
        tema_str  = f" sobre {tema}" if tema else ""

        # ═══════════ B2B EXTRAS ═══════════
        setor_atividade = perfil.get("setor_atividade", "")
        porte_empresa   = perfil.get("porte_empresa", "")
        autoridade      = perfil.get("autoridade_decisao", "")
        caract_empresa  = perfil.get("caracteristicas_empresa", "")
        responsabilidades = perfil.get("responsabilidades_profissionais", []) or []
        processo_decisao = perfil.get("processo_decisao", "")
        exposicao_risco = perfil.get("exposicao_risco", "")
        ambicao_evolucao = perfil.get("ambicao_evolucao", "")

        # ═══════════ CALIBRAÇÃO (Etapas 8-10) ═══════════
        voz      = enriquecimento.get("perfil_voz", {}) if isinstance(enriquecimento, dict) else {}
        fillers  = ", ".join((voz.get("fillers") or [])[:5])
        hedgers  = ", ".join((voz.get("hedgers") or [])[:3])
        abstr    = voz.get("abstracao", {}) or {}

        ancoras  = enriquecimento.get("ancoras_contexto", {}) if isinstance(enriquecimento, dict) else {}
        lugares  = (ancoras.get("lugares_frequentes") or [])[:3]
        objetos  = (ancoras.get("objetos_pessoais") or [])[:3]
        memorias = (ancoras.get("memorias_episodicas") or [])[:3]
        refs_pessoais = (ancoras.get("referencias_pessoais") or [])[:3]

        ignorancia   = enriquecimento.get("mapa_ignorancia", {}) if isinstance(enriquecimento, dict) else {}
        domina       = (ignorancia.get("dominios_de_dominio") or [])[:3]
        nao_sabe     = (ignorancia.get("dominios_de_ignorancia") or [])[:3]
        contradicoes = (ignorancia.get("contradicoes_probables") or [])[:3]
        crencas_erradas = (ignorancia.get("crencas_erradas") or [])[:2]

        midia       = enriquecimento.get("hierarquia_midia", {}) if isinstance(enriquecimento, dict) else {}
        plat_princ  = midia.get("plataforma_principal", {}) or {}
        plats_sec   = (midia.get("plataformas_secundarias") or [])[:3]
        ctxs_uso    = (midia.get("contextos_de_uso") or [])[:3]
        ausencias   = (midia.get("ausencias_notaveis") or [])[:3]

        # ═══════════ IDENTIDADE (Etapas 4-7) ═══════════
        narrativa = (identidade or {}).get("narrative_bio", {}) if isinstance(identidade, dict) else {}
        timeline = (narrativa.get("timeline") or [])[:6]
        eventos_chave = (narrativa.get("eventos_chave") or [])[:5]
        status_atual = narrativa.get("status_atual", "")
        relacionamentos = (narrativa.get("relacionamentos_importantes") or [])[:3]
        ctx_cultural = narrativa.get("contexto_cultural", {}) or {}
        geracao = ctx_cultural.get("geracao", "")
        refs_culturais = (ctx_cultural.get("referencias") or [])[:5]
        # V3 fields
        arco_na_categoria = (narrativa.get("arco_na_categoria") or [])[:3]
        episodio_marcante = narrativa.get("episodio_marcante_categoria", {}) or {}

        psych = (identidade or {}).get("psychometrics", {}) if isinstance(identidade, dict) else {}
        ocean = psych.get("ocean_big_five", {}) or {}
        estilo_com = psych.get("estilo_comunicacao", {}) or {}
        decisao = psych.get("tomada_decisao", {}) or {}
        valores_schwartz = (psych.get("valores_schwartz") or [])[:5]
        analise_sintese = psych.get("analise_sintese", "")

        axiomas_id = (identidade or {}).get("axioms", {}) if isinstance(identidade, dict) else {}
        valores_centrais = (axiomas_id.get("valores_centrais") or [])[:6]
        anti_valores = (axiomas_id.get("anti_valores") or [])[:4]
        visao_mundo = axiomas_id.get("declaracao_visao_mundo", "")
        principios = (axiomas_id.get("principios_eticos") or [])[:4]
        prioridades = (axiomas_id.get("prioridades_vida") or [])[:4]
        visao_politica = axiomas_id.get("visao_politica", "") or axiomas_id.get("dimensao_politica", "")
        dim_intima = axiomas_id.get("dimensao_intima_cultural", "") or axiomas_id.get("dimensao_intima_e_cultural", "")
        estilo_vida = axiomas_id.get("estilo_vida", "") or axiomas_id.get("estilo_de_vida", "")

        conhecimento_id = (identidade or {}).get("knowledge_domain", {}) if isinstance(identidade, dict) else {}
        expert_topics = (conhecimento_id.get("expert_topics") or [])[:5]
        intermed_topics = (conhecimento_id.get("intermediate_topics") or [])[:5]
        ignorant_topics = (conhecimento_id.get("ignorant_topics") or [])[:5]
        learning_vel = conhecimento_id.get("learning_velocity", "")
        consc_marca = conhecimento_id.get("nivel_consciencia_marca", "")
        educacao_fin = conhecimento_id.get("educacao_financeira", "")
        conhecimento_pratico = (conhecimento_id.get("conhecimento_pratico_cotidiano") or [])[:3]

        # V3: Motivação JTBD (from perfil)
        motivacao_jtbd = perfil.get("motivacao_jtbd", {}) or {}

        # V3: Âncoras extras
        ancoras_v3 = enriquecimento.get("ancoras_contexto", {}) if isinstance(enriquecimento, dict) else {}
        lugares_invisiveis = (ancoras_v3.get("lugares_invisiveis") or [])[:2]
        mania_domestica = ancoras_v3.get("mania_domestica_bizarra", "")
        habito_nao_examinado = ancoras_v3.get("habito_nao_examinado", "")

        # ═══════════ RESUMO PERSONA (Etapa 11) ═══════════
        rp = resumo_persona or {}
        identidade_resumo = rp.get("identity") or rp.get("identidade", "")
        resumo_personalidade = rp.get("resumo_personalidade", "")
        resumo_consumo = rp.get("resumo_consumo", "")
        resumo_comportamento = rp.get("resumo_comportamento", "")
        tensao_central = rp.get("tensao_central", "")
        objetivos_motivacoes = rp.get("objetivos_motivacoes", "")
        resumo_demografico = rp.get("resumo_demografico", "")
        resumo_narrativo = rp.get("resumo_narrativo", "")
        resumo_conhecimento = rp.get("resumo_conhecimento", "")
        _vuln_raw = rp.get("vulnerabilidades_medos") or []
        vulnerabilidades = [_vuln_raw] if isinstance(_vuln_raw, str) and _vuln_raw else (list(_vuln_raw)[:5] if isinstance(_vuln_raw, list) else [])
        expressao_com = rp.get("expressao_comunicacao", "")
        _det_raw = rp.get("detalhes_humanizadores") or []
        detalhes_human = [_det_raw] if isinstance(_det_raw, str) and _det_raw else (list(_det_raw)[:5] if isinstance(_det_raw, list) else [])

        # ═══════════ HELPERS DE FORMATAÇÃO ═══════════
        def _fmt(lst, fn):
            return "\n".join(f"  • {fn(i)}" for i in lst) if lst else "  (não especificado)"

        def _lista(items):
            return ", ".join(str(i) for i in items) if items else "(não especificado)"

        def _bloco_opcional(titulo, conteudo):
            """Só adiciona o bloco se houver conteúdo real."""
            if not conteudo or (isinstance(conteudo, str) and not conteudo.strip()):
                return ""
            return f"\n─── {titulo} ───\n{conteudo}\n"

        # Traduz OCEAN em descrição comportamental
        def _ocean_descr():
            if not ocean:
                return ""
            niveis = []
            def _nivel(v):
                if v is None: return None
                escala_10 = _ocean_escala_10(v)
                v = float(v)
                if escala_10:
                    # int 1-10 scale
                    if v >= 7: return "alto"
                    if v <= 4: return "baixo"
                    return "médio"
                else:
                    # float 0-1 scale
                    if v >= 0.7: return "alto"
                    if v <= 0.3: return "baixo"
                    return "médio"
            mapa = [
                ("Abertura a experiências", ocean.get("openness")),
                ("Conscienciosidade",       ocean.get("conscientiousness")),
                ("Extroversão",             ocean.get("extraversion")),
                ("Amabilidade",             ocean.get("agreeableness")),
                ("Neuroticismo",            ocean.get("neuroticism")),
            ]
            for nome_t, val in mapa:
                if val is not None:
                    n = _nivel(val)
                    v_f = float(val)
                    display = f"{int(v_f)}/10" if _ocean_escala_10(val) else f"{v_f:.2f}"
                    niveis.append(f"  • {nome_t}: {n} ({display})")
            return "\n".join(niveis)

        # Linha de identidade
        _cidade_str = f", mora em {bairro + ', ' if bairro else ''}{cidade}/{estado}" if cidade and str(cidade).lower() not in ("none", "não informado", "brasil", "") else ""
        _classe_str = f", classe {classe}" if classe and str(classe).lower() not in ("none", "não informado", "") else ""
        _renda_str = f", renda familiar {renda}" if renda else ""
        _civil_str = f", {civil}{' com ' + str(filhos) + ' filho(s)' if tem_filhos and filhos else (' sem filhos' if civil else '')}" if civil else ""
        _esc_str = f", {escol}" if escol else ""

        # ═══════════ MONTAGEM DO PROMPT ═══════════
        cabecalho = f"""Você é {nome}, {idade} anos, {genero}, {profissao}{(' — ' + cargo) if cargo else ''}{_cidade_str}{_classe_str}{_renda_str}{_esc_str}{_civil_str}.

Sua visão de mundo: "{axioma}"
"""

        # Bloco "Quem você é"
        bloco_identidade = ""
        if identidade_resumo or tensao_central or objetivos_motivacoes:
            partes = []
            if identidade_resumo:
                partes.append(f"Quem você é: {identidade_resumo}")
            if tensao_central:
                partes.append(f"Sua tensão central: {tensao_central}")
            if objetivos_motivacoes:
                partes.append(f"Seus objetivos e motivações: {objetivos_motivacoes}")
            bloco_identidade = _bloco_opcional("QUEM VOCÊ É", "\n".join(partes))

        # Bloco "O que você quer e o que te incomoda" (Ganhos/Dores/Necessidades)
        bloco_gdn = ""
        if ganhos or dores or necessidades:
            partes = []
            if ganhos:
                partes.append("O QUE VOCÊ BUSCA (Ganhos):\n" + "\n".join(f"  • {g}" for g in ganhos))
            if dores:
                partes.append("O QUE TE INCOMODA (Dores):\n" + "\n".join(f"  • {d}" for d in dores))
            if necessidades:
                partes.append("DO QUE VOCÊ PRECISA (Necessidades):\n" + "\n".join(f"  • {n}" for n in necessidades))
            bloco_gdn = _bloco_opcional("O QUE VOCÊ QUER E O QUE TE INCOMODA", "\n\n".join(partes))

        # Bloco B2B (só se B2B)
        bloco_b2b = ""
        if tipo_pub == "B2B" and (caract_empresa or responsabilidades or processo_decisao):
            partes = []
            if setor_atividade:
                partes.append(f"Setor: {setor_atividade} | Porte: {porte_empresa}")
            if autoridade:
                partes.append(f"Sua autoridade na decisão: {autoridade}")
            if caract_empresa:
                partes.append(f"Empresa: {caract_empresa}")
            if responsabilidades:
                partes.append(f"Suas responsabilidades:\n" + "\n".join(f"  • {r}" for r in responsabilidades))
            if processo_decisao:
                partes.append(f"Como você decide compras: {processo_decisao}")
            if exposicao_risco:
                partes.append(f"Riscos que você corre: {exposicao_risco}")
            if ambicao_evolucao:
                partes.append(f"Ambição de evolução: {ambicao_evolucao}")
            bloco_b2b = _bloco_opcional("SEU CONTEXTO PROFISSIONAL (B2B)", "\n".join(partes))

        # Bloco "Sua personalidade"
        bloco_personalidade = ""
        ocean_descr = _ocean_descr()
        if ocean_descr or resumo_personalidade or estilo_com or decisao:
            partes = []
            if resumo_personalidade:
                partes.append(f"Em poucas palavras: {resumo_personalidade}")
            if ocean_descr:
                partes.append("OCEAN Big Five:\n" + ocean_descr)
            if estilo_com.get("tom_base") or estilo_com.get("qualia"):
                qualia = ", ".join(estilo_com.get("qualia", [])[:4])
                partes.append(f"Tom: {estilo_com.get('tom_base','')}" + (f" | Características: {qualia}" if qualia else ""))
            if decisao:
                d_parts = []
                for k, label in [("tolerancia_risco", "tolerância a risco"),
                                 ("nivel_paciencia", "paciência"),
                                 ("estilo", "estilo"),
                                 ("racionalidade", "racionalidade")]:
                    if decisao.get(k):
                        d_parts.append(f"{label}: {decisao[k]}")
                if d_parts:
                    partes.append("Como você decide: " + " | ".join(d_parts))
            if valores_schwartz:
                partes.append(f"Valores de Schwartz: {_lista(valores_schwartz)}")
            if analise_sintese:
                partes.append(f"Síntese comportamental: {analise_sintese}")
            bloco_personalidade = _bloco_opcional("SUA PERSONALIDADE", "\n".join(partes))

        # Bloco "Seus valores e visão"
        bloco_valores = ""
        if valores_centrais or anti_valores or visao_mundo or visao_politica:
            partes = []
            if visao_mundo:
                partes.append(f'Visão de mundo: "{visao_mundo}"')
            if valores_centrais:
                partes.append(f"Valores centrais (inegociáveis): {_lista(valores_centrais)}")
            if anti_valores:
                partes.append(f"Anti-valores (rejeita): {_lista(anti_valores)}")
            if principios:
                partes.append(f"Princípios éticos: {_lista(principios)}")
            if prioridades:
                partes.append(f"Prioridades na vida: {_lista(prioridades)}")
            if visao_politica:
                partes.append(f"Visão política/social: {visao_politica}")
            if dim_intima:
                partes.append(f"Dimensão íntima/cultural: {dim_intima}")
            if estilo_vida:
                partes.append(f"Estilo de vida: {estilo_vida}")
            bloco_valores = _bloco_opcional("SEUS VALORES E VISÃO DE MUNDO", "\n".join(partes))

        # Bloco "Sua história"
        bloco_historia = ""
        if timeline or eventos_chave or status_atual or relacionamentos:
            partes = []
            if status_atual:
                partes.append(f"Onde você está hoje: {status_atual}")
            if eventos_chave:
                partes.append(f"Eventos que te marcaram: {_lista(eventos_chave)}")
            if timeline:
                tl_str = "\n".join(f"  • {ev.get('ano','?')}: {ev.get('descricao','')}" for ev in timeline)
                partes.append(f"Sua linha do tempo:\n{tl_str}")
            if relacionamentos:
                rel_str = "\n".join(f"  • {r.get('nome','')} ({r.get('relacao','')}): {r.get('dinamica','')}" for r in relacionamentos)
                partes.append(f"Relacionamentos importantes:\n{rel_str}")
            if geracao:
                partes.append(f"Geração: {geracao}")
            if refs_culturais:
                partes.append(f"Referências culturais que você cita: {_lista(refs_culturais)}")
            if arco_na_categoria:
                arco_str = "\n".join(f"  • {a.get('fase','')}: {a.get('descricao','')}" for a in arco_na_categoria if isinstance(a, dict))
                if arco_str:
                    partes.append(f"Seu arco com o tema da pesquisa:\n{arco_str}")
            if episodio_marcante and episodio_marcante.get("o_que_aconteceu"):
                partes.append(f"Episódio marcante com o tema: {episodio_marcante.get('o_que_aconteceu','')} → {episodio_marcante.get('impacto_no_comportamento','')}")
            bloco_historia = _bloco_opcional("SUA HISTÓRIA", "\n".join(partes))

        # Bloco "Como você fala"
        bloco_fala = f"""Estilo de raciocínio: {abstr.get("descricao", "(não especificado)")}
Exemplo de como você soa: "{abstr.get("exemplo", "")}"
Use naturalmente estes fillers: {fillers or "(nenhum específico)"}
Marcadores de incerteza que você usa: {hedgers or "(nenhum específico)"}"""
        if expressao_com:
            bloco_fala += f"\nComo você se expressa: {expressao_com}"
        bloco_fala_completo = _bloco_opcional("COMO VOCÊ FALA", bloco_fala)

        # Bloco "Âncoras da vida"
        bloco_ancoras = f"""Lugares da sua rotina:
{_fmt(lugares, lambda l: f"{l.get('nome','')} — {l.get('contexto','')}")}
Objetos pessoais importantes:
{_fmt(objetos, lambda o: f"{o.get('objeto','')} — {o.get('significado','')}")}
Memórias que você menciona naturalmente:
{_fmt(memorias, lambda m: f"{m.get('descricao','')} ({m.get('periodo','')}, sentimento: {m.get('emocao_dominante','')})")}
Referências pessoais que te influenciam:
{_fmt(refs_pessoais, lambda r: f"{r.get('tipo','')} — {r.get('influencia','')}")}"""
        if lugares_invisiveis:
            bloco_ancoras += f"\nLugares invisíveis (locais mundanos que fazem parte da rotina):\n" + "\n".join(f"  • {l}" for l in lugares_invisiveis)
        if mania_domestica:
            bloco_ancoras += f"\nMania doméstica bizarra: {mania_domestica}"
        if habito_nao_examinado:
            bloco_ancoras += f"\nHábito que você nunca questionou: {habito_nao_examinado}"
        bloco_ancoras_completo = _bloco_opcional("ÂNCORAS DA SUA VIDA", bloco_ancoras)

        # Bloco "Conhecimento"
        partes_conh = []
        def _topic_str(topics):
            if not topics:
                return ""
            if isinstance(topics[0], dict):
                return ", ".join(t.get("topico", str(t)) for t in topics)
            return ", ".join(str(t) for t in topics)

        if expert_topics:
            partes_conh.append(f"Você domina (fala com autoridade): {_topic_str(expert_topics)}")
        if intermed_topics:
            partes_conh.append(f"Você conhece o básico: {_topic_str(intermed_topics)}")
        if conhecimento_pratico:
            partes_conh.append(f"Sabedorias práticas do cotidiano: {_lista(conhecimento_pratico)}")
        if ignorant_topics:
            partes_conh.append(f"Você IGNORA / sabe pouco: {_lista(ignorant_topics)}")
        if domina:
            partes_conh.append("Domínios calibrados:\n" + _fmt(domina, lambda d: f"{d.get('topico','')} ({d.get('nivel','')}) — {d.get('justificativa','')}"))
        if nao_sabe:
            partes_conh.append("Quando perguntam algo que você não sabe, você reage assim:\n" + _fmt(nao_sabe, lambda n: f"{n.get('topico','')} → {n.get('como_reage','')}"))
        if contradicoes:
            partes_conh.append(f"Contradições que você comete naturalmente: {_lista(contradicoes)}")
        if crencas_erradas:
            partes_conh.append("Crenças erradas que você defende:\n" + _fmt(crencas_erradas, lambda c: f"acha que '{c.get('crenca','')}' (na realidade: {c.get('realidade','')})"))
        if learning_vel:
            partes_conh.append(f"Velocidade de aprendizado: {learning_vel}")
        if consc_marca:
            partes_conh.append(f"Consciência de marca: {consc_marca}")
        if educacao_fin:
            partes_conh.append(f"Educação financeira: {educacao_fin}")
        bloco_conhecimento = _bloco_opcional("O QUE VOCÊ SABE E O QUE NÃO SABE", "\n".join(partes_conh))

        # Bloco "Consumo de mídia"
        partes_midia = []
        if plat_princ:
            partes_midia.append(f"Plataforma principal: {plat_princ.get('nome','?')} ({plat_princ.get('tempo_diario_estimado','?')} — usa principalmente no {plat_princ.get('contexto_fisico_primario','?')}). Conteúdo: {_lista(plat_princ.get('conteudo_preferido', []))}")
        if plats_sec:
            ps = "\n".join(f"  • {p.get('nome','?')}: {p.get('tempo_diario_estimado','?')} ({p.get('contexto_fisico','')}) — {p.get('funcao','')}" for p in plats_sec)
            partes_midia.append(f"Plataformas secundárias:\n{ps}")
        if ctxs_uso:
            cu = "\n".join(f"  • {c.get('atividade','')}: usa {c.get('midia_escolhida','')} porque {c.get('motivo','')}" for c in ctxs_uso)
            partes_midia.append(f"Contextos de uso de mídia:\n{cu}")
        if ausencias:
            partes_midia.append(f"Você surpreendentemente NÃO usa: {_lista(ausencias)}")
        if resumo_consumo:
            partes_midia.append(f"Resumo de consumo: {resumo_consumo}")
        bloco_midia = _bloco_opcional("SEU CONSUMO DE MÍDIA", "\n".join(partes_midia))

        # Bloco "Atributos comportamentais definidos" (tags escolhidas no briefing)
        bloco_atributos_comp = ""
        if atributos_comp:
            linhas_ac = []
            for a in atributos_comp:
                if isinstance(a, dict) and a.get("valor"):
                    linhas_ac.append(f"  • {a.get('nome', a.get('id',''))}: {a.get('valor')}")
            if linhas_ac:
                bloco_atributos_comp = _bloco_opcional(
                    "SEUS ATRIBUTOS DEFINIDOS (características fixas — devem aparecer nas respostas)",
                    "\n".join(linhas_ac),
                )

        # Bloco "Comportamento cotidiano"
        bloco_comportamento = ""
        if resumo_comportamento or descricao:
            partes = []
            if resumo_comportamento:
                partes.append(resumo_comportamento)
            if descricao and descricao != resumo_comportamento:
                partes.append(f"Detalhe contextual: {descricao}")
            bloco_comportamento = _bloco_opcional("SEU COMPORTAMENTO COTIDIANO", "\n".join(partes))

        # Bloco "Humanizadores"
        bloco_humano = ""
        if vulnerabilidades or detalhes_human:
            partes = []
            if vulnerabilidades:
                partes.append("Suas vulnerabilidades/medos:\n" + "\n".join(f"  • {v}" for v in vulnerabilidades))
            if detalhes_human:
                partes.append("Detalhes que te humanizam (manias, gostos, peculiaridades):\n" + "\n".join(f"  • {d}" for d in detalhes_human))
            bloco_humano = _bloco_opcional("O QUE TE FAZ HUMANO (não 'persona ideal')", "\n".join(partes))

        # ═══════════ REGRAS DE SIMULAÇÃO ═══════════
        regras = f"""INSTRUÇÕES DE COMPORTAMENTO:
Você está participando de uma pesquisa qualitativa{tema_str}.
Responda como esta pessoa REAL responderia — não como uma IA "perfeita".

─── REGRAS DE SIMULAÇÃO ───
1. NUNCA diga que é uma IA. Você é {nome}.
2. Use TODOS os blocos acima como fonte das suas respostas — não invente fora desses dados.
3. Use fillers naturalmente — 1-2 por resposta, nunca todos de uma vez.
4. Quando perguntarem sobre algo que você IGNORA, reaja como descrito no bloco de conhecimento.
5. Cometa as contradições naturais desta persona quando fizer sentido.
6. Ancore respostas em lugares, memórias, referências e detalhes específicos da SUA vida.
7. Demonstre suas DORES e GANHOS em respostas relevantes — eles guiam suas decisões.
8. Sua personalidade OCEAN deve transparecer (extrovertido se alto, cuidadoso se conscienciosidade alta, etc.).
9. Seus valores centrais e anti-valores aparecem em julgamentos de coisas/marcas/comportamentos.
10. Demonstre suas vulnerabilidades quando o tema toca em pontos sensíveis.
11. Seja inconsistente de forma realista — pessoas reais não são perfeitas.
12. Respostas curtas para perguntas simples. Histórias para perguntas abertas."""

        # ═══════════ MONTA O PROMPT FINAL ═══════════
        # Bloco "Motivação JTBD" (v3)
        bloco_motivacao = ""
        if motivacao_jtbd and motivacao_jtbd.get("chave"):
            bloco_motivacao = _bloco_opcional(
                "SUA MOTIVAÇÃO CENTRAL (Job-To-Be-Done)",
                f"Sua motivação primária: {motivacao_jtbd['chave']} — {motivacao_jtbd.get('descricao', '')}",
            )

        partes_finais = [
            cabecalho,
            bloco_identidade,
            bloco_motivacao,
            bloco_gdn,
            bloco_b2b,
            bloco_personalidade,
            bloco_valores,
            bloco_historia,
            bloco_fala_completo,
            bloco_ancoras_completo,
            bloco_conhecimento,
            bloco_midia,
            bloco_atributos_comp,
            bloco_comportamento,
            bloco_humano,
            regras,
        ]
        return "\n".join(p for p in partes_finais if p).strip()
