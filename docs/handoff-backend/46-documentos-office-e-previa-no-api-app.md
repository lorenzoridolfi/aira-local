# 46. Documentos do Espaço: Office e texto em markdown, prévia e razão da falha (api-app)

03/11/2026. Spec do que o `apps/api-app` (NestJS + Prisma) passa a fazer com os documentos
do Espaço. O front da Flint já espera parte disto (a lista de tipos aceitos e a razão da
falha no item); o resto (a prévia) é rota nova que o front ainda não chama.

Caminhos do serviço relativos a `apps/api-app/`; do front, a `apps/web/src/features/workspaces/`.
Não há mudança no motor (`apps/api-ai-squad`): o dossiê receber o texto já extraído é a
nota 44.

## 1. Objetivo

- Quem sobe PPT, PPTX, DOC, DOCX, XLS, XLSX, TXT, MD, CSV, JSON ou HTML no Espaço tem o
  arquivo indexado. Hoje DOCX, PPTX e XLSX passam no upload e caem em `FAILED`, porque o
  Textract (produção) e o `pdf-parse` (local) só leem PDF e imagem.
- O texto do Office e dos formatos de texto sai em markdown (`## Slide N`, `## Planilha X`,
  títulos, listas e tabelas), lido pelo próprio api-app, **sem biblioteca nova e sem
  serviço externo**. PDF e imagem (agora com TIFF) continuam no Textract.
- O documento ganha uma prévia: o texto que os agentes leem, em markdown, e as páginas do
  PDF em PNG.
- Quando a indexação falha, o item do Espaço diz por quê, em uma frase para o usuário.

## 2. Ponto de partida na develop

| O que existe | Onde | O que muda |
|---|---|---|
| Tipos aceitos no upload | `src/config/constants.ts` (`UPLOAD_ALLOWED_MIME_TYPES`, 6 tipos), validado em `src/domain/upload/upload.entity.ts:60` e `src/presentation/uploads/dto/initiate-upload.dto.ts` | a lista cresce para 15 tipos (§3.1) |
| Porta do extrator | `src/application/ports/text-extractor.port.ts`: `extract(bucket, key)` | ganha o 3º argumento opcional `source` |
| Extratores | `src/infrastructure/text/textract.adapter.ts`, `pdf-parse.adapter.ts`; escolha em `text.module.ts` por `env.TEXTRACT_FALLBACK_LOCAL` | entra um extrator por formato na frente dos dois |
| Pipeline de indexação | `src/application/document/process-document-pipeline.usecase.ts` (extrai, quebra, indexa; `markIndexFailed()` sem razão) | passa `mimeType`/`fileName`, guarda o texto, grava a razão |
| Entidade e repositório | `src/domain/document/document.entity.ts`, `src/infrastructure/persistence/prisma-document.repository.ts` (`update` grava `metadata ?? undefined`, ou seja, nunca limpa a coluna) | `indexError` no `metadata`; `null` limpa a coluna |
| Rotas do documento | `src/presentation/workspaces/workspace-documents.controller.ts`: `GET /`, `GET :id`, `PATCH :id`, `POST :id/retry`, `DELETE :id` | entram `GET :id/text`, `GET :id/pages`, `GET :id/pages/:page` |
| Exclusão | `src/application/document/delete-document.usecase.ts` (vetores, objeto no S3, linha) | apaga também os derivados da prévia |
| Storage | `src/infrastructure/storage/storage.module.ts` (`S3_CLIENT`, `STORAGE_PORT`, `DOCUMENT_URL_PORT`) | entra `DOCUMENT_CONTENT_PORT` |
| Módulos | `src/infrastructure/queue/indexing.module.ts`, `src/presentation/workspaces/workspaces.module.ts` | importam `StorageModule` e `TextModule` |
| Erros de domínio | `src/domain/errors/document-errors.ts` (`DOCUMENT_NOT_FOUND` 404, `DOCUMENT_VALIDATION_ERROR` 422), mapeados por `src/presentation/filters/domain-exception.filter.ts` em `{ code, message }` | reaproveitados, sem erro novo |
| Coluna `documents.metadata` | `prisma/schema.prisma`, `model Document`, `metadata Json?` | já existe: **sem migration** |

