# @aira/ui — Migration guide

Guia de upgrade entre versões com breaking changes. Cada seção tem mapping table, comando de busca pra localizar usos no consumer, e estratégia de update.

---

## Tabs (2.0.0)

A v2.0.0 renomeia todas as variantes do `Tabs`, troca o default, dropa `size="lg"` e introduz `outline`.

### Mapeamento

| v1 | v2 | Nota |
|---|---|---|
| `<TabsList variant="default">` | `<TabsList variant="tray">` | Mesmo desenho (segmented). |
| `<TabsList variant="button">` | `<TabsList variant="ghost">` | Mesmo desenho. **Atenção**: `ghost` mudou de significado. |
| `<TabsList variant="line">` | `<TabsList variant="underline">` | Mesmo desenho (sublinhada). |
| `<TabsList variant="ghost">` | `<TabsList variant="text">` | Mesmo desenho (só texto). |
| `<TabsList>` _(sem variant)_ | `<TabsList variant="tray">` _(se quiser preservar)_ | Default agora é `ghost`. Adicione `variant="tray"` explicitamente onde dependia do default antigo. |
| `<TabsList size="lg">` | `<TabsList size="md">` | `lg` removido. Migre pra `md`. |
| _(N/A)_ | `<TabsList variant="outline">` | Nova variante: ghost com border-foreground/20. |

### Como localizar os usos

```bash
# Linux / macOS / Git Bash
rg -n 'TabsList[^>]*variant="(default|button|line|ghost)"' src/

# PowerShell (Windows)
Get-ChildItem -Path src -Recurse -Include *.tsx,*.ts |
  Select-String -Pattern 'TabsList[^>]*variant="(default|button|line|ghost)"'

# Sem variant explícito (caía no default → vai cair em 'ghost' agora)
rg -n 'TabsList(?![^>]*variant=)' -P src/
```

### Como atualizar

A renomeação tem **dependência circular** (`button → ghost`, `ghost → text`) — não dá pra rodar um `sed` simples. Use o pipeline com placeholder:

```bash
# Linux / macOS / Git Bash — assume scope src/ e arquivos .ts/.tsx
find src -type f \( -name "*.tsx" -o -name "*.ts" \) | while read f; do
  sed -i \
    -e 's/\(<TabsList[^>]*variant="\)button"/\1__GHOST_NEW__"/g' \
    -e 's/\(<TabsList[^>]*variant="\)ghost"/\1text"/g' \
    -e 's/\(<TabsList[^>]*variant="\)__GHOST_NEW__"/\1ghost"/g' \
    -e 's/\(<TabsList[^>]*variant="\)default"/\1tray"/g' \
    -e 's/\(<TabsList[^>]*variant="\)line"/\1underline"/g' \
    -e 's/\(<TabsList[^>]*size="\)lg"/\1md"/g' \
    "$f"
done
```

```powershell
# PowerShell — mesma lógica com placeholder pra evitar ghost→text→ghost
Get-ChildItem -Path src -Recurse -Include *.tsx,*.ts | ForEach-Object {
  $c = Get-Content $_.FullName -Raw
  $c = $c `
    -replace '(<TabsList[^>]*variant=")button"', '$1__GHOST_NEW__"' `
    -replace '(<TabsList[^>]*variant=")ghost"',  '$1text"' `
    -replace '(<TabsList[^>]*variant=")__GHOST_NEW__"', '$1ghost"' `
    -replace '(<TabsList[^>]*variant=")default"', '$1tray"' `
    -replace '(<TabsList[^>]*variant=")line"', '$1underline"' `
    -replace '(<TabsList[^>]*size=")lg"', '$1md"'
  Set-Content -Path $_.FullName -Value $c -NoNewline
}
```

⚠️ Os patterns acima escopam pelo `<TabsList ...>` na mesma linha — não tocam em `Button variant="ghost"` ou outros componentes que reusam essas keys. Se algum `TabsList` quebra a tag em múltiplas linhas (`<TabsList\n  variant="..."`), rode o regex em modo multiline ou ajuste manual.

### Checklist de validação pós-migração

- [ ] `tsc --noEmit` passa (o tipo `TabsListVariant` agora é `'tray' | 'ghost' | 'outline' | 'underline' | 'text'` — qualquer string antiga vira erro).
- [ ] `<TabsList>` sem `variant=` foi auditado: o que dependia do tray antigo precisa de `variant="tray"` explícito agora.
- [ ] Sem usos de `size="lg"` restantes.
- [ ] Visualmente: tabs renderizam idênticas pré/pós (mesmo desenho, só nome trocado) — exceto onde o default foi alterado.

### Não vai quebrar

- O comportamento Radix (`onValueChange`, `value`, etc.) não mudou.
- `TabsContent` não tem variantes renomeadas.
- Sizes `xs`, `sm`, `md` mantêm todas as classes/paddings de v1.
- `shape="pill"` continua funcionando nas variantes `tray`, `ghost`, `outline`.
