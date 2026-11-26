# Contexto — decisões do usuário

Coletadas em 2026-09-15, antes do planejamento.

## D-1 — O gate é literalmente `mjv-admin`

**Decisão:** `appRole === "mjv-admin"` e nada mais.

**Alternativa recusada:** reusar `useCanManageSquad()` (`providers/app-role.ts:47`), que
também libera o `mjv-member` quando há concessão. Recusada porque contraria o "SOMENTE
mjv-admin" do pedido e porque a concessão hoje vem de `mocks/squad-capability-mock.ts` —
não do backend. O helper fica onde está, sem uso, para não misturar assuntos.

## D-2 — Na aba Perfis, as três sub-abas

**Decisão:** `Criar expert`, `Criar stakeholder` e `Criar persona` ficam todos restritos.

**Por quê:** é o mesmo botão do mesmo header, trocando de rótulo conforme a sub-aba.
Restringir só uma faria o botão aparecer e sumir ao navegar entre abas — leitura de bug.

## D-3 — Em Conhecimento, todo envio de arquivo

**Decisão:** as três portas de upload ficam restritas — botão do header, item
`Enviar arquivo` do menu de contexto e arrastar-e-soltar.

**Por quê:** esconder só o botão do header seria cosmético; as outras duas portas
continuariam subindo arquivo.

**Fora:** criar/renomear/excluir pasta e excluir documento seguem como hoje — o pedido
foi sobre envio.

## D-4 — O botão some

**Decisão:** não renderizar, em vez de renderizar desabilitado com tooltip.

**Por quê:** é o padrão do repositório em gates de papel (ex.: `use-settings-navigation`)
e não anuncia capacidade que aquele usuário nunca terá.
