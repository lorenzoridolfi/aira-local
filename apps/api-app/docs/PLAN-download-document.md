# PLAN — Download de Documento via Signed URL

## Contexto

O modal de detalhamento (`ArtifactViewerModal`) exibe informações de um documento e possui
um ícone de download no header. Atualmente o botão executa um mock (baixa markdown gerado localmente).
O objetivo é que o clique baixe o arquivo original diretamente via signed URL.

O backend já retorna `signedUrl` nos endpoints de listagem e detalhe de documentos
(via `DocumentUrlPort` → S3 presigned em dev, CloudFront signed em prod).

---

## Arquitetura

```
┌───────────────────────────────────────────────────────┐
│  KnowledgePanel (lista documentos)                    │
│  → recebe signedUrl do response da API                │
└──────────────────────┬────────────────────────────────┘
                       │ abre modal com signedUrl
                       ▼
┌───────────────────────────────────────────────────────┐
│  ArtifactViewerModal                                  │
│  → handleDownload() cria <a href=signedUrl download>  │
│  → browser baixa direto do S3/CloudFront              │
└───────────────────────────────────────────────────────┘
```

Download é direto (browser → signed URL). Nenhum proxy ou streaming via backend.

---

## Arquivos afetados

| Camada   | Arquivo                                                              | Ação      |
|----------|----------------------------------------------------------------------|-----------|
| Frontend | `apps/web/src/features/workspaces/services/workspace-api-service.ts` | Modificar |
| Frontend | `apps/web/src/features/workspaces/components/ArtifactViewerModal.tsx` | Modificar |
| Frontend | `apps/web/src/features/workspaces/components/KnowledgePanel.tsx`     | Modificar |

---

## Contratos

### Tipo `DocumentApiItem` (adicionar campo)

```ts
interface DocumentApiItem {
  // ... campos existentes
  signedUrl: string;
}
```

### Tipo `ArtifactViewerSource` (adicionar campo)

```ts
interface ArtifactViewerSource {
  id: string;
  title: string;
  type: string;
  size?: number;
  signedUrl?: string;  // opcional para fontes que não são documentos
}
```

---

## Implementação

### 1. Adicionar `signedUrl` ao tipo `DocumentApiItem`

Campo já retornado pelo backend — apenas tipar no frontend.

### 2. Propagar `signedUrl` no `KnowledgePanel` → modal

Ao abrir o `ArtifactViewerModal`, incluir `signedUrl` no objeto `source`.

### 3. Substituir `handleDownload` no `ArtifactViewerModal`

```ts
function handleDownload() {
  if (!source?.signedUrl) return;
  const link = document.createElement('a');
  link.href = source.signedUrl;
  link.download = source.title;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
```

Técnica: `<a download>` com signed URL. O browser inicia download sem carregar o
arquivo em memória (diferente de fetch+blob).

---

## Decisões de design

| Decisão | Justificativa |
|---------|---------------|
| Download direto via signed URL (sem fetch+blob) | Evita carregar arquivo inteiro em memória; funciona para PDFs grandes |
| `signedUrl` opcional no tipo Source | Nem toda source é um documento com URL (ex: fontes mock) |
| Sem re-fetch ao clicar download | TTL de 1h é suficiente para uso normal do modal |

---

## Riscos e mitigações

| Risco | Mitigação |
|-------|-----------|
| CORS no ministack impede `<a download>` cross-origin | Fallback: `window.open(url, '_blank')` |
| URL expira se modal ficar aberto >1h | Aceito no MVP; futura melhoria: re-fetch on click |
| Atributo `download` ignorado cross-origin sem `Content-Disposition` | Configurar metadata S3 no upload ou aceitar que abre em nova aba |

---

## Sequência de implementação

1. Adicionar `signedUrl` ao tipo `DocumentApiItem`
2. Propagar `signedUrl` no `KnowledgePanel` ao abrir modal
3. Implementar `handleDownload` real no `ArtifactViewerModal`
4. Testar no browser: upload PDF → listar → clicar download → arquivo baixa

---

## Fora do escopo

- Preview/visualização inline do documento no modal
- Streaming do arquivo via backend
- Re-fetch de signed URL ao clicar (expiração)
- Alterações no backend (já retorna `signedUrl` corretamente)
- Configuração de `Content-Disposition` no S3 (melhoria futura)
