# Contexto — decisões do usuário

Áreas cinzentas levantadas na fase Specify e decididas pelo usuário em **2026-08-03**.

---

## D1 — Escopo: só os hotspots, cobertura fica de fora

**Pergunta:** zerar os 19 hotspots não deixa o gate verde — `coverage` está em 56% (limite 80) e
continua em ERROR. A spec cobre só os hotspots ou também a cobertura?

**Decisão: só os hotspots.**

**Por quê:** são dois esforços de tamanho e natureza muito diferentes. A cobertura é um gap de
milhares de unidades concentrado em `settings`, `workspaces`, `aira-squad` e `tenants` — uma onda
própria, de escrita de teste, sem nenhuma relação com revisão de segurança. Juntar as duas diluiria
a análise de cada hotspot num esforço de volume.

**Como aplicar:** ao reportar o resultado, dizer **"uma condição a menos em ERROR"**, nunca
"gate verde". O gate continuará vermelho por `coverage`, e isso é o esperado — não é falha desta
entrega. Quem só olhar a cor do painel vai concluir que a spec não funcionou.

---

## D2 — Política: misto — corrigir o que é código, suprimir só o invertido

**Pergunta:** com `canChangeStatus: false` medido, sobram dois caminhos, ambos por commit: corrigir
o código ou suprimir por propriedade. Como tratar os 19?

**Decisão: misto.** Corrigir os 7 PRNG e os 5 ReDoS medidos; suprimir por propriedade **apenas** os
4 em que o Sonar leu o código ao contrário. Os 3 ReDoS não refutados entram na política conforme o
resultado da medição da T4.

**Alternativas descartadas:**

- **Suprimir os 19** — fecharia a condição igual e por ~1 commit. Descartada: enterra 5 ReDoS
  quadráticos medidos e desalinha os PRNG da convenção que o próprio projeto já adotou
  (`crypto.randomUUID()`). O barato aqui compra dívida, não tempo.
- **Corrigir os 19 em código** — descartada: exigiria reescrever `strength = "weak"`, as copies
  PT-BR (`"Pedido recebido"`, `"Senha redefinida"`) e a lista `blockedProtocols` só para escapar do
  detector. São os três **corretos** hoje; mexer neles piora o código.

**Por quê:** que os três caminhos fechem a condição **não os torna equivalentes**. A escolha é sobre
o que fica no código depois, não sobre qual custa menos.

**Como aplicar:** a supressão é a **exceção justificada**, não o instrumento padrão. Toda supressão
nova carrega no `sonar-project.properties` o trecho de código que a justifica (N2), e é escrita por
regra **+ `resourceKey` do arquivo** — nunca por regra global, que mascararia um achado futuro
legítimo da mesma regra em outro arquivo.

---

## D3 — Sobre os 3 ReDoS não refutados (decisão do agente, registrada para revisão)

Não foi levada ao usuário: é detalhe de execução. Registrada porque muda o resultado se for lida
errado depois.

"Não reagiu ao meu input" **não é** veredito de seguro. A diferença entre *medido linear* e *não
refutado* é a diferença entre evidência e ausência de evidência — e este projeto já produziu uma
classificação errada com aparência de evidência, por medir ReDoS com um input que casava no
offset 0 e saía de imediato.

**Como aplicar:** na T4, o veredito de cada um dos 3 sai de **análise de ambiguidade de
quantificador** (o regex admite mais de uma forma de casar o mesmo prefixo?), com a medição como
confirmação — não o contrário. Se a análise apontar ambiguidade e a medição não a exibir, vale a
análise: o input de ataque é que não foi encontrado.
