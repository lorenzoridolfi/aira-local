# Contexto — decisões do usuário (2026-08-03)

Quatro áreas cinzentas foram levantadas antes de escrever a spec, porque cada uma mudava o alvo
numérico. Registradas aqui com a alternativa recusada, para que uma revisão futura saiba o que já foi
pesado — e o que é barato reabrir se o esforço apertar.

---

## D1 — Meta de cobertura: **85%**, não os 80% do gate

**Escolhido:** 85%+ · **Recusado:** 80% exato, 83% com margem.

O limite do gate é 80%. A meta ficou em 85% por decisão explícita, o que é **+1.140 unidades além do
necessário** para o gate passar (6.601 contra 5.461).

**Por que importa:** a diferença entre 80% e 85% não é de grau — 80% pede 54,5% do gap do projeto,
85% pede **65,9%**. O escopo em arquivos vai de ~66 para **93**. A contrapartida é folga real: a 85%
o gate suporta entrega futura parcialmente coberta sem voltar a ERROR.

**Se o esforço apertar:** esta é a segunda alavanca mais barata. Cair para 83% devolve ~456 unidades
(≈6 arquivos); cair para 80% devolve 1.140 (≈15 arquivos) e ainda assim **fecha o gate**.

---

## D2 — Código morto **permanece** na base

**Escolhido:** não deletar nada · **Recusado:** deletar os 15 · deletar 14 e preservar o
`KnowledgeExplorer`.

15 arquivos não são importados por nenhum outro arquivo, nem de produção nem de teste — 691 unidades,
todas a 0%. Deletá-los levaria a cobertura de 56,0% a 57,8% **sem escrever um teste**, porque saem do
denominador. Ficam.

**Consequência concentrada:** `features/knowledge/KnowledgeExplorer.tsx` tem **417 unidades** — é o
maior buraco isolado do projeto inteiro, **6,3% da meta**, e é código que não roda. Sob D2 ele precisa
de uma suíte completa escrita contra uma view que nenhuma rota alcança.

**Se o esforço apertar:** esta é a alavanca **mais barata** de todas — reverter D2 devolve 691
unidades (≈9 arquivos), 417 delas num único arquivo cujo teste não protege nenhum usuário. Vale
reabrir antes de mexer em D1.

---

## D3 — `sonar.coverage.exclusions` **congelado**

**Escolhido:** proibido · **Recusado:** permitido com critério estrito · permitido livremente.

Nenhuma linha nova de exclusão. O denominador fica em **22.796** e 100% do ganho vem de teste real.

**Por que isso é mais do que higiene de métrica:** o `coverage.exclude` do `vitest.config.ts` foi
escrito para **espelhar** `sonar.coverage.exclusions`, e é esse espelho que faz a medição local
(56,35%) prever a do painel (56,0%). Toda exclusão nova precisaria ser replicada nos dois lugares; a
primeira que dessincronizar destrói o ciclo de medição local — que é o que permite verificar cada
onda em ~80 s em vez de esperar merge em `homolog` e CodeBuild.

**Nota:** as exclusões **já existentes** (`src/mocks`, `src/components/ui`, `src/test`, `*.d.ts`)
continuam valendo. D3 proíbe **acrescentar**, não revisa o que está lá.

---

## D4 — `sonar.qualitygate.wait` volta na última tarefa

**Escolhido:** sim, na última tarefa · **Recusado:** manter fora · decidir depois de medir.

O `wait` foi removido do buildspec numa onda anterior porque derrubava a fase BUILD — e com ela o
deploy do front — sempre que o gate reprovava. O próprio `sonar-project.properties` registra a
ausência como deliberada, com retorno previsto.

**Ordem é obrigatória:** o `wait` entra **depois** de o painel confirmar as 14 condições verdes
pós-merge. Reintroduzi-lo antes trava o deploy do front na hora, porque `coverage` está em ERROR
neste exato momento.

**O que se aceita junto:** a partir daí, qualquer reprovação futura do gate — de qualquer uma das 14
condições, não só cobertura — passa a **derrubar o deploy do front**. Esse é o objetivo (proteção
contra regressão), e é também o risco operacional que a decisão assume.

---

## Premissa não decidida pelo usuário — e que pode furar o plano

A eficiência de **88% por arquivo** (quanto do gap de um arquivo um teste bem-feito realmente fecha)
é **estimativa minha, não medição**. Ela define o escopo: 93 arquivos a 88%, 101 a 85%, 78 a 95%.

A Onda 1 (`settings`, 1.487 unidades) é grande o bastante para medi-la de verdade. **Antes de seguir
para a Onda 2, dividir o ganho real pelo gap atacado e recalcular o inventário.** Sob D3 não existe
compensação por exclusão — se a eficiência vier baixa, o escopo cresce, e é melhor descobrir isso na
onda 1 do que na onda 6.
