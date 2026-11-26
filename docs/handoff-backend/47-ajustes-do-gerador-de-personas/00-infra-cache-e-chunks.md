# Cabeçalhos do httpd para chunks e index.html

Base: mac-origin/develop fac80615f

Para: infra (dono do `s3://devops-aira/devops.zip`).

## Sintoma

- O httpd responde ao chunk que não existe mais com 200 e o `index.html`, porque o fallback de SPA vale também para `/assets/`.
- O `index.html` sai sem `Cache-Control`. O navegador reaproveita o HTML velho e pede chunks do build anterior.
- Proposta: `/assets/*` sem fallback (404) e com `immutable`; `index.html` e fallback com `Cache-Control: no-cache`, via `Header set Cache-Control "no-cache" "expr=%{CONTENT_TYPE} =~ m#^text/html#"`.
- A proposta foi escrita sem ver a versão atual do `vhost.conf`.

## O que o código mostra

O `vhost.conf` não está no build do monorepo, mas há uma cópia dele na origin.

- `.specs/features/inspector-cve-remediacao/frontend/vhost.conf` (commit `acb2ef3f5`, 27/07). O `README.md` da mesma pasta diz que o arquivo foi baixado do `s3://devops-aira/devops.zip` e conferido byte a byte contra as camadas da imagem `repo:frontend` no ECR.
- `vhost.conf:5-9` dessa cópia:
  ```apache
  RewriteEngine On
  RewriteCond %{DOCUMENT_ROOT}%{REQUEST_URI} -f [OR]
  RewriteCond %{DOCUMENT_ROOT}%{REQUEST_URI} -d
  RewriteRule ^ - [L]
  RewriteRule ^ /index.html
  ```
  Arquivo que não existe cai na última regra, inclusive `/assets/UsersView-QeXKUslZ.js`. Sai 200 com o HTML. A causa apontada confere.
- Não há nenhuma diretiva `Header`, `ExpiresActive` nem `FileETag` nessa cópia. O `index.html` sai só com `Last-Modified` e `ETag`, como foi medido. Sem `Cache-Control`, o navegador aplica frescor heurístico (em geral 10% do tempo desde o `Last-Modified`): uma imagem de uma semana deixa o HTML "fresco" por horas.
- `Dockerfile:13-15` da mesma pasta liga só o `mod_rewrite` por `sed`. O `mod_headers` vem ligado no `httpd.conf` padrão da imagem `httpd:2.4-alpine`, mas isso precisa ser conferido na imagem do ar (`httpd -M | grep headers`).
- `Dockerfile:24`: `COPY ./dist/ /usr/local/apache2/htdocs/`. Cada imagem só tem os chunks do próprio build. Os do build anterior somem no deploy.
- `apps/web/buildspec.yml` (post_build): `cp -a dist $CODEBUILD_SRC_DIR_devops` e `docker build` dentro da pasta do zip. Então o `vhost.conf` muda no zip do S3, não no repositório.
- `apps/web/public/assets/` tem 167 arquivos sem hash no nome: 3 na raiz (`aira-logo-email.png`, `flint-logo-email.png`, `welcome-header.jpg`), 82 retratos `experts-aira-squad/webp/{h,m}-NNN.webp` e 82 avatares `experts-aira-squad/webp/avatars/{h,m}-NNN-avatar.webp`. O Vite copia `public/` para a raiz do `dist`, então eles caem em `/assets/` junto com os chunks com hash.
- `apps/web/package.json:81`: `vite ^6.0.5`. O nome padrão do chunk é `[name]-[hash].js`, com hash de 8 caracteres `[A-Za-z0-9_-]` (`index-B8aNgRAm.js`, `UsersView-QeXKUslZ.js`).
- Front: `App.tsx:44` carrega o `UsersView` por `lazy(() => import(...))` e `main.tsx:12` tem a única `ErrorBoundary`. Confere com o sintoma.

O que não dá para ver do repositório:

- Se o zip do S3 mudou depois de 27/07 (o patch do `apk upgrade` pode ter sido publicado com outras mudanças).
- O que fica na frente do container em `flint.mjv.com.br` (ALB só, ou CloudFront). Se houver CloudFront, ele também guarda cabeçalhos e respostas.
- Se o ECS faz deploy rolante. Durante a troca, duas tarefas com builds diferentes respondem atrás do mesmo ALB.

## Crítica

1. **A sintaxe proposta está certa.** A forma do `mod_headers` é `Header [condition] set header value [early|env=...|expr=expression]`. A expressão vai como último argumento, entre aspas, começando por `expr=`. `%{CONTENT_TYPE}` é variável do `ap_expr` (tipo da resposta) e `=~ m#...#` é regex válida. A condição roda no filtro de saída, quando o tipo já está definido, então pega também a resposta do fallback reescrita para `/index.html`.
2. **`immutable` em todo `/assets/` é arriscado.** Os 167 arquivos de `public/assets` não têm hash. Um avatar trocado no lugar (mesmo nome, arte nova) ficaria um ano preso no navegador. O `immutable` deve valer só para nome com hash.
3. **404 em `/assets/` só para o que não existe.** A regra precisa vir depois do teste `-f`, senão quebra os arquivos de `public/assets`.
4. **O 404 sozinho não some com o erro.** O navegador também recusa o 404 como módulo. Quem resolve a aba aberta é o reload do front no `vite:preloadError`. O 404 serve para não gravar HTML no lugar de JS em nenhum cache (navegador ou CDN) e para o erro dizer a verdade no console.
5. **O `no-cache` resolve a aba nova, não a aba aberta.** Uma aba aberta antes do deploy já tem o `index.html` velho em memória. Por isso o front precisa do reload. O cabeçalho garante que o reload pegue o build novo.
6. **Opcional, fora da proposta: manter os chunks do build anterior.** Com os chunks antigos ainda servidos por alguns dias, a aba aberta durante o deploy nem chega a falhar, e o deploy rolante deixa de misturar versões. Exige guardar `dist/assets` entre builds (bucket S3 ou copiar da imagem anterior no buildspec). Não é pré-requisito.
7. **Observação sem ação:** `ServerName aira-plataform.mjvmobile.com.br/` tem barra no fim e outro domínio. Funciona porque é o único vhost. Não mexer junto com este ajuste.