Não existe ainda: `src/infrastructure/text/formats/`, o `FormatAwareTextExtractor`, a porta
`DocumentContentPort` e seu adapter S3, o `DocumentPreviewUseCase`, as rotas de prévia e
o script de fixtures.

## 3. Contrato com o front

Todas as rotas passam pelo gateway em `/app/*` e herdam os guards do controller
(`RolesGuard` com `mjv-admin`, `mjv-member`, `customer-admin`, `customer-member`, e
`CustomerScopeGuard`). Erro no formato do api-app: `{ "code": "...", "message": "..." }`
(não é problem+json).

### 3.1 Upload: novos tipos aceitos

`POST /app/uploads` não muda de forma; só aceita mais `mimeType`. A lista final:

| Lido por | MIME |
|---|---|
| Textract (local: `pdf-parse`, só PDF) | `application/pdf`, `image/png`, `image/jpeg`, `image/tiff` |
| api-app (`formats/`) | `application/msword`, `application/vnd.openxmlformats-officedocument.wordprocessingml.document`, `application/vnd.ms-powerpoint`, `application/vnd.openxmlformats-officedocument.presentationml.presentation`, `application/vnd.ms-excel`, `application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`, `text/plain`, `text/markdown`, `text/csv`, `application/json`, `text/html` |

Tipo fora da lista: 422 do DTO (`mimeType não permitido`), como hoje.

Front: `constants/upload.ts` espelha a lista (`MIME_BY_EXTENSION`) e manda o MIME pela
extensão (`mimeDoArquivo`), porque o navegador erra (CSV no Windows chega como
`application/vnd.ms-excel`, MD chega vazio). Consumido em `services/chunked-uploader.ts:68`
e validado antes do envio em `hooks/use-knowledge-uploads.ts:99`. As duas listas têm de
andar juntas.

### 3.2 Razão da falha no documento

Sem rota nova. `GET /app/workspaces/:workspaceId/documents` e `GET …/documents/:id` já
devolvem as props da entidade, `metadata` incluído. Quando `indexingStatus = "FAILED"`:

```json
{ "id": "…", "indexingStatus": "FAILED", "metadata": { "indexError": "Não encontramos texto neste arquivo." }, "…": "…" }
```

- `metadata.indexError`: `string`, texto final para o usuário. Dois valores (R11).
- Outras chaves do `metadata` são preservadas.

Front: `services/workspace-api-service.ts:14` (`DocumentApiItem.metadata`),
`components/knowledge-panel-helpers.ts:41` (lê `metadata.indexError`),
`components/SourceItem.tsx:142-145` (mostra no selo "Falhou", com `title`),
`components/KnowledgePanel.tsx:248`, `hooks/use-knowledge-uploads.ts:30`.

### 3.3 `GET /app/workspaces/:workspaceId/documents/:id/text`

O texto que os agentes leem, em markdown.

- 200: `{ "markdown": "## Slide 1\n\nProposta de inovação…" }`
- `markdown: null` quando não há texto para mostrar: PDF ou imagem cujo texto ainda não foi
  guardado (a prévia deles é outra), ou arquivo sem texto.
- 404 `DOCUMENT_NOT_FOUND`: id inexistente ou de outro tenant.

### 3.4 `GET /app/workspaces/:workspaceId/documents/:id/pages`

Total de páginas do PDF.

- 200: `{ "total": 12 }`
- 404 `DOCUMENT_NOT_FOUND`; 422 `DOCUMENT_VALIDATION_ERROR` (`só PDF tem páginas`) se o
  documento não é PDF.

