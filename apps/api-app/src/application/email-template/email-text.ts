/**
 * Versão em TEXTO PURO dos e-mails da Flint — a parte `text/plain` que acompanha
 * o HTML.
 *
 * Função PURA, como a casca visual: tudo chega por parâmetro.
 *
 * Por que existe:
 *
 * 1. **Filtro de spam.** Mensagem só-HTML pontua contra em praticamente todo
 *    filtro. O convite é justamente o e-mail que NÃO pode cair em spam — sem ele
 *    a pessoa não entra na plataforma.
 * 2. **Leitor de texto.** Cliente em modo texto, leitor de tela e pré-visualização
 *    de notificação usam esta parte.
 * 3. **Efeito colateral útil na prévia local.** Com uma parte de texto, o
 *    nodemailer monta a raiz como `multipart/alternative` em vez de
 *    `multipart/related; type="text/html"`. A UI do MailHog decide o que
 *    renderizar com `Headers['Content-Type'][0].match("text/html")` — um match de
 *    SUBSTRING —, então o `type="text/html"` do `multipart/related` a fazia
 *    devolver o multipart cru como se fosse a página, e o e-mail aparecia sem
 *    estilo na caixa local. `multipart/alternative` não casa com a substring, e
 *    a prévia volta a achar a parte certa. Clientes de verdade nunca tiveram
 *    esse problema — é bug da ferramenta, mas a parte de texto o contorna de
 *    graça.
 */

export interface EmailTextCredential {
  label: string;
  value: string;
}

export interface EmailTextInput {
  greeting: string;
  title: string;
  /** Corpo JÁ em texto puro (ver `htmlParaTexto`) e com as variáveis trocadas. */
  body: string;
  ctaLabel: string;
  ctaHref: string;
  credential?: EmailTextCredential | null;
  footerNote: string;
}

const ENTIDADES: ReadonlyArray<readonly [RegExp, string]> = [
  [/&nbsp;/g, ' '],
  [/&rarr;/g, '->'],
  [/&middot;/g, '·'],
  [/&quot;/g, '"'],
  [/&#39;/g, "'"],
  [/&lt;/g, '<'],
  [/&gt;/g, '>'],
  // `&amp;` por ÚLTIMO: se viesse antes, `&amp;lt;` viraria `<` em vez de `&lt;`.
  [/&amp;/g, '&'],
];

/**
 * Converte um FRAGMENTO de HTML em texto.
 *
 * Aplicar ANTES de substituir as variáveis: assim um valor que contenha `<`
 * (nome de cliente esquisito, por exemplo) não é confundido com tag e removido.
 */
export function htmlParaTexto(html: string): string {
  let texto = html;

  // Blocos que viram quebra de linha antes de as tags sumirem.
  texto = texto.replace(/<br\s*\/?>/gi, '\n');
  texto = texto.replace(/<\/(p|div|h[1-6]|tr|li)>/gi, '\n');
  texto = texto.replace(/<li\b[^>]*>/gi, '- ');

  // Comentários condicionais do Outlook e o que sobrou de tag.
  texto = texto.replace(/<!--[\s\S]*?-->/g, '');
  texto = texto.replace(/<[^>]+>/g, '');

  for (const [de, para] of ENTIDADES) texto = texto.replace(de, para);

  // Espaço horizontal sobrando por causa da indentação do template, e no máximo
  // uma linha em branco entre parágrafos.
  texto = texto
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .join('\n');
  texto = texto.replace(/\n{3,}/g, '\n\n');

  return texto.trim();
}

/** Monta a parte `text/plain`. O link de aceite é o que não pode faltar. */
export function renderEmailText(input: EmailTextInput): string {
  const blocos: string[] = [];

  if (input.greeting.trim()) blocos.push(input.greeting.trim());
  if (input.title.trim()) blocos.push(input.title.trim());
  if (input.body.trim()) blocos.push(input.body.trim());

  if (input.credential) {
    blocos.push(`${input.credential.label}: ${input.credential.value}`);
  }

  if (input.ctaLabel.trim()) {
    blocos.push(`${input.ctaLabel.trim()}:\n${input.ctaHref}`);
  } else if (input.ctaHref.trim()) {
    blocos.push(input.ctaHref);
  }

  blocos.push('--');
  blocos.push('flint · MJV Tecnologia');
  if (input.footerNote.trim()) blocos.push(input.footerNote.trim());

  return blocos.join('\n\n');
}
