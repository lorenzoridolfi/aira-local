"""Escreve os canvas CONCEITUAIS da v4: o mapa geral (canvas/00-mapa.canvas) e as seis chains
(canvas/01..06-*.canvas).

Cada nó `file` aponta para uma nota do vault; cada nó `text` é um passo em linguagem simples
que não merece nota própria. O layout é declarado aqui, em colunas e linhas, porque é o que
faz um canvas ser legível; o graph view automático já existe para o layout que ninguém
escolheu. O texto segue as regras do vault: português simples, sem travessão.

Reescrito em 02/11/2026 para a v4. Os canvas antigos descreviam o mecanismo do motor
antigo (runner, spawn, executor por thread) e foram substituídos.

Como rodar (qualquer python 3.10+, sem dependências), da raiz do repositório:

    python docs/vault/_scripts/gerar-canvas-chains.py
"""

from __future__ import annotations

import json
import os

AQUI = os.path.dirname(os.path.abspath(__file__))
VAULT = os.path.normpath(os.path.join(AQUI, ".."))

# Cores do Obsidian: 1 vermelho · 2 laranja · 3 amarelo · 4 verde · 5 ciano · 6 roxo
C_SQUAD, C_FASE, C_AGENTE, C_METODO, C_DOSSIE, C_EXEC = "6", "5", "4", "3", "2", "1"

ENT = "10-entidades"
CHV = "20-chaves"
CHN = "30-chains"
JOR = "60-jornadas"

ANTIGOS = [
    "canvas/01-autoria.canvas",
    "canvas/02-repertorio.canvas",
    "canvas/03-execucao.canvas",
    "canvas/04-injecao.canvas",
    "canvas/05-procedencia.canvas",
]


class Canvas:
    def __init__(self) -> None:
        self.nodes: list[dict] = []
        self.edges: list[dict] = []
        self._n = 0

    def _id(self) -> str:
        self._n += 1
        return f"c{self._n:04d}"

    def _no(self, d: dict, color: str | None) -> str:
        if color:
            d["color"] = color
        self.nodes.append(d)
        return d["id"]

    def file(self, rel: str, col: float, row: float, *, w: int = 280, h: int = 90, color: str | None = None) -> str:
        if not os.path.exists(os.path.join(VAULT, rel)):
            raise SystemExit(f"nota não existe: {rel}")
        return self._no({"id": self._id(), "type": "file", "file": rel, "x": int(col * 340), "y": int(row * 150), "width": w, "height": h}, color)

    def text(self, texto: str, col: float, row: float, *, w: int = 280, h: int = 90, color: str | None = None) -> str:
        assert "—" not in texto and "–" not in texto, texto
        return self._no({"id": self._id(), "type": "text", "text": texto, "x": int(col * 340), "y": int(row * 150), "width": w, "height": h}, color)

    def group(self, label: str, col: float, row: float, cols: float, rows: float, *, color: str | None = None) -> str:
        return self._no({"id": self._id(), "type": "group", "label": label, "x": int(col * 340 - 30), "y": int(row * 150 - 60), "width": int(cols * 340 + 20), "height": int(rows * 150 + 40)}, color)

    def edge(self, a: str, b: str, label: str = "", *, fs: str = "right", ts: str = "left", color: str | None = None) -> None:
        d = {"id": self._id(), "fromNode": a, "fromSide": fs, "toNode": b, "toSide": ts}
        if label:
            d["label"] = label
        if color:
            d["color"] = color
        self.edges.append(d)

    def salvar(self, rel: str) -> None:
        caminho = os.path.join(VAULT, rel)
        os.makedirs(os.path.dirname(caminho), exist_ok=True)
        with open(caminho, "w", encoding="utf-8", newline="\n") as f:
            json.dump({"nodes": self.nodes, "edges": self.edges}, f, ensure_ascii=False, indent=1)