### 3.5 `GET /app/workspaces/:workspaceId/documents/:id/pages/:page`

A página (base 1) em PNG.

- 200, corpo binário, `Content-Type: image/png`, `Cache-Control: private, max-age=86400`.
- 422 `DOCUMENT_VALIDATION_ERROR` (`página fora do documento (1 a N)`) para `page` não
  inteiro, `< 1` ou `> total`; 422 também se não é PDF; 404 como acima.

**Quem consome 3.3 a 3.5:** nenhum arquivo de `apps/web/src` chama estas rotas hoje
(conferido por busca de `/text` e `/pages` em `features/workspaces` e no resto do `src`). O
item do Espaço abre o arquivo pelo `signedUrl`. As rotas são o contrato para a tela de
prévia que vem; ao ligá-la, o front precisa buscar o PNG com `apiFetch` (o Bearer não vai
num `<img src>`) e montar um `blob:` URL.

### 3.6 Gateway

Nada a fazer em `apps/api-gateway`. O proxy genérico `/app` (`src/app.ts:176-189`, `rewritePrefix: ''`)
já repassa qualquer subcaminho, com `x-gateway-token`, e devolve o corpo binário como veio.
Dois pontos de atenção:

- o timeout do `/app` é `TIMEOUTS.APP = 15_000` (`src/config/constants.ts:9`). Desenhar a
  primeira página de um PDF grande pode passar disso; se passar, o gateway responde 502
  `UPSTREAM_UNAVAILABLE`. As chamadas seguintes saem do cache no S3 (R8).
- `/app/internal/*` continua bloqueado; as rotas novas não estão sob ele.

## 4. Modelo de dados e migrations

**Nenhuma migration Prisma.** A razão da falha mora em `documents.metadata` (`Json?`, já
existe) na chave `indexError`. `prisma/schema.prisma` não muda.

Derivados da prévia no S3, no mesmo bucket do arquivo, sob o prefixo
`<s3Key>.derived/`:

| Objeto | Conteúdo | `ContentType` | Quando é escrito |
|---|---|---|---|
| `text.md` | o texto extraído, o mesmo que foi indexado | `text/markdown; charset=utf-8` | no pipeline; ou no primeiro `GET :id/text` de documento antigo |
| `pages.json` | `{ "total": N }` | `application/json` | no primeiro `GET :id/pages` ou `:id/pages/:n` |
| `page-N.png` | página N, 1240 px de largura | `image/png` | no primeiro pedido daquela página |

Nada disso vai para o banco.

## 5. Regras de comportamento

### Leitura de formatos (`src/infrastructure/text/formats/`)

**R1. Formato pela extensão, depois pelo MIME.** `localFormatOf(mimeType, fileName)`
devolve um de `ppt | pptx | doc | docx | xls | xlsx | txt | md | csv | json | html`, ou
`null` (PDF, imagem, desconhecido). Extensões: `ppt pptx doc docx xls xlsx txt md markdown
csv json html htm`. MIME: os 11 da §3.1 mais `text/x-markdown`, comparado sem parâmetros
(`; charset=…`) e em minúsculas. A extensão vence porque o navegador erra o MIME.

**R2. O conteúdo corrige a extensão.** Antes de ler, olhar a assinatura:

- CFB (`D0 CF 11 E0 A1 B1 1A E1`, arquivo ≥ 512 bytes) com formato moderno → lê como o
  antigo do par (`pptx→ppt`, `docx→doc`, `xlsx→xls`);
- ZIP (`50 4B 03 04`) com formato antigo → lê como o moderno do par;
- nem CFB nem ZIP, com formato Office → é exportação disfarçada: se os primeiros 512
  bytes começam (após espaços) com `<`, lê como HTML; se é `xls`/`xlsx`, como CSV; senão,
  como TXT.

**R3. Saída em markdown, por formato.**

