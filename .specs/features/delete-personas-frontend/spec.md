# Feature: Exclusao de Personas (Integracao Frontend)

**Escopo:** Medio — ~5-7 arquivos, integracao clara com padroes existentes
**Status:** Implementado

## Contexto

A API backend (`api-personas-sinteticas-quali`) ja expoe:
- `DELETE /personas/{persona_id}` — excluir uma persona individual
- `POST /personas/bulk-delete` — excluir multiplas personas por IDs

O service layer do frontend (`personas-api.ts`) ja encapsula ambos endpoints:
- `personasApi.deletePersona(token, id)`
- `personasApi.deletePersonaBulk(token, { ids })`

O frontend atualmente tem suporte parcial a exclusao:
- O dropdown do `PersonaCard` tem "Apagar" que chama `onDelete([cluster.id])` — mas isso exclui personas **pelo ID de metadado do grupo**, sem garantir que todas as personas internas sejam removidas
- `PersonaDeleteDialogs` ja existe com padrao de UI de confirmacao
- `PersonaExplorerModal` exibe perfis individuais de personas mas NAO tem acao de exclusao

## Requisitos

### REQ-01: Excluir Grupo com Todas as Personas

**Como** usuario visualizando a pagina `/personas`
**Quero** excluir um grupo (card) e ter todas as personas internas removidas permanentemente
**Para que** eu possa limpar grupos que nao preciso mais, sem deixar personas orfas

**Criterios de aceitacao:**
- AC-01.1: Clicar em "Apagar" no dropdown do PersonaCard abre um dialog de confirmacao
- AC-01.2: O dialog de confirmacao informa claramente quantas personas serao excluidas (ex.: "5 personas serao removidas permanentemente")
- AC-01.3: Ao confirmar, o frontend chama `deletePersonaBulk` com TODOS os `persona_ids` do grupo
- AC-01.4: Em caso de sucesso, o grupo desaparece do grid e um toast confirma a exclusao
- AC-01.5: Em caso de erro, um toast exibe o erro e o grupo permanece visivel
- AC-01.6: O dialog de confirmacao segue o mesmo padrao do `PersonaDeleteDialogs` (estilo de botao destrutivo)

### REQ-02: Excluir Persona Individual pelo Modal Explorer

**Como** usuario visualizando uma persona no `PersonaExplorerModal`
**Quero** ver um icone de lixeira que me permita excluir aquela persona especifica
**Para que** eu possa remover personas individuais sem excluir o grupo inteiro

**Criterios de aceitacao:**
- AC-02.1: Um botao com icone de lixeira aparece na area superior-direita do componente `ProfileContent` (ao lado do botao de Download existente)
- AC-02.2: Clicar no icone de lixeira abre um dialog de confirmacao (reutilizando padrao do `PersonaDeleteDialogs`)
- AC-02.3: O dialog de confirmacao mostra o nome da persona: "*{nome}* sera removida permanentemente da lista"
- AC-02.4: Ao confirmar, chama `personasApi.deletePersona(token, personaId)`
- AC-02.5: Em caso de sucesso: a persona e removida da lista lateral, a proxima persona na lista e auto-selecionada, e um toast confirma a exclusao
- AC-02.6: Se a persona excluida era a ultima do grupo, o modal fecha e o grupo e removido do grid
- AC-02.7: Em caso de erro, um toast exibe o erro e a persona permanece visivel

## Padroes Existentes Reutilizados

| Padrao | Localizacao | Uso |
|--------|-------------|-----|
| Dialog de confirmacao (destrutivo) | `PersonaDeleteDialogs.tsx` | Mesmo layout, cor de botao destrutivo |
| Primitivos de alert dialog | `responsive-modal.tsx` | Componentes ResponsiveAlertDialog* |
| Icone de lixeira no dropdown | `PersonaCard.tsx:77` | Mesmo `Trash2` do lucide-react |
| Feedback via toast | `HomePersonasView.tsx:171-176` | `toast.success` / `toast.error` |
| IconButton no topbar do modal | `PersonaExplorerModal.tsx:109-115` | Mesmo padrao de posicao do botao Download |
| Chamadas API com token | `HomePersonasView.tsx:172` | `personasApi.deletePersonaBulk(accessToken, { ids })` |

## Fora de Escopo

- Excluir grupo "por nome" (API nao suporta; usamos `persona_ids` do grupo)
- Exclusao em lote de dentro do modal explorer
- Funcionalidade de desfazer/exclusao reversivel
- Excluir personas de preview (ja funciona via rotas `DELETE /preview` existentes)

## Notas Tecnicas

- O campo `PersonaGroup.persona_ids` contem a lista de IDs de personas pertencentes ao grupo — e isso que deve ser enviado ao `bulk-delete` ao excluir um grupo
- O `PersonaExplorerModal` recebe `users` (a lista filtrada de personas) como prop — apos excluir uma, o componente pai deve atualizar ou filtrar a lista
- A atualizacao de estado apos exclusao deve chamar `refetchGrupos()` (ja usado em `HomePersonasView`)
