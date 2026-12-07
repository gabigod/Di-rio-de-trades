# Diário de Trades

App Android (APK) para registrar e analisar trades em R, com visual preto AMOLED. Tudo fica guardado no aparelho.

## O que o app faz

- **Painel:** curva de resultado, indicadores do período, posições em andamento, proteção de perda do dia/semana, calendário colorido por dia (com soma da semana), leitura rápida de setups/disciplina, últimas fotos e últimos trades.
- **Trades fechados e em aberto:** registre a entrada antes de fechar (com direção inferida por entrada/stop e R:R planejado) e use **Fechar trade** quando sair. Posições abertas não distorcem winrate, curva de R nem drawdown.
- **Formulário seguro e rápido:** sinal de R sempre coerente com Ganho/Perda, atalhos de R usuais, validação inline (stop do lado errado, datas, R vazio), **rascunho automático** (incluindo fotos) e aviso antes de descartar alterações. Aceita foto da galeria, print colado ou link do TradingView.
- **Trades:** lista ou **galeria de fotos** (1 ou 2 colunas), busca com limpeza rápida, filtros visíveis e removíveis (situação, setup, fotos, estratégia, categoria), ordenação (recentes, antigos, maior/menor R), edição rápida no topo do detalhe e **Desfazer** ao apagar.
- **Fotos de verdade:** cada trade aceita várias fotos (entrada, saída, setup). Os prints do histórico já vêm dentro do app. Toque na foto para ampliar com pinça, duplo toque e arrastar para fechar.
- **Gestão de risco sem contas:** risco normal (%) com multiplicadores para Setup A/B/C (e conferência do risco usado no trade) e limites pessoais de perda diária e semanal em R, com alerta no Painel.
- **Estatísticas:** quatro abas (Resumo, Tempo, Setups, Disciplina) com curva de capital, queda desde o pico, distribuição dos R, calendário mensal, dia da semana, expectativa móvel, evolução por estratégia, melhores e piores ativos, confluências, custo dos erros, plano × execução (alvo planejado × saída real), aderência ao risco, sequências e o que ficou na mesa. Todo gráfico tem uma tabela equivalente.
- **Backup e planilha:** salvar/restaurar backup completo (com fotos) ou leve, aviso de backup antigo e **exportação CSV** pronta para Excel em português. Backups de versões anteriores continuam funcionando (dados antigos de contas são ignorados com segurança).

## Como gerar o APK

A cada push no branch `main`, o GitHub Actions roda os testes, compila e publica o APK em **Releases** (`DiarioDeTrades.apk`) usando a versão do `package.json` (ex.: `v0.4.0`). Baixe no celular e instale. As versões novas instalam por cima, sem perder os dados (o APK é sempre assinado com a mesma chave).

## Desenvolvimento

```bash
npm install
npm run dev     # navegador
npm test        # testes das estatísticas, risco, migração e CSV
npm run build   # build web de produção
npm run sync    # monta e copia para o projeto Android
```

Fotos do histórico: `public/photos/<id>.webp` (e `<id>_t.webp`, miniatura), ligadas aos trades por `src/seedPhotos.json`.