| Formato | Saída |
|---|---|
| PPTX | `## Slide N` por slide, na ordem da `sldIdLst` do `presentation.xml` (não pelo nome do arquivo; sem a lista, pelo número em `slideN.xml`). Um bloco por forma (`p:sp`, `p:graphicFrame`), parágrafos em linhas. Notas em `### Notas`. Pula os marcadores `sldNum`, `dt`, `ftr`, `sldImg`, `hdr`. |
| PPT | o mesmo molde. Ordem pela `SlideListWithText`, slides achados pelo diretório de persistência (cadeia de `UserEditAtom` a partir do `Current User`). Texto dos marcadores (na `SlideListWithText`) antes das caixas soltas do desenho. Notas pelo `notesIdRef` do `SlideAtom`. `TextBytesAtom` é Latin-1. Sem cadeia legível, ou com todos os slides vazios, varre os contêineres `Slide` na ordem do stream. Não traz o texto dos mestres ("Clique para editar…"). |
| DOCX | título vira `#…######` pelo estilo (`styles.xml`: nome `heading N`, `Title` ou `outlineLvl`), não pelo id (que muda com o idioma); item de lista vira `- `, itens seguidos sem linha em branco; tabela vira tabela markdown; parágrafo aninhado (caixa de texto) não se perde. |
| DOC | só a parte principal (`ccpText` caracteres); peças pela `Clx` da tabela `0Table`/`1Table` (bit da FIB), em cp1252 ou UTF-16. `\r` fecha parágrafo, `\x07` fecha célula/linha, `\x0b` quebra linha, `\x0c` quebra página; de campo `\x13…\x14…\x15` fica o resultado. Tabelas viram tabela markdown. Sem estilo de título (sai como parágrafo). Protegido por senha: erro. |
| XLSX | `## Planilha <nome>` e a tabela markdown, primeira linha como cabeçalho, uma por planilha na ordem do `workbook.xml`. Texto de `sharedStrings` (`t="s"`, sem leitura fonética), `inlineStr`, `str`; número, data serial e booleano saem crus. Linhas vazias no fim são cortadas. Planilha vazia sai só com o título. |
| XLS | o mesmo molde (BIFF8). Planilhas pelas `BoundSheet8` de tipo dados (`dt = 0`); strings pela `SST`, atravessando os `CONTINUE`; células `LABELSST`, `LABEL`, `NUMBER`, `RK`, `MULRK`, `FORMULA`, `BOOLERR`. |
| TXT, MD | o texto, com `\r\n` e `\r` virando `\n`. |
| CSV | tabela markdown. Separador: o que mais aparece na 1ª linha entre `;`, `,` e `\t`. Aspas e `""` respeitados. Linhas em branco descartadas. |
| JSON | indentado com 2 espaços; JSON inválido sai como veio. |
| HTML | sem `script`, `style`, `noscript`, `template` e comentários; `h1..h6` viram `#`; `li` vira `- `; células separadas por ` \| `; blocos viram quebra; entidades decodificadas; espaços colapsados. |

**R4. Codificação dos formatos de texto.** UTF-8 (com ou sem BOM). Se não for UTF-8
válido, cp1252 (o CSV do Excel do Windows).

**R5. Sem biblioteca.** ZIP com o `zlib` do Node (só o diretório central, entrada
descompactada sob demanda, métodos 0 e 8, sem ZIP64: o upload para em 500 MB). Teto de
256 MB por entrada descompactada contra bomba de ZIP. CFB lido à mão (setores, FAT,
DIFAT, mini stream, diretório), com guarda contra cadeia em ciclo. XML percorrido por
tokens, sem árvore, ignorando o prefixo do namespace. Arquivo corrompido lança erro
(`ZipError`, `CfbError` ou `Error`), que o pipeline trata (R11).

### Escolha do extrator

