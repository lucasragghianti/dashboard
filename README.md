# Traffic Funnel Dashboard

Dashboard estática para GitHub Pages que cruza:

- `Queries | Meta-Ads 📢`
- `Queries | YouTube-Ads 📢`
- `Leads`

## Como funciona

- `scripts/build-data.mjs` lê as planilhas do Google Sheets em modo somente leitura.
- O build gera `docs/data/dashboard-data-<timestamp>.json` e `docs/data/manifest.json`.
- `docs/` contém a aplicação estática publicada no GitHub Pages.
- `.github/workflows/build-pages.yml` faz rebuild e deploy no Pages.

## Regras aplicadas

- Meta Ads recebe imposto de `1.1385`.
- Google Ads permanece sem imposto.
- A aba geral soma `Meta com imposto + Google sem imposto`.
- Leads de tráfego são atribuídos por `utm_source`, `utm_campaign`, `utm_term` e `utm_content`.

## Trigger remoto

O workflow aceita `repository_dispatch` com o tipo `refresh-dashboard`, além de `workflow_dispatch` e `schedule`.
