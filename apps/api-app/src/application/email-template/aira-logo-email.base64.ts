/**
 * Logo da Flint embutido no e-mail, em base64.
 *
 * ⚠️ NÃO trocar por leitura de arquivo. O runner do `Dockerfile` copia apenas
 * `dist/`, `prisma/` e `prisma.config.ts`, e o `nest build` não copia arquivos
 * não-TS (não há `assets` em `nest-cli.json`). Um PNG em disco exigiria mexer nos
 * dois e sumiria em silêncio se qualquer um regredisse — que é exatamente o bug
 * que este módulo existe para fechar: a versão anterior montava uma URL para o
 * front e o arquivo não estava versionado, então o e-mail saía com imagem
 * quebrada. Como constante, o logo compila junto com o resto e não tem como não
 * embarcar.
 *
 * Por que embutido (`cid:`) e não URL: imagem remota depende de o front estar
 * publicado, da env `EMAIL_ASSETS_BASE_URL`/`APP_PUBLIC_URL` estar correta em cada
 * ambiente, e ainda é bloqueada por padrão por boa parte dos clientes. Imagem
 * embutida não depende de nada disso e é exibida por padrão.
 *
 * PROVENIÊNCIA: PNG de 240×90 (RGBA, 2.877 bytes), servido a 120×45 (@2x),
 * gerado de `flint-full-dark.svg` (o `flint-dark.svg` da marca com a viewBox
 * recortada no desenho, `274 118 945 367`), em `contain` sobre fundo
 * transparente. Desde 07/10/2026 a marca é Flint; o logo anterior era o da Aira.
 *
 * O binário correspondente está versionado em
 * `apps/web/public/assets/flint-logo-email.png`. Para regerar a constante a
 * partir dele:
 *
 *   node -e "console.log(require('fs').readFileSync(process.argv[1]).toString('base64'))" <png>
 *
 * `aira-logo-email.base64.spec.ts` decodifica e confere assinatura e dimensões —
 * se este blob for truncado ou corrompido num merge, o teste acusa.
 */

/** Content-ID que liga o `<img src="cid:…">` à parte MIME inline da mensagem. */
export const EMAIL_LOGO_CID = 'aira-logo';

/** Nome exibido caso o cliente liste a parte inline como anexo. */
export const EMAIL_LOGO_FILENAME = 'flint-logo.png';

export const AIRA_LOGO_EMAIL_PNG_BASE64 =
  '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';