def mapa() -> None:
    """As peças por área, com as relações principais."""
    c = Canvas()
    c.text("**AI Squads, a v4**\nas peças por área. Abra uma nota para o detalhe; [[arquitetura]] costura tudo.", 0, -1.2, w=620, h=80)

    c.group("Composição (o que se monta)", 0, 0, 3, 2, color=C_SQUAD)
    squad = c.file(f"{ENT}/squad.md", 0, 0, color=C_SQUAD)
    fase = c.file(f"{ENT}/fase.md", 1, 0, color=C_FASE)
    assento = c.file(f"{ENT}/assento.md", 2, 0, color=C_SQUAD)
    studio = c.file(f"{ENT}/squad-studio.md", 0, 1, color=C_SQUAD)
    compositor = c.file(f"{ENT}/compositor.md", 1, 1, color=C_SQUAD)
    forma = c.file(f"{ENT}/forma-de-interacao.md", 2, 1, color=C_FASE)

    c.group("Repertório (o acervo)", 4, 0, 3, 2, color=C_AGENTE)
    agente = c.file(f"{ENT}/agente.md", 4, 0, color=C_AGENTE)
    metodo = c.file(f"{ENT}/metodo.md", 5, 0, color=C_METODO)
    dossie = c.file(f"{ENT}/dossie.md", 6, 0, color=C_DOSSIE)
    acervo = c.file(f"{ENT}/acervo.md", 4, 1, color=C_AGENTE)
    recorte = c.file(f"{ENT}/recorte.md", 6, 1, color=C_DOSSIE)
    c.file(f"{ENT}/participantes.md", 5, 1, color=C_AGENTE)

    c.group("Entregável", 0, 3, 3, 1, color=C_METODO)
    entregavel = c.file(f"{ENT}/entregavel.md", 0, 3, color=C_METODO)
    modulo = c.file(f"{ENT}/modulo.md", 1, 3, color=C_METODO)
    verificacao = c.file(f"{ENT}/verificacao.md", 2, 3, color=C_METODO)

    c.group("Execução (o que roda)", 4, 3, 3, 2, color=C_EXEC)
    sessao = c.file(f"{ENT}/sessao.md", 4, 3, color=C_EXEC)
    motor = c.file(f"{ENT}/motor.md", 5, 3, color=C_EXEC)
    orq = c.file(f"{ENT}/orquestrador.md", 6, 3, color=C_EXEC)
    c.file(f"{ENT}/executor.md", 4, 4, color=C_EXEC)
    c.file(f"{ENT}/passo.md", 5, 4, color=C_EXEC)
    c.file(f"{ENT}/artefato-de-fase.md", 6, 4, color=C_EXEC)

    c.group("A pessoa na sessão", 0, 5.5, 3, 1, color=C_FASE)
    hitl = c.file(f"{ENT}/validacao-humana.md", 0, 5.5, color=C_FASE)
    chat = c.file(f"{ENT}/chat-da-sessao.md", 1, 5.5, color=C_FASE)
    linhagem = c.file(f"{ENT}/linhagem.md", 2, 5.5, color=C_FASE)

    c.group("O cliente", 4, 5.5, 3, 2, color=C_DOSSIE)
    camada = c.file(f"{ENT}/camada-do-cliente.md", 4, 5.5, color=C_DOSSIE)
    audiencia = c.file(f"{ENT}/audiencia.md", 5, 5.5, color=C_DOSSIE)
    corpus = c.file(f"{ENT}/corpus-do-cliente.md", 6, 5.5, color=C_DOSSIE)
    anexo = c.file(f"{ENT}/anexo.md", 5, 6.5, color=C_DOSSIE)
    triagem = c.file(f"{ENT}/triagem.md", 4, 6.5, color=C_DOSSIE)

    c.edge(squad, fase, "contém")
    c.edge(fase, assento, "convoca")
    c.edge(assento, agente, "aponta")
    c.edge(agente, metodo, "repertório")
    c.edge(metodo, dossie)
    c.edge(dossie, recorte, "contém", fs="bottom", ts="top")
    c.edge(fase, forma, "usa", fs="bottom", ts="top")
    c.edge(studio, squad, "edita", fs="top", ts="bottom")
    c.edge(compositor, studio, "propõe", fs="left", ts="right")
    c.edge(squad, entregavel, "declara a forma", fs="bottom", ts="top")
    c.edge(entregavel, modulo, "componentes")
    c.edge(entregavel, verificacao, "é conferido")
    c.edge(acervo, agente, "guarda", fs="top", ts="bottom")
    c.edge(sessao, motor, "roda no")
    c.edge(motor, orq, "conduz")
    c.edge(squad, sessao, "a versão ativa roda")
    c.edge(sessao, hitl, "para na fase", fs="bottom", ts="top")
    c.edge(hitl, chat)
    c.edge(chat, linhagem, "refazer")
    c.edge(audiencia, squad, "quem vê", fs="top", ts="bottom")
    c.edge(camada, sessao, "entra no prompt", fs="top", ts="bottom")
    c.edge(anexo, corpus, "indexado", fs="right", ts="bottom")
    c.edge(triagem, sessao, "sugere o squad", fs="top", ts="left")
    c.salvar("canvas/00-mapa.canvas")


