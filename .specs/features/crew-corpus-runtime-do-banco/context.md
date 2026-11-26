# Contexto — decisões do usuário (2026-07-26)

Gray areas resolvidas antes de escrever a spec. Cada decisão amarra requisitos específicos.

---

## D-1 — Fonte única: banco, fail-loud

**Decisão:** o banco vira a **única** fonte do corpus em runtime. Slug ausente, tabela
vazia ou banco fora **levanta erro explícito**. Sem fallback para arquivo.

**Por quê:** coerência com a spec `api-ai-squad-sem-defaults` já aplicada no serviço —
o fallback silencioso é exatamente o que produziu o entregável vazio em dev (síntese
caindo no default de laboratório sem ninguém notar). Duas fontes vivas também criam
divergência invisível: o arquivo diz uma coisa, o banco diz outra, e o operador não
tem como saber qual foi usada.

**Consequência dura:** o serviço passa a **não subir sessão** se o corpus não estiver
ingerido no banco daquele ambiente. A ingestão vira pré-requisito de deploy, não
conveniência. Isso é intencional e precisa estar no runbook.

---

## D-2 — Leitura por sessão, sem cache

**Decisão:** cada execução lê receita/manifesto/agentes/dossiês/métodos do banco na
hora. Sem cache em memória, sem TTL, sem carga no boot.

**Por quê:** o custo é irrelevante contra o resto — uma sessão do `innovation-crew-v3`
faz 24 chamadas de LLM e leva minutos; ~8 queries no começo dela não aparecem no
relógio. Em troca: editar o corpus no banco tem efeito imediato, sem restart e sem
janela em que réplicas do Fargate divergem entre si.

**Consequência:** nenhum requisito de invalidação de cache. Se depois medirmos que a
leitura pesa, cache é uma otimização aditiva — não um pré-requisito.

---

## D-3 — Templates Jinja também saem do banco

**Decisão:** os visual-artifacts (readouts `.html`, os partials `_readout.html` e
`_readout-base.css`, e os `.context.json`) passam a vir de `crew_visual_artifacts`.

**Por quê:** a tabela já guarda o HTML e o `context_schema`; deixar só os templates no
disco manteria metade da dependência de arquivo viva sem ganho.

**Consequência arquitetural (a mais pesada da spec):** o `FileSystemLoader` do Jinja
precisa ser trocado por um loader que resolva `{% include %}` / `{% import %}` contra o
banco. Os partials são resolvidos hoje por vizinhança de diretório — no banco, a chave
é o `path`. Isso é decisão de design, não de implementação: vai para `design.md`.

---

## D-4 — `crew_data/` e `data/squads/` ficam no repo E na imagem

**Decisão:** o Dockerfile **não muda**. As pastas continuam versionadas e continuam
sendo copiadas para a imagem.

**Por quê:** a mudança fica contida em código; reverter é `git revert`, não rebuild de
pipeline. As pastas seguem sendo a fonte versionada que `scripts/ingest_crew_data.py`
lê — revisão do corpus continua acontecendo por diff/MR.

**Consequência que precisa de cuidado explícito:** os arquivos ficam presentes no
container mas **não são mais lidos**. Isso é uma armadilha de verificação — um teste
que "passa" pode estar passando porque o arquivo ainda está lá. Os testes de aceitação
precisam provar a ausência de leitura, não a presença do resultado (ver `CORE-09`).

`CREW_SKILL_DIR` e `SQUADS_DIR` **permanecem** na config: são as âncoras do ingestor e
da suíte de corpus. O que muda é quem as consome — o motor sai da lista.

---

## D-5 — `tests/test_loader.py` vira teste de banco

**Decisão:** os testes do loader passam a exigir Postgres, como a família `test_pg_*`.

**Por quê:** manter um loader de arquivo vivo só para o teste passar seria manter a
segunda fonte que D-1 acabou de matar — e um teste que exercita um caminho que produção
não usa é um teste que mente.

**Consequência:** `test_loader.py` sai da suíte que roda sem banco. As 22 falhas
ambientais pré-existentes não mudam de natureza, mas a **lista de IDs muda** — o gate
"mesmos IDs" precisa ser recalibrado nesta spec, uma vez, de propósito e registrado.

---

## D-6 — Jinja com `DictLoader` pré-carregado

**Decisão:** os artefatos visuais necessários à renderização são lidos do banco de uma
vez e entregues ao Jinja via `DictLoader`.

**Por quê:** o render é o último passo da sessão e roda dentro de um `try` que já
degrada para `None`. Uma query só, antes de renderizar, mantém a falha num ponto único
e diagnosticável — em vez de espalhar I/O de banco por dentro do `{% include %}`.

**Consequência técnica que o design tem de resolver:** o template referencia os partials
por **nome de arquivo cru** (`{% import "_readout.html" %}`, `{% include
"_readout-base.css" %}`), enquanto a PK da tabela é o **caminho completo**
(`library/visual-artifacts/_readout.html`). O dicionário precisa ser chaveado de forma
que as duas grafias resolvam.

---

## D-7 — Código novo em arquivo próprio

**Decisão:** a leitura do corpus no banco nasce em `src/store_corpus.py`, irmão de
`store_catalog.py` / `store.py`.

**Por quê:** é a convenção já estabelecida no serviço (`store*` = camada de banco,
`engine/` = motor). Também mantém o diff legível: o novo arquivo é adição, e a mudança
em `engine/loader.py` fica sendo troca de implementação por trás das assinaturas que os
chamadores já usam.
