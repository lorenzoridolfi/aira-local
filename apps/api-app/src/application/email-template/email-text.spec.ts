import { describe, expect, it } from 'vitest';
import { htmlParaTexto, renderEmailText, type EmailTextInput } from './email-text';

function entrada(overrides: Partial<EmailTextInput> = {}): EmailTextInput {
  return {
    greeting: 'Olá,',
    title: 'Você foi convidado para a Acme',
    body: 'Ana convidou você para a Acme.\nVale 7 dias.',
    ctaLabel: 'Aceitar convite',
    ctaHref: 'https://app.aira.com.br/convite/abc123',
    credential: null,
    footerNote: 'Se não reconhece, ignore esta mensagem.',
    ...overrides,
  };
}

describe('htmlParaTexto', () => {
  it('transforma parágrafos e <br> em quebras de linha', () => {
    expect(htmlParaTexto('<p>Primeira</p><p>Segunda<br />terceira</p>')).toBe(
      'Primeira\nSegunda\nterceira'
    );
  });

  it('remove as tags restantes sem comer o conteúdo', () => {
    expect(htmlParaTexto('<p>Ana <strong>convidou</strong> você</p>')).toBe('Ana convidou você');
  });

  it('marca itens de lista', () => {
    expect(htmlParaTexto('<ul><li>um</li><li>dois</li></ul>')).toBe('- um\n- dois');
  });

  it('descarta comentário condicional do Outlook', () => {
    expect(htmlParaTexto('<p>antes</p><!--[if mso]><p>oculto</p><![endif]--><p>depois</p>')).toBe(
      'antes\ndepois'
    );
  });

  it('desescapa as entidades, com &amp; por último', () => {
    // Se `&amp;` fosse tratado primeiro, `&amp;lt;` viraria `<` em vez de `&lt;`.
    expect(htmlParaTexto('a &amp; b')).toBe('a & b');
    expect(htmlParaTexto('&amp;lt;')).toBe('&lt;');
    expect(htmlParaTexto('x&nbsp;y')).toBe('x y');
  });

  it('colapsa a indentação do template e o excesso de linhas em branco', () => {
    // Sobra no máximo UMA linha em branco: o excesso do fonte não vira buraco no
    // e-mail, mas a separação entre parágrafos é preservada.
    expect(htmlParaTexto('<p>   muito     espaço   </p>\n\n\n\n<p>fim</p>')).toBe(
      'muito espaço\n\nfim'
    );
  });
});

describe('renderEmailText', () => {
  it('SEMPRE carrega o link de aceite — é o que não pode faltar', () => {
    const texto = renderEmailText(entrada());

    expect(texto).toContain('https://app.aira.com.br/convite/abc123');
  });

  it('não sobra nenhuma tag HTML no texto final', () => {
    const texto = renderEmailText(entrada({ body: htmlParaTexto('<p>Corpo <b>com</b> tags</p>') }));

    expect(texto).not.toMatch(/<[^>]+>/);
  });

  it('mantém saudação, título e corpo na ordem da peça', () => {
    const texto = renderEmailText(entrada());

    expect(texto.indexOf('Olá,')).toBeLessThan(texto.indexOf('Você foi convidado'));
    expect(texto.indexOf('Você foi convidado')).toBeLessThan(texto.indexOf('Ana convidou'));
  });

  it('acompanha o link com o rótulo do CTA', () => {
    const texto = renderEmailText(entrada());

    expect(texto).toContain('Aceitar convite:\nhttps://app.aira.com.br/convite/abc123');
  });

  it('sem rótulo de CTA, ainda assim entrega o link sozinho', () => {
    const texto = renderEmailText(entrada({ ctaLabel: '' }));

    expect(texto).toContain('https://app.aira.com.br/convite/abc123');
  });

  it('inclui a credencial quando existe, e não inventa linha quando não existe', () => {
    expect(renderEmailText(entrada({ credential: { label: 'Senha', value: 'x1y2' } }))).toContain(
      'Senha: x1y2'
    );
    expect(renderEmailText(entrada())).not.toContain('Senha:');
  });

  it('fecha com assinatura e a nota de rodapé', () => {
    const texto = renderEmailText(entrada());

    expect(texto).toContain('flint · MJV Tecnologia');
    expect(texto.trimEnd().endsWith('Se não reconhece, ignore esta mensagem.')).toBe(true);
  });
});