**R6. `FormatAwareTextExtractor` é o `TEXT_EXTRACTOR_PORT`.** Recebe o `S3_CLIENT` e o
extrator do ambiente (`TextractAdapter`, ou `PdfParseAdapter` com
`TEXTRACT_FALLBACK_LOCAL`). Com `source` e formato local: baixa o objeto e chama
`extractLocalText`. Sem `source`, ou formato `null`: delega ao extrator do ambiente, sem
tocar no S3. A porta fica:

```ts
export interface ExtractionSource { mimeType: string; fileName: string }
extract(bucket: string, key: string, source?: ExtractionSource): Promise<string>;
```

O pipeline passa `{ mimeType: document.mimeType, fileName: document.fileName }`. TIFF vai
ao Textract em produção; no local fica sem leitura (como PNG/JPEG hoje), e falha com
razão.

### Prévia

**R7. O pipeline guarda o texto.** Logo depois de extrair, se o texto não é vazio,
`saveText(bucket, key, text)`. Falhar nisso é `warn` no log e **não** derruba a indexação.
A porta de conteúdo é opcional no pipeline (`@Optional()`): sem ela, indexa igual.

**R8. `text`.** Lê `text.md`. Se existe, devolve. Se não existe e o documento é PDF
(`mimeType = application/pdf` ou nome `*.pdf`) ou imagem (`mimeType` `image/*`), devolve
`null` sem extrair (não dispara Textract na leitura). Senão (documento indexado antes desta
mudança), extrai na hora pelo extrator, guarda se não vazio e devolve; vazio vira `null`.

**R9. `pages` e `pages/:n`.** Só PDF. O total vem de `pages.json`; sem ele, abre o PDF com
o `pdf-parse` (`getInfo().total`) e grava o cache. A página valida `1 ≤ n ≤ total`
(inteiro) **antes** de desenhar; depois lê `page-N.png` do cache ou desenha com o
`pdf-parse` (`getScreenshot({ partial: [n], desiredWidth: 1240, imageBuffer: true })`),
grava e devolve. Sempre `destroy()` no parser. Objeto ausente no S3 (`NoSuchKey`/`NotFound`)
é cache vazio, não erro; arquivo original ausente é erro (500).

**R10. Escopo.** O documento é buscado por `findByIdAndTenant(id, tenantId)`, como o
`GET :id` atual; de outro tenant é 404. O `tenantId` vem do `@TenantId()` (resolvido pelo
`CustomerScopeGuard`).

### Razão da falha

**R11. Duas frases, constantes exportadas do pipeline.**

| Caso | `indexError` |
|---|---|
| texto extraído, mas zero pedaços não vazios após o chunker | `Não encontramos texto neste arquivo.` |
| qualquer exceção na extração/indexação (formato corrompido, Textract recusou, Word com senha) | `Não conseguimos ler este arquivo.` |

O detalhe técnico vai para o log, nunca para o `metadata`.

**R12. A razão mora no `metadata` e sai sozinha.** Na entidade: getter `indexError`
(`string | null`, lê `metadata.indexError`); `markIndexFailed(reason?: string)` grava a
chave preservando o resto; `markPending`, `markIndexing`, `markIndexed` e o próprio
`markIndexFailed` limpam a chave antes. Se a chave era a única, `metadata` vira `null`.

**R13. `null` limpa a coluna.** No `update` do repositório, `metadata === null` grava
`Prisma.DbNull`; senão grava o objeto. Sem isso o retry não apaga a razão antiga.

**R14. Status vindo de fora.** `update-document-status.usecase.ts` continua chamando
`markIndexFailed()` sem razão; o front mostra "Falhou".

### Exclusão

**R15.** `DELETE :id` apaga também `<s3Key>.derived/` (`ListObjectsV2` + `DeleteObjects`)
depois do objeto original. Falha nisso é ignorada: sobra no bucket não impede excluir. A
porta é `@Optional()` no use case.

## 6. Decisões de arquitetura a registrar

