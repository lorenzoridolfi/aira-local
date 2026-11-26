import { Extension } from "@tiptap/core"
import { Plugin, PluginKey } from "@tiptap/pm/state"

/**
 * Detecta `[texto](url)` numa varredura linear, no lugar do `/\[.+\]\(.+\)/`
 * que estava aqui.
 *
 * POR QUE NÃO É MAIS REGEX: `.+` casa `]` e `)`, então o motor tinha várias
 * formas de casar o mesmo prefixo e retrocedia — custo QUADRÁTICO no tamanho do
 * texto colado (medido: 880ms para 16k caracteres de `](` repetido, e 370ms
 * para 16k `[`). Era o `typescript:S5852` deste arquivo.
 *
 * A regra replicada é a do regex original, incluindo o fato de `.` não cruzar
 * linha: numa MESMA linha, existe um `[`, pelo menos um caractere, `](`, pelo
 * menos um caractere, e `)`.
 */
export function hasMarkdownLink(text: string): boolean {
  for (const line of text.split("\n")) {
    const open = line.indexOf("[")
    if (open === -1) continue
    // +2 e +3 preservam o "pelo menos um caractere" dos dois `.+` do original:
    // `[](b)` e `[a]()` eram falsos antes e continuam falsos.
    const mid = line.indexOf("](", open + 2)
    if (mid === -1) continue
    if (line.indexOf(")", mid + 3) !== -1) return true
  }
  return false
}

/**
 * Simple heuristic to check if text looks like Markdown.
 * Based on the official tiptap documentation.
 */
function looksLikeMarkdown(text: string): boolean {
  return (
    /^#{1,6}\s/.test(text) || // Headings
    /\*\*[^*]+\*\*/.test(text) || // Bold
    /\*[^*]+\*/.test(text) || // Italic
    hasMarkdownLink(text) || // Links
    /^[-*+]\s/.test(text) || // Unordered lists
    /^\d+\.\s/.test(text) || // Ordered lists
    /^>\s/.test(text) || // Blockquotes
    /`[^`]+`/.test(text) || // Inline code
    text.startsWith("```") // Code blocks
  )
}

/**
 * Extension that handles pasting markdown content.
 * When pasted plain text looks like Markdown, it is parsed and inserted as rich content.
 */
export const MarkdownPaste = Extension.create({
  name: "markdownPaste",

  addProseMirrorPlugins() {
    const { editor } = this

    return [
      new Plugin({
        key: new PluginKey("markdownPaste"),
        props: {
          handlePaste: (_view, event) => {

            const clipboardData = event.clipboardData
            if (!clipboardData) return false

            // If there's HTML content, let the default handler deal with it
            const html = clipboardData.getData("text/html")
            if (html) {
              return false
            }

            // Get plain text content
            const text = clipboardData.getData("text/plain")
            if (!text) return false

            // Check if the editor has markdown support
            if (!editor.markdown) {
              return false
            }

            // Check if text looks like Markdown
            if (!looksLikeMarkdown(text)) {
              return false
            }

            try {
              // Use insertContent with contentType: 'markdown' to let tiptap handle parsing and schema validation
              editor.commands.insertContent(text, { contentType: 'markdown' })

              // Only prevent default if insertion succeeded
              event.preventDefault()
              return true
            } catch (err) {
              // Fall back to default paste behavior
              return false
            }
          },
        },
      }),
    ]
  },
})

export default MarkdownPaste

