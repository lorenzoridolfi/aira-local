# Spec: Migrar LLM Provider do Chat para Azure (Factory Pattern)

## Resumo

Trocar o provedor de LLM do workspace chat de Bedrock para Azure OpenAI, usando o mesmo padrão factory+env var já existente no módulo de embeddings.

## Motivação

O chat de workspace atualmente usa Bedrock como provedor de LLM para completions. A decisão de migrar para Azure OpenAI se alinha com a infraestrutura de embeddings que já opera em Azure, permitindo consolidar provedores e reduzir dependência de múltiplos cloud providers.

## Requisitos

### REQ-01: Azure LLM Adapter
Criar `AzureLlmAdapter` que implemente a interface `LlmPort` existente, usando o SDK `openai` (classe `AzureOpenAI`) para streaming de chat completions.

### REQ-02: LLM Factory
Criar `llm.factory.ts` com switch por env var `LLM_PROVIDER` (valores: `bedrock | azure`), seguindo o padrão de `embedding.factory.ts`.

### REQ-03: Env vars
- Adicionar `LLM_PROVIDER` com enum `bedrock | azure`, default `bedrock`
- Adicionar `AZURE_OPENAI_CHAT_DEPLOYMENT` (string, optional)
- Reutilizar `AZURE_OPENAI_ENDPOINT` e `AZURE_OPENAI_API_KEY` já existentes

### REQ-04: Module binding
Trocar o binding no `ChatModule` de `useClass: BedrockLlmAdapter` para `useFactory` que invoque a factory.

### REQ-05: Zero breaking change
- O `ChatResponseUseCase` e demais consumers NÃO devem ser alterados
- Default permanece `bedrock` — a troca só ocorre quando `LLM_PROVIDER=azure` é setado
- Interface `LlmPort` permanece inalterada

## Fora de escopo

- Migração de embedding (já feita)
- Provider OpenAI direto para LLM (pode ser adicionado futuramente)
- Configuração por workspace (abordagem C descartada)
- Testes de integração com Azure real (requer credentials)

## Arquivos impactados

| Arquivo | Ação |
|---------|------|
| `src/infrastructure/llm/azure-llm.adapter.ts` | Criar |
| `src/infrastructure/llm/llm.factory.ts` | Criar |
| `src/config/env.ts` | Editar (add LLM_PROVIDER + AZURE_OPENAI_CHAT_DEPLOYMENT) |
| `src/presentation/chat/chat.module.ts` | Editar (useFactory) |

## Verificação

- [ ] `LLM_PROVIDER=bedrock` (default): comportamento idêntico ao atual
- [ ] `LLM_PROVIDER=azure` sem env vars Azure: erro claro na inicialização
- [ ] `LLM_PROVIDER=azure` com env vars corretas: streaming funciona via WebSocket
- [ ] TypeScript compila sem erros
- [ ] Testes unitários existentes continuam passando