Registre em `apps/api-app` (ADR ou `docs/flows/upload_and_indexing_documents.md`, que hoje
lista só 6 tipos na linha 24 e cita Tika/Textract como alternativa):

- **AD-a. Office e texto lidos no api-app, sem biblioteca.** Textract não lê Office e uma
  biblioteca (ou LibreOffice/Tika em container) pesaria a imagem e a superfície de
  dependências. Os leitores cobrem o necessário para texto, não fidelidade de layout.
- **AD-b. O texto da prévia é o texto indexado.** Guardado como derivado ao lado do
  arquivo, não no banco: não incha o Postgres, sai junto na exclusão, e o que o usuário vê
  é o que os agentes leem.
- **AD-c. Páginas do PDF pelo `pdf-parse` já instalado, sob demanda e com cache no S3.**
  Sem fila nem pré-render: a maioria dos PDFs nunca é aberta na prévia.
- **AD-d. A razão da falha no `metadata`, não em coluna.** Evita migration e não muda o
  contrato do DTO (o front já lê `metadata`).

## 7. Critérios de aceite e testes

Fixtures (ver §8): `apresentacao.ppt/.pptx` (3 slides, notas nos dois primeiros),
`documento.doc/.docx`, `planilha.xls/.xlsx` (planilhas `Cotações` e `Resumo`).

Leitores:
- [ ] PPTX → exatamente `## Slide 1`, `## Slide 2`, `## Slide 3`; título e corpo do slide 1
  juntos (`Proposta de inovação\n\nÁrea sponsor: Crédito\nVersão: onepage v3`);
  `### Notas\n\nCitar a pesquisa de setembro.`.
- [ ] PPT → os mesmos 3 slides; notas no 1 e no 2, sem `### Notas` no 3; nada de
  `Clique para`/`Click to edit`; PPTX passado ao leitor de PPT lança `CfbError`.
- [ ] `readCfb` do PPT expõe `PowerPoint Document` e `Current User` (> 20 bytes).
- [ ] DOCX → `# Guia de tom de voz`, `## Princípios`, lista junta
  (`- Clareza…\n- Ação…`) e a tabela `| Canal | Tom |…`.
- [ ] DOC → os 3 primeiros parágrafos em ordem, sem `#`; a mesma tabela; termina em
  `Exceções são raras e precisam de aprovação.`.
- [ ] XLS e XLSX → começam por `## Planilha Cotações` com a tabela (inclui `Seguradora Ç`
  e `12,4%`) e contêm `## Planilha Resumo\n\n| Mês | Total |`.
- [ ] `decodeText`: UTF-8 com BOM e cp1252 (`0x93` → `“`).
- [ ] CSV: `;` detectado, aspas com separador dentro e `""`; `a,b\n1,2` → tabela de 2
  colunas.
- [ ] HTML: script removido, `&amp;` decodificado, título e lista.
- [ ] JSON `{"a":1}` sai indentado.
- [ ] `localFormatOf`: `base.csv` com MIME de Excel → `csv`; `transcricao.md` com MIME
  vazio → `md`; `deck` sem extensão com MIME de PPT → `ppt`; PDF e PNG → `null`.
- [ ] Extensão mentindo: DOCX como `doc`, XLS como `xlsx`, HTML como `xls` são lidos pelo
  conteúdo.

Extrator:
- [ ] PPT com `source` é lido localmente; o extrator do ambiente não é chamado.
- [ ] PDF, PNG e chamada sem `source` vão ao extrator do ambiente; o S3 não é tocado.

Pipeline e entidade:
- [ ] extrator lança → `FAILED`, `indexError = Não conseguimos ler este arquivo.`.
- [ ] texto vazio → `FAILED`, `indexError = Não encontramos texto neste arquivo.`, sem
  indexar.
- [ ] `saveText` chamado com bucket, key e texto; `saveText` falhando → documento
  `INDEXED`.
