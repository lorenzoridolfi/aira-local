# A sala da sessão mostra o desafio e o contexto dos anexos — Especificação

> Escopo: **Medium**. Depende da feature `home-anexos-resumo-no-desafio`, que já grava
> `run.input["challenge_context"]` (ANX-07/10). **Revê a D-3 daquela feature**: o usuário passa a
> ver o resumo dos anexos, só leitura e só na sala da sessão. A decisão foi do usuário, em
> 28/10/2026.

## Problema

Depois de escolher o squad, a sessão começa e o chat da sala não mostra com o que o motor está
trabalhando:
- vinda da triagem, aparece só o texto digitado;
- aberta pelo histórico, nem o desafio aparece (ele só vira o nome no cabeçalho);
- o resumo dos anexos, que o motor recebe junto com o desafio, nunca aparece.

## Requisitos

| ID | Requisito |
| -- | --------- |
| SDC-01 | `GET /squad/v1/session/{id}` passa a trazer `challenge_context: string \| null`, lido de `run.input["challenge_context"]`. É a mesma cópia fixa que o motor usa. Sessão sem anexo ou sem resumo traz `null`. |
| SDC-02 | WHEN a sala abre uma sessão, vinda da triagem ou do histórico, THEN o chat SHALL começar com a descrição do desafio, como bolha do usuário. Vindo da triagem, a bolha que já está nas `handoffMessages` não SHALL ser repetida. |
| SDC-03 | WHEN `challenge_context` não é nulo THEN logo depois do desafio o chat SHALL mostrar um bloco "Contexto dos documentos anexados", **recolhido por padrão**, que ao abrir renderiza o markdown do contexto. O título do bloco deixa claro que é o que o squad está usando. |
| SDC-04 | WHEN `challenge_context` é nulo THEN o bloco não aparece, e o resto do chat fica como hoje. |
| SDC-05 | O bloco não cita modelo, provedor nem LLM (regra "nunca expor a LLM ao cliente"). Ele mostra só o texto do contexto. |
| SDC-06 | O rename do desafio não muda o bloco: o contexto é a cópia fixa (A-2 da feature anterior). A bolha mostra o desafio atual do detalhe. |

## Fora do escopo

- Editar o resumo (continua só leitura).
- Mostrar o resumo na home ou na triagem.
- Mudar o SSE: o bloco vem do GET do detalhe, que a sala já faz ao abrir.

## Critério de sucesso

- Uma sessão criada com anexo abre a sala com o desafio e o bloco recolhido. Ao abrir, o bloco mostra o mesmo texto que está em `orch_run.input.challenge_context`.
- Uma sessão aberta pelo histórico mostra o desafio no chat.
