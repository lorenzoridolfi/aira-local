# Stream encerra antes de as personas estarem no Postgres

Base: mac-origin/develop fac80615f

Para: backend da `api-personas-sinteticas-quali`.

## Sintoma

- No fluxo assíncrono, o stream encerra com `concluido` quando o job no Redis está `concluido` ou `persistido` (`orquestracao_stream_service.py:35`).
- As personas só entram no Postgres depois, no callback `persistir` (`orquestracao_service.py:~88`).
- O `UsersView` busca as personas uma vez ao abrir. Se a busca chega antes do `persistir`, a seleção abre vazia.

## O que o código mostra

A ordem real dos eventos, do lado da lambda que gera cada persona:

1. `apps/microservices/persona/aira-persona-generate/src/handler.py:161-167`: grava os dados da persona no Redis e decrementa `pendentes` (sempre, no `finally`).
2. `handler.py:169-172`: se `pendentes == 0`, marca o job `concluido` e chama `_notificar_conclusao`.
3. `handler.py:83-107`: o callback é um `POST /personas/interno/orquestracao/{job_id}/concluido` com timeout de 10 s. Falha é só logada, nunca repetida.
4. `adapters/http/routes/interno.py:20-33`: a rota chama `svc.persistir(job_id)`. Exceção vira 502.
5. `application/orquestracao_service.py:87-121`: `persistir` lê as concluídas no Redis, insere uma a uma, faz `commit`, marca `persistido` e só então avisa o SSE de grupos (`publicar_mudanca`).

Do lado do stream (`application/orquestracao_stream_service.py`):

- `:35`: `_STATUS_TERMINAIS_JOB = {"concluido", "persistido"}`. Confere com o sintoma.
- `:127-139`: `_terminou` encerra também quando `pendentes <= 0` ou quando todas as personas estão `concluido`/`erro`. Esses dois casos chegam **antes** do passo 2: o job ainda está `planejado` no Redis e o callback nem saiu.
- `:111-113`: ao terminar, emite o evento terminal e fecha.

Então a janela é maior que a descrita no sintoma. O stream fecha no decremento da última persona, e o Postgres só recebe as linhas depois de um HTTP entre lambda e API, dos `INSERT` e do `commit`. Se o callback falhar, as linhas nunca chegam e o status fica `concluido` para sempre (até o TTL de 24 h do Redis).

Outros pontos que pesam na correção:

- `orquestracao_service.py:89-91`: a idempotência de `persistir` é "ler status, depois inserir". Não é atômica. Duas chamadas ao mesmo tempo inserem as personas duas vezes.
- `orquestracao_service.py:118`: marca `persistido` mesmo quando não havia nenhuma concluída (todas em erro). Bom para o stream: o fim chega igual.
- O caminho síncrono não tem o problema. `application/persona_generation.py:440` emite `evento_concluido(personas_salvas, total)` depois de cada persona ser salva.

O que o front faz hoje nesse ponto (só a referência, sem proposta de código):

- `apps/web/src/features/synthetic-users/services/personas-orquestracao.ts:98-100`: no `tipo === 'concluido'` resolve a promessa e fecha o `EventSource`.
- `apps/web/src/features/review/ReviewAttributesView.tsx:369-378`: toast de sucesso, `flushSync` da fase `personas` e `navigate("/personas/selection")`.
- `apps/web/src/features/users/UsersView.tsx:53` usa `usePersonas(activeGroupId)`. `apps/web/src/features/synthetic-users/hooks/use-personas.ts:34-55` busca uma vez por URL. O `refetch` existe mas só é chamado à mão (`UsersView.tsx:403`, depois de apagar).
- O aviso de `publicar_mudanca` chega ao `PersonaGruposProvider` (SSE de grupos), que atualiza os grupos, não as personas da seleção.
- `ReviewAttributesView.tsx:355-358`: no `tipo === 'erro'` mostra o toast com a mensagem do backend e volta para a fase de atributos.

## Crítica

