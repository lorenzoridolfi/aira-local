# Spec — Fim de stream SSE tratado como sucesso na geração de personas

**Escopo:** Medium (bug de correção) — 1 arquivo no frontend
**Sintoma relatado:** a geração de personas não tinha terminado, mas o front considerou concluída.

## Causa raiz (confirmada)

Em `apps/web/src/features/review/ReviewAttributesView.tsx`, `handleGenerate` consome o
SSE de `/personas/gerar-direto` com um `for await`. O laço encerra em DOIS casos:

1. `chunk.tipo === 'concluido'` → `break` (fim real de sucesso);
2. **o stream simplesmente fechar** (`reader.read()` retorna `done` em
   `personas-sse.ts:66`) → o async generator acaba e o `for await` sai naturalmente.

Ambos caem no MESMO caminho pós-laço (linhas 305-314): `toast.success("Personas geradas
com sucesso!")` + `flushSync(phase: "personas")` + `navigate("/personas/selection")`.
Não há flag registrando se o evento terminal `concluido` de fato chegou.

Logo, qualquer fechamento precoce do stream **sem** evento terminal — timeout de
proxy/ALB, reset de conexão, reciclagem de worker do backend, queda de rede — é
interpretado como SUCESSO: a UI mostra "sucesso", navega para a lista e refaz o fetch
por `grupo_id`, exibindo um grupo parcial/vazio embora a geração não tenha terminado.

O backend NÃO é a causa: `sse.py:_wrap` (linhas 48-49) já converte exceções do generator
em evento terminal `tipo: "erro"`. O que nenhum backend garante é entregar um evento
terminal quando a conexão TCP é cortada na camada de rede. Por isso a correção é no cliente.

## Requisitos

- **RF-01 — Exigir terminal explícito:** o front só trata a geração como sucesso quando
  recebeu de fato `chunk.tipo === 'concluido'`.
- **RF-02 — Fim precoce = falha:** se o `for await` terminar SEM ter recebido `concluido`
  (stream fechou), tratar como erro: toast de erro, voltar `phase` para `"attributes"`,
  NÃO navegar, NÃO mostrar toast de sucesso.
- **RF-03 — Sem regressão nos caminhos existentes:** `tipo: 'erro'` e `tipo: 'progresso'`
  seguem inalterados; abort manual (`AbortError`) continua silencioso.

## Fix proposto (cirúrgico, 1 arquivo)

`ReviewAttributesView.tsx`, dentro de `handleGenerate`:

```ts
let recebeuConcluido = false;
for await (const chunk of stream) {
  if (chunk.tipo === 'erro') {
    toast.error(chunk.mensagem ?? "Erro na geração");
    setReview({ ...basePayload, name: briefing.name, phase: "attributes" });
    return;
  }
  if (chunk.tipo === 'progresso') { /* ...inalterado... */ continue; }
  if (chunk.tipo === 'concluido') { recebeuConcluido = true; break; }
}

if (!recebeuConcluido) {
  toast.error("A geração foi interrompida antes de terminar. Tente novamente.");
  setReview({ ...basePayload, name: briefing.name, phase: "attributes" });
  return;
}

toast.success("Personas geradas com sucesso!");
// flushSync + navigate (inalterado)
```

## Fora de escopo (registrar como dívida)

- `gerarAtributosSSE` (`/personas/gerar-atributos`) e outros consumidores SSE podem ter
  o MESMO padrão de fim-precoce-como-sucesso. Não tocados aqui; auditar depois.
- Endurecimento adicional do backend (ex.: sinal terminal antes de `is_disconnected`
  break) não resolve corte de rede e não é necessário para o fix.

## Verificação

- Simular fim precoce (stream que fecha após alguns `progresso`, sem `concluido`) →
  toast de erro, permanece em attributes, sem navegação.
- Fluxo normal (com `concluido`) → sucesso + navega (comportamento atual preservado).
- `pnpm test` / typecheck do apps/web verdes.
