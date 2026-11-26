# Corpus do setor financeiro — Decisões do usuário

Decisões tomadas em 2026-08-04, antes da escrita da spec. Cada uma fecha uma área
cinzenta que mudaria materialmente o trabalho.

---

## D-4 — Fronteira: **só** `crew_data/` e `crew_data-legacy/`  ⚠️ substitui D-1

**Tomada em 2026-08-04, depois da spec original.** O usuário estreitou o escopo:
*"essa spec APENAS comita as pastas crew_data e crew_data-legacy E NÃO ALTERA O CÓDIGO
NESSE WORKTREE."*

**Decisão:** o conjunto de mudanças deste branch é **exclusivamente** arquivos sob
`apps/api-ai-squad/crew_data/` e `apps/api-ai-squad/crew_data-legacy/`. Zero arquivos de
código, zero arquivos de teste.

**Fronteira esclarecida:** perguntado se reparar defeitos *dentro* de `crew_data/`
contaria como "alterar código", o usuário respondeu **não** — os reparos D1 a D4 ficam
no escopo, porque são arquivos de corpus, dentro das pastas permitidas. O corpus sai
carregável.

**O que isso **remove** do escopo original (D-1):**
- realinhar os 17 arquivos de teste (65 falhas) — é código
- criar `tests/test_corpus_integridade.py` — é código
- ingestão no RDS dev e paridade `files` × `db` — exige rodar e verificar código
- UAT da vitrine — depende da ingestão

Tudo isso vira **dívida registrada** na spec, para uma entrega seguinte. Ver a seção
"Dívida que esta entrega deixa" em `spec.md`.

**Consequência aceita:** o gate default do serviço fica **vermelho** ao fim desta
entrega. É uma escolha informada, não um descuido: as 65 falhas restantes estão medidas
e listadas em `baseline.txt`.

**Nota sobre `.specs/`:** o branch tem um commit tocando `.specs/features/…`, fora das
duas pastas. São os documentos desta própria spec, que é o artefato pedido pelo comando.
Não é código e segue a convenção do repositório (todas as specs vivem lá).

---

## D-1 — Escopo do "subir": corpus **+ coerência**  ⛔ SUPERADA por D-4

> Mantida como registro. A decisão original era entregar com gate verde; D-4 estreitou o
> escopo para só as duas pastas e moveu a coerência da suíte para uma entrega seguinte.


**Pergunta:** publicar só os arquivos do corpus, ou deixar o serviço coerente com eles?

**Decisão:** **corpus + coerência.** A entrega commita o corpus **e** fecha as pontas:
repara os defeitos estruturais, limpa os vestígios de telecom, realinha a suíte de
testes e valida a ingestão. O critério de pronto é **gate verde**, não "os arquivos
estão no branch".

**Por quê importa:** o corpus como veio da working tree **não parseia** (ver D-1a) e
derruba 86 testes. Publicar sem a coerência entregaria um branch que não sobe.

**D-1a — descoberta que reforça a decisão:** a medição feita durante o levantamento
mostrou que o corpus não é apenas "incoerente com os testes" — ele falha no parser na
primeira leitura. Sem o reparo, `CREW_CORPUS_SOURCE=files` não sobe e a ingestão para
o banco não roda. Isso promove o reparo de "limpeza" a **bloqueio de release**.

---

## D-2 — Corte de squads de 6 para 2 é **intencional**

**Pergunta:** a aba Squads do front mostra exatamente os manifestos do corpus. Cortar
de 6 para 2 é o desejado?

**Decisão:** **sim, intencional.** A vitrine passa a ter só `opportunity-committee` e
`simulacao-de-impactos`. Os 4 removidos (`innovation-crew-v3`, os 3 comitês de crise e
`squad-inteligencia-estrategica-claro`) não voltam.

**Confirmação independente:** o diretório `crew_data/squads/` do repo é **idêntico** ao
`aira-demo-febraban/backend/crew_data/squads/`, que também tem exatamente esses 2
manifestos. O corte não foi acidente de cópia — é o estado da fonte.

**Consequência aceita:** a aba Squads exibe 2 cards. O UAT valida esse número, não 6.

---

## D-3 — `crew_data-legacy/` vai **versionado**

**Pergunta:** commitar os 141 arquivos (1 MB) do corpus anterior, ou deixá-los como
backup local?

**Decisão:** **commitar como referência histórica.**

**Restrição que a decisão carrega:** o motor **não pode ler** essa pasta. A ingestão
aponta só para `crew_data/`. Se `crew_data-legacy/` entrar em qualquer varredura, o
corpus duplica — e como as duas árvores têm slugs iguais (`opportunity-committee`,
`design-thinker`…), a duplicação colide em FK, não falha limpo. A T4.3 existe só para
provar que isso não acontece.

---

## Ponto em aberto — decidir antes da T1.2

**`bnpl-pix-parcelado.md` está referenciado mas não existe.** O agente
`especialista-em-parcerias-e-ecossistema` cita esse dossiê na seção `## Seus dossiês`,
e o arquivo não foi copiado para `crew_data/`.

Ele **existe na fonte**:
`aira-demo-febraban/frontend/docs/_Testes_V1.8_Times_Agentes_Claude_Code/library/knowledge/dossiers/setor-financeiro/bnpl-pix-parcelado.md`

É o **único** arquivo que a extração deixou para trás — todos os outros 22 dossiês de
`setor-financeiro` são byte-idênticos à fonte. A leitura mais provável é omissão na
cópia, não exclusão deliberada.

**Recomendação:** copiar o arquivo da fonte (fecha a referência sem editar o agente).
**Alternativa:** remover a linha da tabela do agente (perde o conteúdo de BNPL/Pix
Parcelado, que o agente descreve como material de avaliação de parceiro de crédito no
ponto de venda).

Precisa de confirmação porque traz conteúdo de outro repositório para dentro deste.
