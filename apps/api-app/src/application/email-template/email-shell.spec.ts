import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { escaparHtml, renderEmailShell, type EmailShellInput } from './email-shell';

/** O vitest roda com cwd na raiz de `apps/api-app` (ver vitest.config.ts). */
const CAMINHO_FONTE = 'src/application/email-template/email-shell.ts';

/** Entrada mínima válida; cada teste sobrescreve só o slot que está exercitando. */
function entrada(overrides: Partial<EmailShellInput> = {}): EmailShellInput {
  return {
    assetsBaseUrl: 'https://aira.mjv.com.br',
    preheader: 'Seu convite chegou',
    greeting: 'Olá, Ana',
    title: 'Bem-vindo',
    bodyHtml: '<p>Corpo do e-mail</p>',
    ctaLabel: 'Aceitar convite',
    ctaHref: 'https://aira.mjv.com.br/convite/abc',
    credential: null,
    footerTenant: 'Cliente Alfa',
    footerNote: 'Você recebeu este e-mail porque foi convidado(a).',
    ...overrides,
  };
}

describe('escaparHtml', () => {
  it('escapa os cinco caracteres perigosos', () => {
    expect(escaparHtml(`<a href="x" title='y'>& fim</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp; fim&lt;/a&gt;'
    );
  });

  it('substitui o & primeiro, sem re-escapar as entidades que acabou de criar', () => {
    // Se o & fosse tratado depois, o resultado sairia como '&amp;lt;'.
    expect(escaparHtml('<')).toBe('&lt;');
    expect(escaparHtml('&lt;')).toBe('&amp;lt;');
  });

  it('não altera texto sem caracteres especiais', () => {
    expect(escaparHtml('Olá, Ana — tudo certo')).toBe('Olá, Ana — tudo certo');
  });
});

describe('renderEmailShell — identidade visual', () => {
  it('monta wrapper bege, card de 520px e a sombra do design system', () => {
    const html = renderEmailShell(entrada());

    expect(html).toContain('background-color:#F4F1EC');
    expect(html).toContain('width="520"');
    expect(html).toContain('border-radius:6px');
    expect(html).toContain('box-shadow:0 8px 28px rgba(15,15,15,0.08)');
  });

  it('usa a cor primária convertida do token oklch, e não o roxo legado do welcome.html', () => {
    const html = renderEmailShell(entrada());

    expect(html).toContain('#9665EF');
    expect(html).not.toContain('#7B2CBF');
  });

  it('renderiza saudação, título e logo nessa ordem sobre o hero', () => {
    const html = renderEmailShell(entrada({ greeting: 'Olá, Ana', title: 'Bem-vindo' }));

    const posSaudacao = html.indexOf('Olá, Ana');
    const posTitulo = html.indexOf('<h1');
    const posLogo = html.indexOf('flint-logo-email.png');

    expect(posSaudacao).toBeGreaterThan(-1);
    expect(posSaudacao).toBeLessThan(posTitulo);
    expect(posTitulo).toBeLessThan(posLogo);
    expect(/<h1[^>]*>\s*Bem-vindo\s*<\/h1>/.test(html)).toBe(true);
    expect(html).toContain('/assets/welcome-header.jpg');
  });

  it('mantém o hero legível com a imagem bloqueada (bgcolor + cor explícita no texto)', () => {
    const html = renderEmailShell(entrada());

    expect(html).toContain('bgcolor="#FFFFFF"');
    // Saudação e título carregam cor própria — sem herdar de um fundo que pode não existir.
    expect(html).toContain('color:#6B6B6B;font-family:');
    expect(html).toContain('color:#0F0F0F;font-family:');
  });

  it('serve o logo a 120x45 com alt "aira" estilizado para imagem bloqueada', () => {
    const html = renderEmailShell(entrada());

    expect(html).toContain('alt="flint"');
    expect(html).toContain('width="120" height="45"');
    expect(html).toContain('font-weight:600;font-size:26px;color:#0F0F0F;');
  });

  it('usa o `logoSrc` recebido no lugar da URL derivada — é o caminho do cid:', () => {
    const html = renderEmailShell(entrada({ logoSrc: 'cid:aira-logo' }));

    expect(html).toContain('src="cid:aira-logo"');
    // A URL remota do logo não pode sobrar: se sobrasse, o cliente tentaria
    // buscar um arquivo que o front pode não estar servindo.
    expect(html).not.toContain('flint-logo-email.png');
  });

  it('com `logoSrc`, o HERO continua remoto — background-image com cid: não é confiável', () => {
    const html = renderEmailShell(entrada({ logoSrc: 'cid:aira-logo' }));

    expect(html).toContain('https://aira.mjv.com.br/assets/welcome-header.jpg');
  });

  it('mantém o fallback tipográfico do logo mesmo embutido', () => {
    const html = renderEmailShell(entrada({ logoSrc: 'cid:aira-logo' }));

    expect(html).toContain('alt="flint"');
    expect(html).toContain('font-weight:600;font-size:26px;color:#0F0F0F;');
  });

  it('monta as URLs de asset a partir da base recebida, sem barra dupla', () => {
    const html = renderEmailShell(entrada({ assetsBaseUrl: 'https://cdn.exemplo.com/' }));

    expect(html).toContain('https://cdn.exemplo.com/assets/welcome-header.jpg');
    expect(html).toContain('https://cdn.exemplo.com/assets/flint-logo-email.png');
    expect(html).not.toContain('com//assets');
  });

  it('coloca o preheader oculto no topo do body', () => {
    const html = renderEmailShell(entrada({ preheader: 'Seu convite chegou' }));

    const posBody = html.indexOf('<body');
    const posPreheader = html.indexOf('Seu convite chegou');
    const posWrapper = html.indexOf('<!-- Wrapper full-bleed -->');

    expect(posBody).toBeLessThan(posPreheader);
    expect(posPreheader).toBeLessThan(posWrapper);
    expect(html).toContain('display:none;font-size:1px;line-height:1px;max-height:0');
  });

  it('monta o rodapé com a assinatura à esquerda, o tenant à direita e a nota abaixo', () => {
    const html = renderEmailShell(
      entrada({ footerTenant: 'Cliente Alfa', footerNote: 'Nota de rodapé' })
    );

    expect(html).toContain('>flint</span> &middot; MJV Tecnologia');
    expect(html).toContain('align="right"');
    expect(html.indexOf('MJV Tecnologia')).toBeLessThan(html.indexOf('Cliente Alfa'));
    expect(html.indexOf('Cliente Alfa')).toBeLessThan(html.indexOf('Nota de rodapé'));
  });
});

describe('renderEmailShell — slots opcionais', () => {
  it('omite o ticket tracejado quando credential é null', () => {
    const html = renderEmailShell(entrada({ credential: null }));

    expect(html).not.toContain('border:1px dashed');
  });

  it('omite o ticket tracejado quando credential nem é informado', () => {
    const semCredencial = entrada();
    delete semCredencial.credential;

    const html = renderEmailShell(semCredencial);

    expect(html).not.toContain('border:1px dashed');
  });

  it('renderiza o ticket tracejado com label e valor quando credential é informado', () => {
    const html = renderEmailShell(
      entrada({ credential: { label: 'Senha temporária · expira em 7d', value: 'Xy7-99-Kp' } })
    );

    expect(html).toContain('border:1px dashed rgba(15,15,15,0.4)');
    expect(html).toContain('Senha temporária · expira em 7d');
    expect(html).toContain('Xy7-99-Kp');
  });

  it('omite botão e link de fallback quando ctaLabel é vazio', () => {
    const html = renderEmailShell(
      entrada({ ctaLabel: '', ctaHref: 'https://aira.mjv.com.br/convite/abc' })
    );

    expect(html).not.toContain('v:roundrect');
    expect(html).not.toContain('Se o botão não funcionar');
    expect(html).not.toContain('https://aira.mjv.com.br/convite/abc');
  });

  it('renderiza o CTA bulletproof com o bloco VML do Outlook e o link de fallback', () => {
    const html = renderEmailShell(
      entrada({ ctaLabel: 'Aceitar convite', ctaHref: 'https://aira.mjv.com.br/convite/abc' })
    );

    expect(html).toContain('<!--[if mso]>');
    expect(html).toContain('v:roundrect');
    expect(html).toContain('fillcolor="#9665EF"');
    expect(html).toContain('Aceitar convite');
    expect(html).toContain('Se o botão não funcionar');
  });

  it('injeta bodyHtml como fragmento cru, sem escapar a marcação do chamador', () => {
    const html = renderEmailShell(entrada({ bodyHtml: '<p>Olá <strong>Ana</strong></p>' }));

    expect(html).toContain('<p>Olá <strong>Ana</strong></p>');
  });
});

describe('renderEmailShell — escape e pureza', () => {
  it('escapa os slots de texto para que conteúdo do usuário não injete marcação', () => {
    const html = renderEmailShell(
      entrada({
        greeting: 'Olá, <script>alert(1)</script>',
        footerTenant: 'Alfa & "Beta"',
      })
    );

    expect(html).not.toContain('<script>');
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(html).toContain('Alfa &amp; &quot;Beta&quot;');
  });

  it('escapa o href do CTA para não quebrar o atributo', () => {
    const html = renderEmailShell(
      entrada({ ctaHref: 'https://aira.mjv.com.br/convite?a=1&b="x"' })
    );

    expect(html).toContain('https://aira.mjv.com.br/convite?a=1&amp;b=&quot;x&quot;');
    expect(html).not.toContain('b="x"');
  });

  it('é determinística: mesma entrada produz exatamente o mesmo HTML', () => {
    const input = entrada({ credential: { label: 'Senha', value: '123' } });

    expect(renderEmailShell(input)).toBe(renderEmailShell(input));
  });

  it('não depende de framework: o módulo não importa Nest, Prisma nem o mailer', () => {
    // Pureza verificada nos imports da fonte — a casca precisa continuar chamável de
    // qualquer camada, inclusive de um teste sem container do Nest.
    const fonte = readFileSync(join(process.cwd(), CAMINHO_FONTE), 'utf8');
    const imports = [...fonte.matchAll(/^\s*import\s[\s\S]*?from\s+'([^']+)';/gm)].map(
      (m) => m[1] ?? ''
    );

    expect(imports.some((mod) => mod.startsWith('@nestjs/'))).toBe(false);
    expect(imports.some((mod) => /prisma/i.test(mod))).toBe(false);
    expect(imports.some((mod) => /mailer/i.test(mod))).toBe(false);
    expect(imports.some((mod) => /config\/env/.test(mod))).toBe(false);
  });

  it('não lê env: a base de assets vem só do parâmetro', () => {
    process.env.ASSETS_BASE_URL = 'https://nao-deve-vazar.example.com';

    const html = renderEmailShell(entrada({ assetsBaseUrl: 'https://cdn.exemplo.com' }));

    expect(html).not.toContain('nao-deve-vazar');
    expect(html).toContain('https://cdn.exemplo.com/assets/welcome-header.jpg');

    delete process.env.ASSETS_BASE_URL;
  });
});