1. **A causa está certa e é mais larga.** Não basta tirar `concluido` de `_STATUS_TERMINAIS_JOB`: os dois atalhos de `_terminou` (`pendentes <= 0` e "todas terminaram") também disparam antes do callback.
2. **A correção certa é no backend: o stream só emite `concluido` depois do `persistido`.** O contrato do SSE passa a dizer "pronto para ler", que é o que o front já entende. Refazer a busca no front cobre o sintoma, mas deixa o SSE mentindo para qualquer outro consumidor e não resolve o callback que falha.
3. **Esperar sem prazo trava a tela.** Se o callback falhar, o status nunca vira `persistido`. É preciso um prazo depois do fim da geração. Passado o prazo, o stream emite `erro` com mensagem que diga o que houve. O front já trata `erro` (`ReviewAttributesView.tsx:355`).
4. **Fazer o stream chamar `persistir` como plano B exige trava.** Hoje uma chamada do stream mais o callback atrasado duplicariam as personas (ponto da idempotência acima). Com uma trava no Redis (`SET ... NX EX`) o plano B fica seguro. É a etapa 2, recomendada mas separável.
5. **Prazo e ALB.** Enquanto espera, o gerador não emite eventos, mas a rota já embrulha o stream no `sse_response` com heartbeat (`adapters/http/routes/orquestracao.py:117-121`): ele manda `: ping` a cada 20 s ocioso (`adapters/http/sse.py:32-43`, `config.py:207`), abaixo do idle timeout de 60 s do ALB. O prazo pode passar de 30 s sem comentário extra.

## Correção

### Etapa 1: só emitir o fim depois do persistido

`apps/api-personas-sinteticas-quali/src/personas_sinteticas_quali/application/orquestracao_stream_service.py`:

- `:35`: trocar por dois conjuntos.
  ```python
  _STATUS_GERACAO_TERMINADA = {"concluido", "persistido"}
  _STATUS_PRONTO_PARA_LER = "persistido"
  ESPERA_PERSISTIR_S = 30.0
  ```
- `:67-70`: o construtor ganha `espera_persistir_s: float = ESPERA_PERSISTIR_S` e `relogio = time.monotonic` (injetável para teste). O relógio falso precisa entrar no `_coletar` dos testes (`test_orquestracao_stream.py:49-55`): sem ele, todo fake cujo último snapshot é `concluido` e nunca vira `persistido` (como o de `test_terminal_informa_contagem_de_falhas`) gira 30 s de relógio real com `poll=0` antes de cair em `erro`, e o teste não migrado vira um timeout em vez de uma falha clara.
- `:127`: renomear `_terminou` para `_geracao_terminou` e trocar `_STATUS_TERMINAIS_JOB` por `_STATUS_GERACAO_TERMINADA`. A lógica de `pendentes` e de "todas terminaram" fica.
- `:111-113`: substituir por:
  ```python
  if self._geracao_terminou(status, meta_status, personas, total):
      if meta_status == _STATUS_PRONTO_PARA_LER:
          yield _sse(self._evento_terminal(personas, total))
          return
      if fim_da_geracao is None:
          fim_da_geracao = self._relogio()
      elif self._relogio() - fim_da_geracao >= self._espera_persistir:
          logger.warning("job %s: geração terminou e o persistir não chegou em %ss",
                         job_id, self._espera_persistir)
          yield _sse({"tipo": "erro", "mensagem": MENSAGEM_NAO_SALVAS})
          return
  ```
  com `fim_da_geracao: Optional[float] = None` antes do `while` e
  `MENSAGEM_NAO_SALVAS = "As personas foram geradas, mas não foram salvas. Tente gerar de novo."`
  (texto final com quem cuida da UX writing).
- `:104-109`: a mudança `concluido` para `persistido` muda a assinatura e reemite um progresso igual ao anterior. É inofensivo. Se incomodar, tirar `meta_status` de `_assinatura` (`:120-124`).
- `adapters/http/routes/orquestracao.py:93-118` e `dependencies.get_orquestracao_stream_service`: só repassar o prazo, se ele virar configuração (`Settings`).

