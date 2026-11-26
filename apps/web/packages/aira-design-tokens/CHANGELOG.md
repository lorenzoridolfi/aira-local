# @aira/design-tokens — Changelog

Histórico de mudanças do pacote de tokens. Bumps de major version (X.0.0) sinalizam **breaking changes** no preset CSS ou nos tokens (renames, deleções, alteração de semântica). Releases minor/patch agregam tokens, ajustam valores ou corrigem documentação.

## 2.3.0 — 2026-05-08

### Adicionado — `--text-h5: 18px` e `--text-h6: 14px`

Expansão da escala de heading para cobrir os tamanhos mais usados em UI inline:
- `--text-h5` (18px) — modal/feature titles, headers de drill-in.
- `--text-h6` (14px) — section titles em cards/painéis, item labels.

A escala anterior cobria apenas h1 (48px), h2 (30px), h3 (24px), h4 (20px) — adequada para landing pages, mas insuficiente para chrome de aplicação (cards, modais, panels). Auditoria em `new-ux-ui` mostrou ~20 ocorrências inline de `text-lg font-semibold` (18px) e `text-sm font-semibold` (14px) reinventando os mesmos valores fora do DS.

Pareados com `--text-h5--line-height: 1.4` e `--text-h6--line-height: 1.4` no preset Tailwind.

Não-breaking — apenas adição. Componente `Heading` em `@aira/ui` 2.4.0 ganha as variantes correspondentes.

#### Arquivos tocados
- `tailwind-preset.css` — `@theme` block, novos `--text-h5/h6` + `--line-height` paired.
- `css/variables.css` — `--text-h5/h6` em `:root` standalone.

## 2.2.0 — 2026-05-07

### Adicionado — `--text-tiny--letter-spacing: 0.05em` (pair Tailwind)

A spec em `tokens.json` (`typography.letterSpacing.tiny`) já dizia 0.05em pra texto a 10px (kbd, micro-eyebrow, sidebar headings…), mas o utility `text-tiny` no Tailwind v4 não pareava letter-spacing — exigia escrever `text-tiny tracking-wider` manual em todo lugar.

Pairing agora aplicado: `text-tiny` automaticamente recebe `letter-spacing: 0.05em`. Consumers que aplicavam `tracking-wider` manualmente podem remover (não-breaking — é o mesmo valor).

#### Arquivos tocados
- `tailwind-preset.css` — `@theme` block, pair `--text-tiny--letter-spacing`.

## 2.1.0 — 2026-05-07

### Adicionado — token `--font-mono` + utility `font-mono`

Stack de monospace do sistema (sem webfont custom). Cascata por SO:
ui-monospace → SFMono → Menlo → Monaco → Consolas → Liberation Mono →
Courier New → monospace. Tailwind v4 expõe automaticamente como `font-mono`.

Aplicações: `<code>` inline (.aira-inline-code), atalhos de teclado
(.aira-kbd), placeholders `{{var}}` em editores de e-mail, IDs/hashes
em painéis admin, senhas temporárias, tabular nums.

Não-breaking — antes `font-mono` resolvia pro fallback do Tailwind padrão
(que já era system mono). Agora é canônico no DS, com semântica documentada
e pareado com `--font-dm-sans` / `--font-inter`.

#### Arquivos tocados

- `tailwind-preset.css` — `--font-mono` no bloco `@theme`.
- `css/variables.css` — `--font-mono` no `:root` standalone.

## 2.0.0 — 2026-05-07

### BREAKING — Classes `.tabs-list-*` e `.tabs-trigger-*` renomeadas

Sincronização com `@aira/ui` 2.0.0, que renomeou as variantes do componente `Tabs`. As classes utilitárias do preset (consumidas por usuários sem React) seguem a mesma nomenclatura.

| Antes | Depois |
|---|---|
| `.tabs-list-default` | `.tabs-list-tray` |
| `.tabs-trigger-default` | `.tabs-trigger-tray` |
| `.tabs-list-line` | `.tabs-list-underline` |
| `.tabs-trigger-line` | `.tabs-trigger-underline` |
| `.tabs-list-button` | `.tabs-list-ghost` |
| `.tabs-trigger-button` | `.tabs-trigger-ghost` |

> ⚠️ A classe `.tabs-trigger-ghost` em v2 representa o desenho que era **`button`** em v1. Se você tinha algo chamado `tabs-*-ghost` em v1, precisa virar `tabs-*-text` (e teria que adicionar manualmente — não há classe utilitária para essa variante hoje, só via CVA do `@aira/ui`).

#### Migração

```bash
# rename utilitário (sem dependência circular — nomes não colidem)
git ls-files '*.css' '*.html' '*.tsx' | xargs sed -i \
  -e 's/tabs-list-default/tabs-list-tray/g' \
  -e 's/tabs-trigger-default/tabs-trigger-tray/g' \
  -e 's/tabs-list-line/tabs-list-underline/g' \
  -e 's/tabs-trigger-line/tabs-trigger-underline/g' \
  -e 's/tabs-list-button/tabs-list-ghost/g' \
  -e 's/tabs-trigger-button/tabs-trigger-ghost/g'
```

PowerShell:

```powershell
Get-ChildItem -Path . -Recurse -Include *.css,*.html,*.tsx |
  ForEach-Object {
    (Get-Content $_) `
      -replace 'tabs-list-default','tabs-list-tray' `
      -replace 'tabs-trigger-default','tabs-trigger-tray' `
      -replace 'tabs-list-line','tabs-list-underline' `
      -replace 'tabs-trigger-line','tabs-trigger-underline' `
      -replace 'tabs-list-button','tabs-list-ghost' `
      -replace 'tabs-trigger-button','tabs-trigger-ghost' |
    Set-Content $_
  }
```

#### Por quê

Os nomes antigos misturavam intent com fallback (`default`, `button`). Os novos refletem o desenho visual (`tray`, `underline`, `ghost`). Detalhes da motivação no CHANGELOG do `@aira/ui` v2.0.0.

#### Arquivos tocados

- `tailwind-preset.css` — `@layer components` blocks `.tabs-*` renomeados.
