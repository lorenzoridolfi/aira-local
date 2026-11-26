#!/usr/bin/env python
"""Ingestor do corpus: `crew_data/` + `crew_data/squads/` → tabelas `crew_*` do schema.

Re-executável a cada mudança do corpus — por isso a migration cria as tabelas vazias e
NÃO embute snapshot (diferente do `alembic/catalog_seed.py`, 3.9k linhas congeladas).

O banco é ESPELHO da fonte, não acumulador: o que sumiu do filesystem é removido. Daí a
guarda de `load_corpus` contra corpus vazio — um `CREW_SKILL_DIR` errado apagaria tudo.

Engine SÍNCRONA (psycopg2), não o `db.py`: este é um CLI sem event loop, e a ponte
`db_call` do `db.py` só funciona com o `APP_LOOP` do ASGI vivo. Mesmo precedente do
`alembic/env.py`.

Uso:
    .venv/bin/python scripts/ingest_crew_data.py [--dry-run]
                     [--skill-dir PATH] [--squads-dir PATH]

⚠ `import config` é fail-loud: sem `AWS_SECRET_ARN`/`AWS_SECRET_NAME` o script nem sobe,
porque o serviço lê TODA a config do secret compartilhado e não tem default para cair.
Rodando em dev/Fargate isso já está no ambiente. Para apontar para um banco descartável
local, exporte antes as mesmas envs que a suíte injeta (ver `_TEST_ENV` no `conftest.py`)
— em especial `CREW_DB_SCHEMA` e `CREW_SKILL_DIR` — mais a `DATABASE_URL` do banco alvo.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from dataclasses import dataclass, field
from typing import Callable, Iterable

_APP_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(_APP_ROOT, "src"))

from sqlalchemy import create_engine, select  # noqa: E402
from sqlalchemy.engine import Connection  # noqa: E402

import config  # noqa: E402
import models  # noqa: E402
from corpus.entities import CorpusError  # noqa: E402
from corpus.graph import CorpusGraph  # noqa: E402
from corpus.parser import load_corpus  # noqa: E402


def _j(valor) -> str | None:
    """Lista/dict → JSON em Text, seguindo a convenção do serviço."""
    return json.dumps(valor, ensure_ascii=False) if valor else None


def _b(valor) -> int:
    """Flag booleana → 0/1 em Integer, como as tabelas de sessão."""
    return 1 if valor else 0


# ── Mapeamento entidade → linha ─────────────────────────────────────────────


@dataclass(frozen=True)
class Familia:
    """Uma coleção do grafo e a tabela onde ela mora."""

    nome: str
    orm: type
    chave: tuple[str, ...]
    linhas: Callable[[CorpusGraph], Iterable[dict]]


def _linha_artefato(a) -> dict:
    return dict(path=a.path, filename=a.filename, category=a.category, html=a.html,
                context_schema=a.context_schema, source_path=a.source_path,
                content_hash=a.content_hash)


def _linha_agente(a) -> dict:
    return dict(slug=a.slug, name=a.name, archetype=a.archetype, description=a.description,
                model=a.model, uses_methods=_b(a.uses_methods), uses_dossiers=_b(a.uses_dossiers),
                uses_datasets=_b(a.uses_datasets), default_knowledge=_j(a.default_knowledge),
                persona=a.persona, source_path=a.source_path, content_hash=a.content_hash)


def _linha_dossie(d) -> dict:
    return dict(slug=d.slug, name=d.name, description=d.description, sources=_j(d.sources),
                index_body=d.index_body, source_path=d.source_path, content_hash=d.content_hash)


def _linha_metodo(m) -> dict:
    return dict(slug=m.slug, name=m.name, kind=m.kind, description=m.description,
                sources=_j(m.sources), visual_artifact_path=m.visual_artifact_path,
                modes=_j(m.modes), body=m.body, source_path=m.source_path,
                content_hash=m.content_hash)


def _linha_receita(r) -> dict:
    return dict(slug=r.slug, name=r.name, backbone=r.backbone,
                readout_template=r.readout_template, body=r.body, source_path=r.source_path,
                content_hash=r.content_hash)


def _linha_slice(s) -> dict:
    return dict(dossier_slug=s.dossier_slug, slice=s.slice, filename=s.filename,
                sources=_j(s.sources), body=s.body, ordinal=s.ordinal,
                content_hash=s.content_hash)


def _linha_papel(p) -> dict:
    return dict(recipe_slug=p.recipe_slug, role_id=p.role_id, archetype=p.archetype,
                hint=p.hint, min_count=p.min_count, max_count=p.max_count, ordinal=p.ordinal)


def _linha_fase(f) -> dict:
    return dict(recipe_slug=f.recipe_slug, phase_id=f.phase_id, name=f.name,
                primitive=f.primitive, participants=_j(f.participants), tasks=_j(f.tasks),
                rounds=_j(f.rounds), slots=_j(f.slots), artifact=f.artifact,
                variant=f.variant, gate=f.gate, hitl=_b(f.hitl), ordinal=f.ordinal)


def _linha_tensao(t) -> dict:
    return dict(agent_slug=t.agent_slug, tension_slug=t.tension_slug, ordinal=t.ordinal)


def _linha_instrumento(b) -> dict:
    return dict(agent_slug=b.agent_slug, method_slug=b.method_slug, purpose=b.purpose,
                modes=_j(b.modes), ordinal=b.ordinal)


def _linha_dossie_do_agente(b) -> dict:
    return dict(agent_slug=b.agent_slug, ordinal=b.ordinal, dossier_slug=b.dossier_slug,
                files=_j(b.files), purpose=b.purpose)


def _linha_manifesto(m) -> dict:
    return dict(slug=m.slug, name=m.name, recipe_slug=m.recipe_slug,
                description=m.description, language=m.language,
                orchestrator_title=m.orchestrator_title, synthesizer_agent=m.synthesizer_agent,
                quality_gate_enabled=_b(m.quality_gate_enabled),
                quality_gate_rubric=m.quality_gate_rubric, context=m.context,
                posture=_j(m.posture), source_path=m.source_path, content_hash=m.content_hash)


def _linha_membro(m) -> dict:
    return dict(manifest_slug=m.manifest_slug, ordinal=m.ordinal, recipe_slug=m.recipe_slug,
                role=m.role, agent_slug=m.agent_slug, dossier_slug=m.dossier_slug)


# ORDEM TOPOLÓGICA: o alvo de cada FK já existe quando a linha é inserida. A remoção e o
# DROP percorrem esta lista ao contrário. Sem isto o INSERT falha — de propósito: adiar a
# checagem com DEFERRABLE esconderia erro de ordem.
FAMILIAS: tuple[Familia, ...] = (
    Familia("visual_artifacts", models.CrewVisualArtifactORM, ("path",),
            lambda g: (_linha_artefato(x) for x in g.visual_artifacts)),
    Familia("agents", models.CrewAgentORM, ("slug",),
            lambda g: (_linha_agente(x) for x in g.agents)),
    Familia("dossiers", models.CrewDossierORM, ("slug",),
            lambda g: (_linha_dossie(x) for x in g.dossiers)),
    Familia("methods", models.CrewMethodORM, ("slug",),
            lambda g: (_linha_metodo(x) for x in g.methods)),
    Familia("recipes", models.CrewRecipeORM, ("slug",),
            lambda g: (_linha_receita(x) for x in g.recipes)),
    Familia("dossier_slices", models.CrewDossierSliceORM, ("dossier_slug", "slice"),
            lambda g: (_linha_slice(x) for x in g.dossier_slices)),
    Familia("recipe_roles", models.CrewRecipeRoleORM, ("recipe_slug", "role_id"),
            lambda g: (_linha_papel(x) for x in g.recipe_roles)),
    Familia("recipe_phases", models.CrewRecipePhaseORM, ("recipe_slug", "phase_id"),
            lambda g: (_linha_fase(x) for x in g.recipe_phases)),
    Familia("agent_tensions", models.CrewAgentTensionORM, ("agent_slug", "tension_slug"),
            lambda g: (_linha_tensao(x) for x in g.agent_tensions)),
    Familia("agent_methods", models.CrewAgentMethodORM, ("agent_slug", "method_slug"),
            lambda g: (_linha_instrumento(x) for x in g.agent_methods)),
    Familia("agent_dossiers", models.CrewAgentDossierORM, ("agent_slug", "ordinal"),
            lambda g: (_linha_dossie_do_agente(x) for x in g.agent_dossiers)),
    Familia("manifests", models.CrewSquadManifestORM, ("slug",),
            lambda g: (_linha_manifesto(x) for x in g.manifests)),
    Familia("manifest_members", models.CrewSquadManifestMemberORM, ("manifest_slug", "ordinal"),
            lambda g: (_linha_membro(x) for x in g.manifest_members)),
)


# ── Diff ────────────────────────────────────────────────────────────────────


@dataclass
class Plano:
    """O que mudar numa família. `removidos` guarda só as chaves — é tudo que o DELETE
    precisa."""

    inseridos: list[dict] = field(default_factory=list)
    atualizados: list[dict] = field(default_factory=list)
    removidos: list[tuple] = field(default_factory=list)
    inalterados: int = 0

    @property
    def mudou(self) -> bool:
        return bool(self.inseridos or self.atualizados or self.removidos)

    def resumo(self) -> str:
        return (f"+{len(self.inseridos)} ~{len(self.atualizados)} "
                f"-{len(self.removidos)} ={self.inalterados}")


def diff(desejado: dict[tuple, dict], atual: dict[tuple, dict], *, chave: tuple[str, ...]) -> Plano:
    """Compara o corpus (desejado) com o banco (atual).

    Nas tabelas-raiz a comparação é pelo `content_hash`: ele resume o arquivo inteiro, e
    comparar `persona`/`html`/`body` a cada execução seria caro e redundante. Nas junções,
    que não têm arquivo próprio, compara a linha toda.
    """
    p = Plano()
    for k in sorted(desejado):
        nova = desejado[k]
        antiga = atual.get(k)
        if antiga is None:
            p.inseridos.append(nova)
        elif _mudou(nova, antiga):
            p.atualizados.append(nova)
        else:
            p.inalterados += 1
    p.removidos = sorted(set(atual) - set(desejado))
    return p


def _mudou(nova: dict, antiga: dict) -> bool:
    if "content_hash" in nova:
        return nova["content_hash"] != antiga.get("content_hash")
    return any(nova[c] != antiga.get(c) for c in nova)


# ── Leitura do estado atual ─────────────────────────────────────────────────


def _estado_atual(conn: Connection, familia: Familia) -> dict[tuple, dict]:
    colunas = [c.name for c in familia.orm.__table__.columns]
    linhas = conn.execute(select(familia.orm.__table__)).mappings().all()
    return {
        tuple(linha[c] for c in familia.chave): {c: linha[c] for c in colunas}
        for linha in linhas
    }


def planejar(grafo: CorpusGraph, conn: Connection) -> dict[str, Plano]:
    """Plano de mudanças por família, sem escrever nada."""
    planos: dict[str, Plano] = {}
    for familia in FAMILIAS:
        desejado = {
            tuple(linha[c] for c in familia.chave): linha for linha in familia.linhas(grafo)
        }
        planos[familia.nome] = diff(
            desejado, _estado_atual(conn, familia), chave=familia.chave
        )
    return planos


def relatorio(planos: dict[str, Plano]) -> str:
    largura = max(len(n) for n in planos)
    linhas = [f"{'família':<{largura}}  inseridos  atualizados  removidos  inalterados"]
    for nome, p in planos.items():
        linhas.append(
            f"{nome:<{largura}}  {len(p.inseridos):>9}  {len(p.atualizados):>11}  "
            f"{len(p.removidos):>9}  {p.inalterados:>11}"
        )
    total = sum(len(p.inseridos) + len(p.atualizados) + len(p.removidos) for p in planos.values())
    linhas.append(f"\ntotal de alterações: {total}")
    return "\n".join(linhas)


# ── Aplicação do plano ──────────────────────────────────────────────────────


def aplicar(conn: Connection, planos: dict[str, Plano], *, _falhar_em: str | None = None) -> None:
    """Aplica o plano na conexão dada. O CHAMADOR abre a transação — tudo-ou-nada.

    Duas passadas em sentidos opostos:
      · DELETE na ordem topológica INVERSA (filha antes do pai);
      · INSERT/UPDATE na ordem direta (pai antes da filha).

    Sem `SET CONSTRAINTS DEFERRED`: adiar a checagem esconderia erro de ordem, que é
    justamente o que a FK deve expor.

    `_falhar_em` existe só para o teste provar o rollback; não é opção de linha de comando.
    """
    for familia in reversed(FAMILIAS):
        plano = planos[familia.nome]
        if not plano.removidos:
            continue
        tabela = familia.orm.__table__
        for chave in plano.removidos:
            conn.execute(
                tabela.delete().where(
                    *[tabela.c[col] == valor for col, valor in zip(familia.chave, chave)]
                )
            )

    for familia in FAMILIAS:
        if familia.nome == _falhar_em:
            raise RuntimeError(f"falha simulada na família '{_falhar_em}'")
        plano = planos[familia.nome]
        tabela = familia.orm.__table__
        if plano.inseridos:
            conn.execute(tabela.insert(), plano.inseridos)
        for linha in plano.atualizados:
            conn.execute(
                tabela.update().where(
                    *[tabela.c[col] == linha[col] for col in familia.chave]
                ),
                linha,
            )


def corpus_hash(grafo: CorpusGraph) -> str:
    """Impressão digital do corpus inteiro: hash dos hashes das raízes, em ordem estável.
    Um único valor que responde 'o banco tem ESTA versão do corpus?'."""
    import hashlib

    partes = sorted(
        x.content_hash
        for colecao in (grafo.agents, grafo.methods, grafo.dossiers, grafo.recipes,
                        grafo.visual_artifacts, grafo.manifests, grafo.dossier_slices)
        for x in colecao
    )
    return hashlib.sha256("".join(partes).encode()).hexdigest()


def auditar(conn: Connection, grafo: CorpusGraph | None, planos: dict[str, Plano] | None,
            skill_dir: str, squads_dir: str, *, status: str, started: str | None = None,
            error: str | None = None) -> None:
    """Grava a linha de `crew_ingest_runs`. Execução com FALHA também é registrada — uma
    auditoria que só guarda sucesso não serve para explicar um banco desatualizado."""
    from datetime import datetime

    agora = datetime.now().isoformat(timespec="seconds")
    totais = (
        {nome: len(p.inseridos) + len(p.atualizados) + p.inalterados
         for nome, p in planos.items()}
        if planos else {}
    )
    conn.execute(
        models.CrewIngestRunORM.__table__.insert(),
        dict(
            started=started or agora,
            finished=agora,
            source_dir=skill_dir,
            squads_dir=squads_dir,
            status=status,
            error=error,
            totals=_j(totais),
            corpus_hash=corpus_hash(grafo) if grafo else None,
        ),
    )


def build_engine():
    """Engine síncrona do CLI — mesma fonte de URL do Alembic."""
    return create_engine(config.get_settings().sync_database_url)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Ingere o corpus do crew_data no schema do serviço.")
    parser.add_argument("--dry-run", action="store_true",
                        help="calcula e imprime o plano sem escrever nada")
    parser.add_argument("--skill-dir", default=config.CREW_SKILL_DIR,
                        help="raiz do corpus (default: CREW_SKILL_DIR)")
    parser.add_argument("--squads-dir", default=config.SQUADS_DIR,
                        help="pasta dos manifestos (default: <app>/crew_data/squads)")
    args = parser.parse_args(argv)

    # Validação ANTES de qualquer acesso de escrita: corpus quebrado não pode chegar perto
    # do banco.
    try:
        grafo = load_corpus(args.skill_dir, args.squads_dir)
    except CorpusError as e:
        print(f"corpus inválido — nada foi escrito:\n{e}", file=sys.stderr)
        return 2

    from datetime import datetime

    engine = build_engine()
    started = datetime.now().isoformat(timespec="seconds")
    try:
        if args.dry_run:
            with engine.connect() as conn:
                planos = planejar(grafo, conn)
            print(relatorio(planos))
            print("\n--dry-run: nada foi escrito.")
            return 0

        try:
            # UMA transação: plano, aplicação e auditoria de sucesso commitam juntos.
            with engine.begin() as conn:
                planos = planejar(grafo, conn)
                aplicar(conn, planos)
                auditar(conn, grafo, planos, args.skill_dir, args.squads_dir,
                        status="ok", started=started)
        except Exception as e:
            # A auditoria de erro precisa de transação NOVA: a anterior já rolou de volta.
            with engine.begin() as conn:
                auditar(conn, grafo, None, args.skill_dir, args.squads_dir,
                        status="error", started=started, error=str(e)[:2000])
            print(f"ingestão falhou — nada foi gravado:\n{e}", file=sys.stderr)
            return 1

        print(relatorio(planos))
        return 0
    finally:
        engine.dispose()


if __name__ == "__main__":
    raise SystemExit(main())
