# Contexto — Anexos da home com resumo no desafio

Decisões do usuário em 28/10/2026, nas áreas cinzentas da spec.

| ID  | Pergunta | Decisão |
| --- | -------- | ------- |
| D-1 | Quando e onde o resumo é gerado? | **Na ingestão, por documento.** O mesmo job que indexa o anexo (RAG-01 de `api-ai-squad-v4-rag-do-cliente`) gera o resumo e o grava no documento. No início da sessão, o desafio é composto com os resumos. Assim o `POST /session` não fica lento e o resumo pode ser reaproveitado. |
| D-2 | A triagem considera o resumo? | **Sim.** A sugestão de squad recebe o desafio e os resumos dos anexos. |
| D-3 | O usuário vê ou edita o resumo? | **Não, no MVP.** A tela mostra só o estado do anexo (enviando, processando, pronto, falhou). |
| D-4 | E se o anexo não estiver pronto na hora do envio? | **O front bloqueia o envio** até todos os anexos chegarem a um estado final. |
| D-5 | Onde entra o streaming? | **Nos dois lados.** (a) O upload vai em stream até o S3, sem carregar o arquivo inteiro na memória do squad. (b) O progresso do processamento chega à home por **SSE**, sem polling. |
| D-6 | Como o arquivo chega ao S3? | **Pelo squad.** O squad recebe o stream e o repassa ao S3 com *multipart upload*. A validação de tipo, tamanho e tenant fica num ponto só, e o bucket continua privado. URL presigned direto do navegador foi descartada. |
| D-7 | O que fica no S3? | **O original, o texto extraído (`.md`) e o resumo (`.summary.md`)**, todos no prefixo do anexo. O usuário marcou "só o original" junto com os outros dois; a leitura adotada foi que os três ficam no S3. O banco continua com o texto e os chunks que o RAG usa. |

| D-8 | Como ler o conteúdo sem pesar na aplicação? | **Revista em 28/10.** O usuário lembrou que o RAG continua existindo, e que, se a leitura em partes fosse um problema, era para mandar o conteúdo inteiro ao RAG. A leitura em partes fica **só no arquivo de origem**: upload em stream até o S3 (D-5) e download em stream para um arquivo temporário no job, com o PDF extraído página a página. O **texto extraído vai inteiro para o RAG, pelo caminho atual**. `Document.content`, chunking e busca continuam como estão. O resumo é em map-reduce, para não estourar o contexto da LLM. |
| D-9 | O que fica no S3? | Confirma a D-7: **o original, o texto extraído (`extracted.md`) e o resumo (`summary.md`)**. |

| D-10 | O resultado do entregável e o anexo do desafio podem ficar no mesmo espaço do RAG? | **Não.** O espaço do entregável e o espaço dos anexos do desafio ficam **separados**: nenhuma busca junta os dois num mesmo ranking nem numa mesma resposta. |
| D-11 | Em que espaço a lente busca durante a sessão? | **No espaço da própria sessão:** só os anexos informados no desafio dessa sessão. A lente não vê os anexos de outras sessões nem os entregáveis, nem os desta sessão nem os de sessões anteriores. **Isso altera o RAG-05 e o RAG-06** da `api-ai-squad-v4-rag-do-cliente`: a "base única do tenant com prioridade", da D-1 do RAG, deixa de valer para a lente. |
| D-12 | O chat do entregável busca em quê? | **Só no entregável da própria sessão**, como na AD-34. Os anexos não entram nas respostas do chat. |

### D-8: o que ficou de fora da leitura em partes, e por quê

Isto foi levantado no código em 28/10 e descartado para não mexer no RAG da !605:

| Ideia descartada | Por que saiu |
| ---------------- | ------------ |
| Tirar `Document.content` do banco para os anexos | Exigiria migration no RAG e pediria revisar a busca, a indexação do entregável e o chat do entregável (AD-34). |
| Chunking sobre um iterador de blocos | Seria preciso reescrever o chunking e provar que os chunks saem iguais aos de hoje. |
| Ler o DOCX por `iterparse` no lugar do `python-docx` | Seria um extrator novo, com risco de mudar o texto. O DOCX lido do arquivo temporário já evita os bytes na memória. |
| Gravar o `extracted.md` por multipart à medida que extrai | Só faz sentido se o texto nunca estiver inteiro na memória, e ele vai estar, porque vai para o RAG. |
| Decodificação incremental de TXT/MD | O ganho é pequeno: o texto vai inteiro para o RAG de qualquer forma. |

**Ganho que fica:** o original, que é o arquivo pesado (PDF com imagens, DOCX com mídia), nunca
entra inteiro na memória, nem no upload nem no job. O que fica na memória é o texto, que é o que o
RAG precisa.

Gateway: o proxy `/squad` usa `proxyPayloads: false` (`apps/api-gateway/src/app.ts:225-229`), então
o corpo passa em stream até o squad. **Não verificado:** se o `bodyLimit` do gateway se aplica
nesse modo.

## Premissas do agente (a confirmar na revisão da spec)

- **A-1:** "Estado final" quer dizer indexado e com o resumo concluído, ou indexado e com o resumo
  falho. Quando o resumo falha, o anexo continua buscável pela lente (`buscar_conhecimento`). O
  envio é liberado com um aviso, e o desafio segue sem o resumo desse anexo. Sem essa regra, uma
  falha de LLM travaria a home.
- **A-2:** O desafio que o motor recebe é uma **cópia fixa**, tirada na criação da sessão. Apagar
  ou reprocessar o anexo depois não muda o run em curso nem o rerun.
- **A-3:** O título e a listagem da sessão continuam mostrando só a descrição digitada. O resumo
  entra só no texto que vai ao motor.
- **A-4 (consequência da D-5):** Como o upload passa a ser em stream, a extração do texto **sai da
  requisição** e vai para o job de ingestão, que lê o original do S3. Por isso "sem texto
  extraível" (o antigo 422 síncrono do RAG-01) vira o estado final `FAILED`, com o motivo, e chega
  pelo SSE. O tipo (415) e o tamanho (413) continuam sendo checados durante o stream, que é
  interrompido no ato.
- **A-6 (D-11):** Os **dossiês do acervo do squad** continuam na busca da lente, numa fonte
  própria e rotulada (`[fonte: dossiê …]`). Eles são conhecimento do agente, escrito pelo admin, e
  não são documento do cliente nem resultado de sessão. Por isso ficam fora da regra de separação
  entre anexo e entregável. A confirmar.
- **A-7 (D-11):** O espaço da sessão é a lista `attachments` gravada no input do run quando a
  sessão é criada (ANX-10). O rerun usa a mesma lista. Assim não é preciso migration: o filtro é
  `document.id IN (anexos do run)` mais o `tenant_id`.
- **A-5:** Os estados seguem o anexo, não a sessão. O SSE é por anexo: um stream por documento, que
  fecha no estado final. Na primeira mensagem, ele repete o estado atual, então reconectar não
  perde nada.
