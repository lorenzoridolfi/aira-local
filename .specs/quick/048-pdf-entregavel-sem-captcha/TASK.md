# 048 — PDF do entregável saía com o selo do reCAPTCHA

**Problema:** em `/canvas/:id/entregavel`, "Baixar → PDF" usa `printDeliverable`
(`apps/web/src/features/aira-squad/components/readout-print.tsx`) + o bloco
`@media print` de `apps/web/src/index.css`. O CSS só escondia `#root`; o selo do
reCAPTCHA v3 (`.grecaptcha-badge`, injetado pelo `GoogleReCaptchaProvider` como
filho direto do `<body>`, `position: fixed`) saía no PDF.

**Feito quando:** no modo `readout-printing`, só `.readout-print-host` imprime;
nenhum outro filho do `<body>` (selo do captcha, portais) aparece no PDF.
