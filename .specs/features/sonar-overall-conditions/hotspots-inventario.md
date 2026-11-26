# Inventário dos 20 security hotspots — vereditos para aplicar no `sonarlab`

**Projeto:** `Aira-Platform-Dev-Frontend` · **Data da revisão:** 2026-07-30
**Onde já foi aplicado:** Sonar **local** (`security_hotspots_reviewed` 0,0% → **100,0%**)
**Onde falta aplicar:** `https://sonarlab.mjv.com.br` — ver seção final

Cada veredito abaixo saiu de **leitura do código**, não da severidade. Isso importa: os 3 hotspots
de probabilidade **HIGH** (`S2068`) são justamente os três **não**-problemas da lista.

> ⚠️ O remoto tem **28** hotspots e o local **20**. A diferença não é divergência de análise: os 8 a
> mais no remoto vêm de arquivos de teste, que o `sonar-project.properties` versionado passou a
> classificar como teste (`sonar.test.inclusions`). Ao aplicar no remoto, espere encontrar 8
> ocorrências extras dessas mesmas regras em `*.test.ts(x)` — o mesmo veredito vale para elas.

---

## Resumo

| Regra | Qtd | Veredito | Em uma frase |
| --- | ---: | --- | --- |
| `typescript:S2068` (senha embutida) | 3 | `SAFE` | rótulo de força de senha e dois textos de UI em português |
| `typescript:S1523` (avaliação dinâmica) | 1 | `SAFE` | é a lista que **bloqueia** `javascript:`, não quem o usa |
| `typescript:S2245` (PRNG fraco) | 8 | `SAFE` | ids de UI, cor de paleta, mock de QA e jitter de backoff |
| `typescript:S5852` (ReDoS) | 4 | `SAFE` | regex sobre entrada curta e limitada |
| `typescript:S5852` (ReDoS) | 4 | `ACKNOWLEDGED` | regex ambíguo sobre entrada **ilimitada** — risco aceito, ver nota |

---

## `typescript:S2068` — "senha embutida" · 3 × `SAFE`

| Arquivo:linha | Justificativa |
| --- | --- |
| `src/lib/password-strength.ts:30` | `let strength: PasswordStrength = "weak"` é um **rótulo de força**, não uma senha. A regra casou porque o nome do tipo contém "Password". |
| `src/lib/ui/copy.ts:55` | `passwordReset: "Pedido recebido"` — **texto de interface** em português. |
| `src/lib/ui/copy.ts:56` | `passwordChanged: "Senha redefinida"` — **texto de interface** em português. |

## `typescript:S1523` — "avaliação dinâmica" · 1 × `SAFE`

| Arquivo:linha | Justificativa |
| --- | --- |
| `src/components/ui/minimal-tiptap/utils.ts:70` | É o **inverso** do risco: a string `"javascript:"` está dentro do array `blockedProtocols`. É a checagem que bloqueia o protocolo — removê-la **criaria** a vulnerabilidade. |

## `typescript:S2245` — "PRNG fraco" · 8 × `SAFE`

Nenhum dos 8 gera segredo, token, senha ou identificador de sessão.

| Arquivo:linha | O que é |
| --- | --- |
| `src/components/ui/minimal-tiptap/utils.ts:129` | `randomId()` — id de elemento de UI (código vendorizado) |
| `src/features/aira-squad/creation/SquadCreationChat.tsx:97` | sufixo de id de squad (`custom-<nome>-<sufixo>`) |
| `src/features/aira-squad/library/SquadUploadDialog.tsx:101` | sufixo de id de upload |
| `src/features/workspaces/components/CreateWorkspaceModal.tsx:51` | `randomFrom` escolhe uma **cor hexadecimal** de paleta fixa |
| `src/features/workspaces/components/CreateWorkspaceModal.tsx:262` | sufixo de id de upload (`upload-<timestamp>-<sufixo>`) |
| `src/features/workspaces/hooks/use-knowledge-uploads.ts:138` | sufixo de id de upload |
| `src/lib/api.ts:67` | `Math.random() < mockErrorRate()` — injeta **erro simulado** na camada de mock, para QA de estados de loading/erro |
| `src/providers/PersonaGruposProvider.tsx:83` | **jitter de backoff** — uso de livro-texto de aleatoriedade não-criptográfica |