def chain_01_autoria() -> None:
    c = Canvas()
    studio = c.file(f"{ENT}/squad-studio.md", 0, 0, color=C_SQUAD)
    comp = c.file(f"{ENT}/compositor.md", 0, 1, color=C_SQUAD)
    criar = c.text("**Criar squad**\nnasce rascunho", 1, 0, color=C_SQUAD)
    blocos = c.text("**Bloco a bloco**\ndecisão e contexto · elenco · processo · entregável · roteiro de chat 🧪", 2, 0, w=320, h=110, color=C_SQUAD)
    revisar = c.text("**Revisar**\nerro impede publicar; recomendação só avisa", 3, 0, color=C_SQUAD)
    publicar = c.text("**Publicar**\na versão vira Ativa e imutável", 4, 0, color=C_SQUAD)
    associar = c.file(f"{ENT}/audiencia.md", 5, 0, color=C_DOSSIE)
    c.edge(studio, criar)
    c.edge(criar, blocos)
    c.edge(blocos, revisar)
    c.edge(revisar, publicar)
    c.edge(publicar, associar, "associar a clientes")
    c.edge(comp, blocos, "Sugerir squad 🧪", fs="right", ts="bottom")

    squad = c.file(f"{ENT}/squad.md", 1, 2.2, color=C_SQUAD)
    assento = c.file(f"{ENT}/assento.md", 2, 2.2, color=C_SQUAD)
    fase = c.file(f"{ENT}/fase.md", 3, 2.2, color=C_FASE)
    entregavel = c.file(f"{ENT}/entregavel.md", 4, 2.2, color=C_METODO)
    roteiro = c.file(f"{ENT}/roteiro-de-chat.md", 5, 2.2, color=C_FASE)
    agente = c.file(f"{ENT}/agente.md", 2, 3.4, color=C_AGENTE)
    c.edge(blocos, squad, "grava a versão", fs="bottom", ts="top")
    c.edge(squad, assento, "elenco")
    c.edge(assento, fase, "a fase convoca")
    c.edge(fase, entregavel)
    c.edge(entregavel, roteiro)
    c.edge(assento, agente, "aponta, não contém", fs="bottom", ts="top")
    c.file(f"{CHV}/chaves-do-squad.md", 0, 4.6)
    c.file(f"{CHV}/chaves-da-fase.md", 1, 4.6)
    c.file(f"{CHV}/chaves-do-assento.md", 2, 4.6)
    c.file(f"{CHN}/01-autoria.md", 4, 4.6, color=C_SQUAD)
    c.file(f"{JOR}/criar-um-squad.md", 5, 4.6, color=C_SQUAD)
    c.salvar("canvas/01-autoria.canvas")