## Correção

Arquivo: `vhost.conf` dentro do `s3://devops-aira/devops.zip`. Conf completa sugerida, a partir da cópia de 27/07:

```apache
<VirtualHost *:80>
    ServerName aira-plataform.mjvmobile.com.br/
    DocumentRoot "/usr/local/apache2/htdocs"

    RewriteEngine On
    # Arquivo ou pasta que existe: serve como está.
    RewriteCond %{DOCUMENT_ROOT}%{REQUEST_URI} -f [OR]
    RewriteCond %{DOCUMENT_ROOT}%{REQUEST_URI} -d
    RewriteRule ^ - [L]
    # Arquivo de /assets/ que não existe: 404. Nunca o index.html.
    RewriteRule ^/assets/ - [R=404,L]
    # Rota da SPA: index.html.
    RewriteRule ^ /index.html [L]

    # index.html e toda resposta do fallback: revalidar sempre.
    # ETag e Last-Modified ficam, então a revalidação volta 304 sem corpo.
    Header set Cache-Control "no-cache" "expr=%{CONTENT_TYPE} =~ m#^text/html#"

    <Directory "/usr/local/apache2/htdocs">
        Options -Indexes +FollowSymLinks
        AllowOverride All
        Require all granted
    </Directory>

    <Directory "/usr/local/apache2/htdocs/assets">
        # Sem hash no nome (public/assets): cache curto.
        Header set Cache-Control "public, max-age=3600"
        # Com hash do Vite no nome: pode ficar para sempre.
        <FilesMatch "-[A-Za-z0-9_-]{8}\.(js|mjs|css|woff2?)$">
            Header set Cache-Control "public, max-age=31536000, immutable"
        </FilesMatch>
    </Directory>
</VirtualHost>
```

Notas:

- `[R=404]` fora da faixa 3xx descarta a substituição e para a reescrita, como `[L]`. Resposta 404 do próprio httpd.
- `Header set` sem condição usa a tabela `onsuccess`: o 404 não recebe `immutable`.
- A regra `^/assets/` é de contexto de servidor (dentro do `VirtualHost`), por isso tem a barra inicial.
- Se `httpd -M` não listar `headers_module`, acrescentar no `Dockerfile` do zip, junto ao `sed` do rewrite: `-e '/#LoadModule headers_module modules\/mod_headers.so/s/^#//'`.
- Se houver CloudFront na frente: invalidar `/index.html` e `/` no deploy e conferir que a política de cache respeita o `Cache-Control` de origem.

Onde o front depende disto (o código de front está com outra pessoa):

- O reload no `vite:preloadError` só pega o build novo se o `index.html` for revalidado. Sem o `no-cache`, o reload pode voltar o mesmo HTML velho e cair na guarda de laço.
- O teste de aceite "deploy com a aba aberta" precisa das duas metades no ar.

## Testes

Local, antes de publicar o zip (na pasta do zip, com um `dist` qualquer do `apps/web`):

```sh
docker build -t frontend-teste .
docker run --rm -d -p 8080:80 --name fe frontend-teste
docker exec fe httpd -M | grep -E 'headers|rewrite'
curl -sI http://localhost:8080/assets/nao-existe.js            # 404, sem immutable
curl -sI http://localhost:8080/                                # 200, Cache-Control: no-cache
curl -sI http://localhost:8080/personas/selection              # 200 text/html, no-cache
curl -sI http://localhost:8080/assets/<index-hash>.js          # 200 JS, max-age=31536000, immutable
curl -sI http://localhost:8080/assets/aira-logo-email.png      # 200, max-age=3600
curl -sI -H 'If-None-Match: <ETag do /index.html>' http://localhost:8080/   # 304
docker rm -f fe
```

`<index-hash>.js` sai do `ls dist/assets/index-*.js`.

## Aceite

- `curl -I https://flint.mjv.com.br/assets/nao-existe.js` devolve 404, não 200 com HTML.
- `curl -I https://flint.mjv.com.br/` e `curl -I https://flint.mjv.com.br/personas/selection` trazem `Cache-Control: no-cache`.
- Um chunk com hash traz `Cache-Control: public, max-age=31536000, immutable`. Um arquivo de `public/assets` não traz `immutable`.
- Com o reload do front no ar: abrir o hml, fazer um deploy, gerar personas na mesma aba. A seleção abre sem a tela "Algo deu errado".
