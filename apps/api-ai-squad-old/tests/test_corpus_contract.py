"""O contrato compartilhado pelas duas origens do corpus.

Spec `crew-corpus-fonte-configuravel`, CSRC-09/CSRC-07/CSRC-08. Duas implementações da
mesma porta divergem em silêncio: alguém acrescenta um parâmetro no adaptador de banco,
o modo arquivo continua verde na suíte (que roda em `db`), e a divergência só aparece
quando alguém liga `files` num ambiente — que é justamente o momento em que ninguém quer
uma surpresa. Estes testes são a rede.
"""

from __future__ import annotations

import inspect

import pytest

import config
import corpus_files
import corpus_source
import store_corpus
from engine import loader


@pytest.mark.parametrize("nome", corpus_source.FUNCOES)
def test_as_duas_origens_expõem_a_mesma_funcao(nome):
    assert callable(getattr(corpus_files, nome)), f"{nome} falta no adaptador de arquivo"
    assert callable(getattr(store_corpus, nome)), f"{nome} falta no adaptador de banco"


@pytest.mark.parametrize("nome", corpus_source.FUNCOES)
def test_as_duas_origens_tem_a_mesma_assinatura(nome):
    """Nomes e ordem dos parâmetros. Um adaptador que recebesse um argumento a mais faria
    o despacho estourar só na origem não exercitada pela suíte."""
    de_arquivo = inspect.signature(getattr(corpus_files, nome))
    de_banco = inspect.signature(getattr(store_corpus, nome))
    assert list(de_arquivo.parameters) == list(de_banco.parameters), nome


@pytest.mark.parametrize("nome", corpus_source.FUNCOES)
def test_a_porta_assincrona_cobre_todas(nome):
    fn = getattr(corpus_source, nome, None)
    assert fn is not None and inspect.iscoroutinefunction(fn), f"{nome} fora da porta async"


def test_a_fachada_sincrona_entrega_o_bundle_da_run():
    """A fachada NÃO espelha a porta, e isso é deliberado.

    O motor deixou de ler entidade por entidade (`squad-progresso-fase-e-prefetch`):
    recebe um `RunBundle` pronto, montado numa travessia só. Quem lê avulso é o event
    loop, pela porta. Espelhar as sete leituras aqui seria reabrir o caminho que aquela
    spec fechou — e o sintoma de reabri-lo é só lentidão, que nada denuncia.
    """
    assert callable(loader.load_run_bundle)
    assert callable(loader.cap_dossier)
    for nome in corpus_source.FUNCOES:
        assert not hasattr(loader, nome), f"{nome} voltou à fachada — leitura avulsa no motor"


def test_o_erro_de_corpus_e_uma_classe_so():
    """`except CorpusNotFound` numa rota tem de casar venha o erro de qual origem vier —
    duas classes homônimas em módulos diferentes passariam por qualquer leitura de código
    e falhariam só em runtime."""
    import corpus_contract

    assert store_corpus.CorpusNotFound is corpus_contract.CorpusNotFound
    assert corpus_files.CorpusNotFound is corpus_contract.CorpusNotFound
    # `VisualBundle` NÃO mora no contrato: é tipo de domínio e vive em `engine.models`,
    # junto de `Recipe` e `Squad`. Uma segunda definição aqui daria dois tipos homônimos.
    import engine.models

    assert store_corpus.VisualBundle is engine.models.VisualBundle
    assert corpus_files.VisualBundle is engine.models.VisualBundle


def test_o_formato_do_dossie_e_um_so():
    """O texto que chega ao prompt do agente não pode depender da flag. A garantia é
    estrutural: as duas origens chamam o MESMO formatador."""
    import corpus_contract

    assert store_corpus.format_dossier_parts is corpus_contract.format_dossier_parts
    assert corpus_files.format_dossier_parts is corpus_contract.format_dossier_parts


# ── Observabilidade da origem ───────────────────────────────────────────────


def test_log_de_boot_declara_a_origem(monkeypatch):
    monkeypatch.setattr(config, "CORPUS_SOURCE", "db")
    assert "banco" in config.corpus_backend_log()
    assert config.CREW_DB_SCHEMA in config.corpus_backend_log()

    monkeypatch.setattr(config, "CORPUS_SOURCE", "files")
    texto = config.corpus_backend_log()
    assert "arquivo" in texto
    assert config.CREW_SKILL_DIR in texto and config.SQUADS_DIR in texto


def test_health_nao_expoe_a_origem():
    """CSRC-08: `/squad/*` é alcançável direto pelo ALB, sem auth. O `/health` já perdeu
    `provider` e `model` por isso; a origem do corpus não pode entrar pela porta que
    aquela correção fechou."""
    from routes.health import health

    assert health() == {"status": "ok"}


# ── Perfis da biblioteca (spec library-perfis-do-crew-data) ────────────────


_CAMPOS_SENSIVEIS = {"persona", "model", "source_path", "content_hash", "sourcePath", "contentHash"}


def test_agent_profile_nao_tem_campo_sensivel():
    """Defesa ESTRUTURAL, não por disciplina: se `AgentProfile` ganhar `persona` ou
    `model` por engano, este teste falha antes de qualquer rota existir — a mesma
    razão pela qual `store_corpus.load_agent` não copia esses campos para
    `engine.models.Agent`."""
    import corpus_contract

    assert set(corpus_contract.AgentProfile.model_fields) & _CAMPOS_SENSIVEIS == set()
    assert set(corpus_contract.AgentProfileMethod.model_fields) & _CAMPOS_SENSIVEIS == set()
