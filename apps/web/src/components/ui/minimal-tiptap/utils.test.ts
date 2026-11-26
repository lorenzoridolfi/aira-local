import { describe, expect, it } from "vitest"
import { isUrl, sanitizeUrl } from "./utils"

describe("isUrl — opções default", () => {
  it("sem o 2º argumento, aceita URL absoluta com hostname", () => {
    expect(isUrl("https://aira.mjv.com.br/x")).toBe(true)
  })

  it("sem o 2º argumento, `requireHostname` vale false (sem host, path '//' passa)", () => {
    expect(isUrl("foo:////x")).toBe(true)
  })

  it("bloqueia protocolos perigosos", () => {
    expect(isUrl("javascript:alert(1)")).toBe(false)
    expect(isUrl("vbscript:msgbox(1)")).toBe(false)
    expect(isUrl("file:///etc/passwd")).toBe(false)
  })

  it("recusa texto com quebra de linha e texto que não é URL", () => {
    expect(isUrl("https://a.com\nhttps://b.com")).toBe(false)
    expect(isUrl("apenas texto")).toBe(false)
  })

  it("data: só passa com allowBase64 e formato de imagem", () => {
    expect(isUrl("data:image/png;base64,AAAA")).toBe(false)
    expect(isUrl("data:image/png;base64,AAAA", { requireHostname: false, allowBase64: true })).toBe(
      true
    )
    expect(isUrl("data:text/html;base64,AAAA", { requireHostname: false, allowBase64: true })).toBe(
      false
    )
  })

  it("requireHostname true derruba o caso sem hostname", () => {
    expect(isUrl("foo:////x", { requireHostname: true })).toBe(false)
  })

  it("chamadas sucessivas não vazam estado entre si", () => {
    const opts = { requireHostname: true }
    expect(isUrl("foo:////x", opts)).toBe(false)
    expect(isUrl("foo:////x")).toBe(true)
    expect(isUrl("foo:////x", opts)).toBe(false)
  })
})

describe("sanitizeUrl", () => {
  it("prefixa https quando falta protocolo", () => {
    expect(sanitizeUrl("aira.mjv.com.br")).toBe("https://aira.mjv.com.br")
  })

  it("preserva caminhos e âncoras", () => {
    expect(sanitizeUrl("/interno")).toBe("/interno")
    expect(sanitizeUrl("#topo")).toBe("#topo")
  })

  it("devolve undefined para vazio", () => {
    expect(sanitizeUrl(undefined)).toBeUndefined()
    expect(sanitizeUrl("")).toBeUndefined()
  })
})