- [ ] `markIndexFailed(razão)` preserva outras chaves do `metadata`.
- [ ] `markPending`/`markIndexing` apagam a razão; `metadata` volta a `null` se ficou vazio.
- [ ] repositório: `update` com `metadata: null` envia `Prisma.DbNull`.

Prévia:
- [ ] texto guardado é devolvido sem extrair.
- [ ] documento Office sem texto guardado: extrai, guarda e devolve.
- [ ] PDF sem texto guardado: `{ markdown: null }`, sem extrair.
- [ ] PDF com 3 páginas: `total = 3`, página 2 devolve PNG, página 4 → 422; `pages` de
  PPTX → 422.
- [ ] documento de outro tenant → 404.
- [ ] controller: `text` e `pages` repassam `{ tenantId, documentId }`; `pages/:page`
  converte o número e responde `image/png`.
- [ ] o controller continua respeitando o escopo de cliente sobre HTTP (o teste existente
  de `CustomerScopeGuard` ganha o `DocumentPreviewUseCase` como provider).

Upload:
- [ ] `POST /app/uploads` aceita cada um dos 15 MIME da §3.1 e recusa os outros.

## 8. Deploy e operação

- **Dependências:** nenhuma nova. Usa `zlib` do Node, `@aws-sdk/client-s3` e `pdf-parse`
  (`^2.4.5`), que já estão no `package.json`. O `pdf-parse` 2 traz `@napi-rs/canvas` como
  dependência, usado no `getScreenshot`: confirmar que o binário musl sobe na imagem
  `node:24.18-alpine` do `Dockerfile` (abrir uma página na homolog basta).
- **Variáveis:** nenhuma nova. `TEXTRACT_FALLBACK_LOCAL` continua escolhendo o extrator
  de PDF/imagem.
- **IAM do api-app:** além de `GetObject`/`PutObject`/`DeleteObject` no bucket de
  documentos, precisa de `s3:ListBucket` (o `ListObjectsV2` com prefixo da exclusão).
- **Banco:** nada. Sem `prisma migrate`.
- **Documentos já indexados:** não há backfill. O texto da prévia é extraído no primeiro
  `GET :id/text`. DOCX/PPTX/XLSX que falharam antes desta mudança voltam pelo retry
  (`POST :id/retry`) do próprio item.
- **Fixtures dos testes** (binários, não vêm prontos): gerar com conteúdo sintético
  escrito em ODF (`.odp`, `.odt`, `.ods`: um ZIP com `mimetype`, `META-INF/manifest.xml` e
  `content.xml`) e convertido pelo LibreOffice:
  `soffice --headless --convert-to <ppt|pptx|doc|docx|xls|xlsx> --outdir <pasta> <arquivo.odX>`.
  Ponha o gerador em `scripts/` (fora do runtime, ex.: `scripts/gerar-fixtures-de-formatos.py`)
  e a saída em `src/infrastructure/text/formats/__tests__/fixtures/`. Conteúdo com acento e
  cedilha de propósito, para pegar codificação errada; o 3º slide sem notas. Os valores
  esperados estão na §7. O LibreOffice só gera as amostras: o api-app não depende dele.
  Commitar os binários e rodar o gerador de novo só quando o conteúdo mudar.

## 9. Fora do escopo

- Ligar a tela de prévia no front (as rotas 3.3–3.5 ainda não têm consumidor).
- Ajustar o `accept` do seletor de arquivo em `components/KnowledgePanel.tsx:376`, que
  ainda lista só `.pdf,.docx,.pptx,.xlsx,.png,.jpg,.jpeg` (o arrastar-e-soltar e a
  validação já usam a lista nova).
- Prévia em imagem de Office (slides renderizados) e de imagens: o texto basta.
- OCR de PDF escaneado no local e TIFF no local.
- Razão da falha para status vindo de fora do pipeline (R14).
- O motor receber o texto extraído do Espaço (nota 44).
