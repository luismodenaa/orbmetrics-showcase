# OrbMetrics

A OrbMetrics foi desenvolvida para reunir vendas, publicidade e resultados financeiros para vendedores de marketplace. O projeto foi descontinuado e este repositório apresenta o código-fonte como estudo de caso.

Esta edição pública começa em **um commit novo**, criado a partir de uma cópia revisada do código. Os commits, branches, issues e pull requests do projeto original ficaram no repositório privado. A documentação interna da pasta `docs` não faz parte desta edição.

## Código

| Caminho | Conteúdo |
| --- | --- |
| [apps/web](apps/web) | Aplicação Next.js, painéis e componentes de interface |
| [apps/api](apps/api) | API HTTP em NestJS |
| [apps/workers](apps/workers) | Processamento assíncrono e tarefas agendadas |
| [core](core) | Domínio, persistência com Prisma e consultas analíticas |
| [tests](tests) | Testes de backend, web e preview visual |

A cópia exclui históricos, dados de produção, configurações de deploy, capturas antigas e a implementação privada de roteamento para o Mercado Livre. A análise externa de posicionamento fica indisponível nesta edição.

## Explorar a interface com dados fictícios

Use a versão do Node indicada em [`.nvmrc`](.nvmrc).

```bash
npm ci --ignore-scripts
npm --workspace @orbmetrics/web run preview:visual
```

Com o preview em execução, abra [Análise de Vendas](http://127.0.0.1:4173/?component=sales-reference&theme=dark) ou [Curva ABC](http://127.0.0.1:4173/?component=abc-reference&theme=light). O preview usa os componentes do produto e roda sem conta, banco ou integração externa.

© 2026 Luis Modena. Todos os direitos reservados. Consulte [LICENSE](LICENSE). Dependências e marcas de terceiros permanecem sob seus respectivos termos.