def chain_02_repertorio() -> None:
    c = Canvas()
    agente = c.file(f"{ENT}/agente.md", 0, 1, color=C_AGENTE)
    lente = c.text("**Lente**\no ponto de vista do agente: é o prompt de sistema dele", 1, 0, color=C_AGENTE)
    metodo = c.file(f"{ENT}/metodo.md", 1, 1, color=C_METODO)
    dossie = c.file(f"{ENT}/dossie.md", 1, 2, color=C_DOSSIE)
    recorte = c.file(f"{ENT}/recorte.md", 2, 2, color=C_DOSSIE)
    c.edge(agente, lente, fs="top", ts="left")
    c.edge(agente, metodo, "domina, com para quê")
    c.edge(agente, dossie, "pode consultar", fs="bottom", ts="left")
    c.edge(dossie, recorte, "contém")

    corte = c.text("**Na fase**\no autor corta os métodos que as lentes recebem: todos, nenhum ou até N", 3, 0.5, w=320, h=110, color=C_FASE)
    escolhe = c.text("**Na sessão**\no especialista escolhe o método e abre o material que precisa", 4, 1, w=320, h=110, color=C_AGENTE)
    c.edge(metodo, corte)
    c.edge(corte, escolhe)
    c.edge(recorte, escolhe, "abrir documento", ts="bottom")
    gera = c.text("**O método gera componentes** 🧪\no Studio usa para dizer quem traz cada parte do entregável", 2, 3.2, w=340, h=110, color=C_METODO)
    modulo = c.file(f"{ENT}/modulo.md", 3, 3.2, color=C_METODO)
    c.edge(metodo, gera, fs="bottom", ts="top")
    c.edge(gera, modulo)
    acervo = c.file(f"{ENT}/acervo.md", 0, 3.2, color=C_AGENTE)
    c.edge(acervo, agente, "guarda, com versão", fs="top", ts="bottom")
    c.file(f"{CHV}/chaves-do-agente.md", 0, 4.6)
    c.file(f"{CHV}/chaves-do-metodo.md", 1, 4.6)
    c.file(f"{CHV}/chaves-do-dossie.md", 2, 4.6)
    c.file(f"{CHN}/02-repertorio.md", 4, 4.6, color=C_AGENTE)
    c.salvar("canvas/02-repertorio.canvas")


