# Métodos: escolha da lente — Context

**Gathered:** 2026-10-21
**Spec:** `.specs/features/api-ai-squad-v4-metodos-escolha-da-lente/spec.md`
**Status:** Ready for design

---

## Feature Boundary

O orquestrador do motor `graph` deixa de designar métodos na convocação da fase. Cada lente convocada escolhe do repertório do seu agente, e quanto desse repertório entra na fase é um corte **autorado** (`inject_methods`, a `leitura.metodos` do vault). A escolha de assentos pela convocação não muda.

---

## Implementation Decisions

### Escopo da correção (decidido pelo usuário)

- **Só os métodos saem do orquestrador.** A convocação continua escolhendo assentos (CONV-01..05 e CONV-11..14 intactos).
- Base no vault: o especialista escolhe o método (`arquitetura.md:120`, `03-execucao.md:151`); o orquestrador convoca (`orquestrador.md:18`).

### Corte por fase (decidido pelo usuário)

- **Corte autorado com DDL**, em vez de deixar fora do escopo ou mapear primitiva → modo no código.
- Tri-estado do vault preservado num inteiro anulável: `null` = tudo · `0` = nada · N = até N.

### Código da AD-26 (decidido pelo usuário)

- **Remover** a designação. Não manter atrás de flag.
- Execuções antigas com designação gravada são lidas sem erro, e a designação é ignorada.

### Decisões tomadas pelo agente (o usuário pode revisar)

- **Onde mora a coluna:** em `orch_phase_settings`, tabela da v4 que já guarda configurações de fase do admin, e não em `squad_phase`, do acervo. Assim, as tabelas do acervo continuam sem DDL, como manda a regra da AD-26 e do D-4.
- **Semântica de N:** paridade com a v2. No caminho de ferramentas, N é o orçamento de aberturas sobre o catálogo inteiro (`_arma_metodos`). Na pré-injeção, entram os N primeiros por `ordinal` (`methods.resolve`).
- **Retomada no meio do deploy:** a designação gravada é ignorada, em vez de honrada. É mais simples, e o efeito, uma lente com mais métodos disponíveis, é o comportamento-alvo.
- **`designated_methods` vira `used_methods`:** registra o que a lente abriu, seguindo o "métodos preservados" do passo Registrar do vault.

---

## Deferred Ideas

- **Filtro por modo** (`expert_method.modes` × modo da primitiva): depende de portar as primitivas, ou de o admin gravar o modo da fase.
- **`leitura.dossie`** (`inject_dossier`): mesma tabela e mesmo tri-estado. É a próxima torneira natural.
- **As demais torneiras da `leitura:`** (`anterior`, `direto`, `registro`, `lente`).
- **Convocação no debate (`ROUND_ROBIN`)**: CONV-19, já adiada na spec da convocação.