## `typescript:S5852` — ReDoS · 4 × `SAFE` + 4 × `ACKNOWLEDGED`

**Contexto que vale para os 8:** isto é um app React que roda **no browser do próprio usuário**,
sobre entrada **do próprio usuário**. Não há CPU compartilhada de servidor a esgotar, então o modelo
de ameaça clássico de ReDoS — payload do atacante derruba o serviço para todos — não se aplica.
**Nenhum** dos 8 regex tem backtracking catastrófico (exponencial); no pior caso são **O(n²)**.

### `SAFE` — entrada curta e limitada

| Arquivo:linha | Regex | Por quê |
| --- | --- | --- |
| `src/features/settings/hooks/use-settings-navigation.ts:177` | `/\/+$/` | **o falso positivo mais claro**: um único quantificador sobre classe de um caractere, ancorado em `$`. Sem ambiguidade, sem aninhamento — é linear |
| `src/features/research/lib/chip-parsers.ts:75` (2 ocorrências) | `/^(.+?)\s*[–]\s*(.+)$/` e `/^(\S+)\s*-\s*(\S+.*)$/` | roda sobre um valor de faixa **digitado** pelo usuário — dezenas de caracteres |
| `src/features/admin/hooks/use-tenant-overview.ts:45` | `/\s+at\s+[^\n]+/g` | roda sobre mensagem de erro para remover stack trace, e o resultado é **truncado em 120 caracteres** |

### `ACKNOWLEDGED` — regex ambíguo **e** entrada ilimitada

Risco aceito, não negado. Em todos, o pior caso trava **a aba de quem forneceu a entrada** — não há
impacto em terceiros nem em servidor.

| Arquivo:linha | Regex | Entrada |
| --- | --- | --- |
| `.../minimal-tiptap/extensions/markdown-paste/markdown-paste.ts:13` | `/\[.+\]\(.+\)/` — dois `.+` gulosos separados por literal | **texto colado**, sem limite de tamanho |
| `src/components/ui/minimal-tiptap/utils.ts:182` | `.*,.*` dentro do parser de data URL | **base64** colado, pode ter megabytes. Na prática a vírgula do `;base64,` aparece cedo e o casamento é rápido |
| `src/features/aira-squad/lib/squad-zip-parser.ts:59` | `\s*\n\s+` — ambíguo, o `\s*` também casa quebra de linha | conteúdo de **ZIP enviado** pelo usuário |
| `src/features/aira-squad/lib/squad-zip-parser.ts:70` | mesmo `\s*\n\s+`, em `matchAll` global | conteúdo de **ZIP enviado** pelo usuário |

**Melhoria defensiva sugerida (não é bloqueio):** nos dois do `squad-zip-parser`, trocar `\s*\n\s+`
por `[^\S\n]*\n[^\S\n]+` remove a ambiguidade sem mudar o que casa. Vale como tarefa própria — não
foi feita aqui porque a fase 0 é de **classificação**, não de código.

---

## Como aplicar no `sonarlab` remoto

⚠️ **Hoje isto é impossível com as credenciais de desenvolvimento.** `POST /api/hotspots/change_status`
responde **403** para o nosso papel — é a mesma falta de permissão registrada em `B-SONAR-01`.
Quem tiver permissão de administração no projeto pode aplicar pela UI (Security Hotspots → cada
item → *Change status*) ou por API:

```bash
curl -u "$SONAR_TOKEN:" -X POST \
  "https://sonarlab.mjv.com.br/api/hotspots/change_status?hotspot=<KEY>&status=REVIEWED&resolution=SAFE&comment=<justificativa>"
```

As `<KEY>` do remoto **não** são as do local — obtenha com:

```bash
curl -u "$SONAR_TOKEN:" \
  "https://sonarlab.mjv.com.br/api/hotspots/search?project=Aira-Platform-Dev-Frontend&status=TO_REVIEW&ps=100"
```

⚠️ Esse endpoint exige **User Token** (`squ_`); o token de análise dá 403 em `/api/hotspots/*`.

**Efeito esperado no gate:** `security_hotspots_reviewed` 0,0% → **100%**, fechando uma das 8
condições do bloco *Overall* — verificado no local, onde a métrica atualizou **imediatamente**, sem
precisar de nova análise.