Nada muda na layer nem nas lambdas nesta etapa.

### Etapa 2: plano B com trava (recomendada)

- `adapters/messaging/redis_job_store.py`: `async def tentar_travar_persistencia(job_id, ttl_s=60) -> bool` com `SET job:{id}:persistindo 1 NX EX ttl_s`. A chave segue o padrão de `_key_meta`.
- `application/orquestracao_service.py:87-91`: `persistir` começa por `if not await self._job_store.tentar_travar_persistencia(job_id): return 0`, depois relê o status e segue como hoje. A trava fica até o TTL: quem chegar depois encontra `persistido`. Se o `INSERT` ou o `commit` levantar exceção, apagar a trava antes de propagar, para o callback ou o stream poderem tentar de novo.
- `orquestracao_stream_service.py`: o stream recebe um `persistir: Callable[[str], Awaitable[int]] | None`. Ao estourar a metade do prazo sem `persistido`, chama `await persistir(job_id)` uma vez (exceção logada, não propagada) e continua esperando até o prazo cheio.
- `ports/messaging.py`: acrescentar o método novo ao `JobStore` e aos fakes dos testes.

## Testes

Em `apps/api-personas-sinteticas-quali/tests/unit/test_orquestracao_stream.py`, no padrão de `_JobStoreRoteirizado` e `_meta` (tudo string, como o Redis devolve):

- `test_terminal_so_depois_do_persistido`: snapshots `planejado` (pendentes 2), `planejado` (pendentes 0, todas `concluido`), `concluido`, `persistido`. Espera: um único `concluido`, que é o último evento, e `store.chamadas == 4`.
- `test_pendentes_zero_sem_persistido_nao_encerra`: snapshots `planejado` pendentes 0 e depois `persistido`. O terminal só sai no segundo.
- `test_persistir_que_nao_chega_vira_erro_no_prazo`: snapshot fixo em `concluido`, relógio falso que avança 31 s a cada leitura, `espera_persistir_s=30`. Último evento `{"tipo": "erro"}` com "não foram salvas".
- `test_job_todo_em_erro_encerra_quando_persistido`: personas todas `erro`, meta `persistido`. Terminal `concluido` com `falhas == total`.
- Atualizar os existentes que terminam em `concluido` para ter um último snapshot `persistido`: `test_sequencia_planejado_ate_concluido_emite_terminal`, `test_progresso_avanca_com_a_sub_etapa`, `test_pendentes_negativo_e_tratado_como_terminal`, `test_sem_sub_etapa_progresso_e_por_persona`, `test_terminal_informa_contagem_de_falhas`, `test_estado_inalterado_nao_reemite_evento`.
- `tests/unit/test_routes_orquestracao_stream.py`: `test_stream_emite_progresso_e_terminal_concluido` e `test_mesmo_ticket_abre_o_stream_duas_vezes` com o snapshot final `persistido`.

Etapa 2, em `tests/unit/test_orquestracao_persistir.py`:

- `test_persistir_concorrente_insere_uma_vez`: duas chamadas de `persistir` com `asyncio.gather` sobre um store com trava em memória. O repositório recebe as N personas uma vez só.
- `test_stream_persiste_quando_o_callback_nao_chega`: snapshot `concluido` até o `persistir` injetado ser chamado, depois `persistido`. O `persistir` é chamado uma vez e o último evento é `concluido`.
- `test_persistir_sem_trava_nao_insere`: trava já tomada, retorno 0 e nenhum `inserir`.

## Aceite

- No hml com o fluxo assíncrono, o evento `concluido` do SSE só chega depois da linha `Callback de conclusão enviado` do `aira-persona-generate` e do `commit` do `persistir`. Conferir pelos logs com o mesmo `job_id`.
- Gerar 16 personas e abrir a seleção: as 16 aparecem sem reload, dez vezes seguidas.
- Com o callback bloqueado (token interno errado em um ambiente de teste), a tela sai em até 30 s com a mensagem de erro, não com a seleção vazia. Com a etapa 2, as personas aparecem mesmo assim e não duplicam.