def chain_03_execucao() -> None:
    c = Canvas()
    inicio = c.text("**Desafio + squad + pessoa**\nanexos opcionais", 0, 0, color=C_EXEC)
    sessao = c.file(f"{ENT}/sessao.md", 1, 0, color=C_EXEC)
    fila = c.text("**Fila do cliente**\numa sessão em andamento por vez; as outras esperam", 2, 0, w=300, color=C_EXEC)
    executor = c.file(f"{ENT}/executor.md", 3, 0, color=C_EXEC)
    motor = c.file(f"{ENT}/motor.md", 4, 0, color=C_EXEC)
    c.edge(inicio, sessao)
    c.edge(sessao, fila)
    c.edge(fila, executor, "um worker toma a posse")
    c.edge(executor, motor)

    c.group("Para cada fase", 0, 1.6, 6, 2.2, color=C_FASE)
    enq = c.text("**Enquadramento**\no orquestrador escreve o briefing", 0, 1.6, color=C_EXEC)
    conv = c.text("**Convocação**\nquem do elenco trabalha nesta fase", 1, 1.6, color=C_EXEC)
    lentes = c.text("**Lentes**\ncada especialista trabalha, em paralelo ou em turnos", 2, 1.6, w=300, color=C_AGENTE)
    cons = c.text("**Consolidação**\no registro da fase", 3, 1.6, color=C_EXEC)
    art = c.file(f"{ENT}/artefato-de-fase.md", 4, 1.6, color=C_EXEC)
    passo = c.file(f"{ENT}/passo.md", 4, 2.7, color=C_EXEC)
    hitl = c.file(f"{ENT}/validacao-humana.md", 2, 2.7, color=C_FASE)
    orq = c.file(f"{ENT}/orquestrador.md", 0, 2.7, color=C_EXEC)
    c.edge(motor, enq, fs="bottom", ts="top")
    c.edge(enq, conv)
    c.edge(conv, lentes)
    c.edge(lentes, cons)
    c.edge(cons, art)
    c.edge(art, passo, "cada passo é gravado", fs="bottom", ts="top")
    c.edge(art, hitl, "a fase pede validação?", fs="bottom", ts="right")
    c.edge(hitl, conv, "aprovada: próxima fase", fs="top", ts="bottom")
    c.edge(orq, conv, "conduz", fs="top", ts="bottom")

    sint = c.text("**Síntese**\na conclusão", 0, 4.4, color=C_EXEC)
    ent = c.file(f"{ENT}/entregavel.md", 1, 4.4, color=C_METODO)
    ver = c.file(f"{ENT}/verificacao.md", 2, 4.4, color=C_METODO)
    vrd = c.file(f"{ENT}/veredito.md", 3, 4.4, color=C_METODO)
    fim = c.text("**Concluída**\nentregável na sala; o chat e o refazer seguem a partir daqui", 4, 4.4, w=320, color=C_EXEC)
    c.edge(passo, sint, "depois da última fase", fs="bottom", ts="top")
    c.edge(sint, ent)
    c.edge(ent, ver, "se o squad liga")
    c.edge(ver, vrd)
    c.edge(vrd, fim)
    c.file(f"{CHV}/chaves-da-sessao.md", 0, 5.8)
    c.file(f"{CHV}/chaves-da-verificacao.md", 1, 5.8)
    c.file(f"{CHN}/03-execucao.md", 3, 5.8, color=C_EXEC)
    c.file(f"{JOR}/rodar-uma-sessao.md", 4, 5.8, color=C_EXEC)
    c.salvar("canvas/03-execucao.canvas")


def chain_04_injecao() -> None:
    c = Canvas()
    lente = c.text("**O prompt de um especialista numa fase**", 3, 1.5, w=320, color=C_AGENTE)
    fontes = [
        (f"{ENT}/agente.md", "a lente do agente"),
        (f"{ENT}/fase.md", "a tarefa da fase ou do assento"),
        (f"{ENT}/squad.md", "o contexto comum"),
        (f"{ENT}/anexo.md", "o desafio e o resumo dos anexos"),
        (f"{ENT}/artefato-de-fase.md", "o que as fases anteriores produziram"),
        (f"{ENT}/validacao-humana.md", "os ajustes das validações"),
        (f"{ENT}/chat-da-sessao.md", "o contexto novo do chat 🧪"),
        (f"{ENT}/camada-do-cliente.md", "o bloco do cliente, quando o squad personaliza"),
        (f"{ENT}/metodo.md", "os métodos, cortados pela fase"),
        (f"{ENT}/corpus-do-cliente.md", "o material que ele abre ou busca"),
    ]
    for i, (rel, rotulo) in enumerate(fontes):
        esquerda = i < 5
        col, row = (0, i * 0.75) if esquerda else (6, (i - 5) * 0.75)
        n = c.file(rel, col, row, color=C_AGENTE)
        if esquerda:
            c.edge(n, lente, rotulo)
        else:
            c.edge(n, lente, rotulo, fs="left", ts="right")
    orq = c.file(f"{ENT}/orquestrador.md", 3, 3.2, color=C_EXEC)
    estr = c.text("**Só o orquestrador**\no contexto estratégico: decisão, objetivo final, resultado esperado (hoje só na convocação)", 3, 4.3, w=340, h=120, color=C_EXEC)
    c.edge(orq, estr, fs="bottom", ts="top")
    c.file(f"{CHN}/04-injecao.md", 6, 4.3, color=C_AGENTE)
    c.salvar("canvas/04-injecao.canvas")


def chain_05_procedencia() -> None:
    c = Canvas()
    afirm = c.text("**Uma afirmação no entregável**", 0, 0, color=C_METODO)
    ent = c.file(f"{ENT}/entregavel.md", 1, 0, color=C_METODO)
    art = c.file(f"{ENT}/artefato-de-fase.md", 2, 0, color=C_EXEC)
    passo = c.file(f"{ENT}/passo.md", 3, 0, color=C_EXEC)
    cit = c.text("**Citações**\nos documentos e trechos que o especialista abriu", 4, 0, w=300, color=C_DOSSIE)
    rec = c.file(f"{ENT}/recorte.md", 5, 0, color=C_DOSSIE)
    c.edge(afirm, ent)
    c.edge(ent, art, "veio da fase")
    c.edge(art, passo, "e do especialista")
    c.edge(passo, cit)
    c.edge(cit, rec)
    pin = c.text("**Versões fixadas**\na sessão guarda a versão do squad, dos agentes, métodos e dossiês que usou", 2, 1.4, w=340, h=110, color=C_EXEC)
    ver = c.file(f"{ENT}/verificacao.md", 0, 1.4, color=C_METODO)
    log = c.file(f"{ENT}/consumo-de-llm.md", 4, 1.4, color=C_EXEC)
    c.edge(passo, pin, fs="bottom", ts="top")
    c.edge(ver, ent, "confere o lastro", fs="top", ts="bottom")
    c.edge(passo, log, "o prompt exato de cada chamada", fs="bottom", ts="top")
    c.file(f"{CHN}/05-procedencia.md", 5, 1.4, color=C_DOSSIE)
    c.salvar("canvas/05-procedencia.canvas")


def chain_06_conversa() -> None:
    c = Canvas()
    msg = c.text("**A pessoa escreve na sala**", 0, 1, color=C_FASE)
    chat = c.file(f"{ENT}/chat-da-sessao.md", 1, 1, color=C_FASE)
    cls = c.text("**Classificador** 🧪\no destino da mensagem, conforme o momento: rodando, em validação ou entregue", 2, 1, w=340, h=110, color=C_FASE)
    c.edge(msg, chat)
    c.edge(chat, cls)
    destinos = [
        ("**Pergunta**\nresposta pelo material da sessão", None),
        ("**Contexto novo** 🧪\nentra na próxima fase que ainda não começou", None),
        ("**Ajuste na validação**\nvira o ajuste da fase pausada", f"{ENT}/validacao-humana.md"),
        ("**Pedido de mudança depois da entrega** 🧪\nvira proposta de refazer", f"{ENT}/linhagem.md"),
        ("**Fora do escopo**\no chat diz o que não faz", None),
    ]
    for i, (texto, rel) in enumerate(destinos):
        n = c.text(texto, 4, i * 0.85 - 0.6, w=340, h=100, color=C_FASE)
        c.edge(cls, n)
        if rel:
            m = c.file(rel, 5.2, i * 0.85 - 0.6, color=C_FASE)
            c.edge(n, m)
    rot = c.file(f"{ENT}/roteiro-de-chat.md", 1, 2.6, color=C_FASE)
    regua = c.text("**O roteiro de chat** 🧪\na régua: mensagens de teste e o que se espera de cada resposta, ensaiadas no Studio", 0, 3.6, w=360, h=110, color=C_FASE)
    c.edge(regua, rot, fs="top", ts="left")
    c.edge(rot, chat, "mede", fs="top", ts="bottom")
    c.file(f"{CHN}/06-conversa.md", 2, 4.4, color=C_FASE)
    c.file(f"{JOR}/validar-e-conversar.md", 3, 4.4, color=C_FASE)
    c.salvar("canvas/06-conversa.canvas")


def main() -> None:
    for rel in ANTIGOS:
        p = os.path.join(VAULT, rel)
        if os.path.exists(p):
            os.remove(p)
    mapa()
    chain_01_autoria()
    chain_02_repertorio()
    chain_03_execucao()
    chain_04_injecao()
    chain_05_procedencia()
    chain_06_conversa()
    print("canvas conceituais escritos: 00-mapa e 01 a 06")


if __name__ == "__main__":
    main()
