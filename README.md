# Lastro

Finanças da casa e investimentos da família, num app só. Web app instalável no iPhone e no Mac, com dados compartilhados entre os membros da casa e sincronizados em tempo real.

## O que faz

**Dia a dia**
- Lançamentos de receitas, despesas e transferências, com categorias e subcategorias, situação (pendente/concluído), observações e busca.
- Parcelamentos (o total ou o valor da parcela, com centavos distribuídos como os bancos fazem) e recorrências, com edição de "este e os próximos".
- Cartões de crédito: a fatura é calculada pelo fechamento e pelo vencimento, há histórico de faturas, separação por cartão adicional, limite comprometido e "marcar fatura como paga".
- Contas, com saldo atual e saldo previsto. O saldo inicial é ajustado a partir do saldo real informado.
- Orçamento por categoria, mostrando o mínimo, a média e o máximo dos últimos 12 meses, com sugestão automática pela média.
- Planejamento: projeção de saldo em 6, 12 ou 24 meses (parcelas restantes, recorrências e média de gastos variáveis), contas a pagar e a receber com atrasos, e lançamento das recorrências do próximo mês.
- Metas com aportes e o valor mensal necessário para chegar no prazo.
- Categorização automática aprendida com o histórico, além de regras manuais (que também renomeiam).

**Conciliação**
- Você solta o PDF da fatura ou do extrato do Santander (ou um OFX/CSV de qualquer banco) e o app aponta: o que falta lançar, o que tem valor diferente (centavos de parcela, câmbio, reajuste), o que está no app mas não no documento, e a diferença total explicada.
- Os faltantes são adicionados com categoria sugerida, e os valores divergentes são ajustados com um clique.

**Investimentos**
- Ações, FIIs, ETFs, BDRs, stocks, cripto, Tesouro, CDB, LCI/LCA, debêntures, fundos e previdência.
- Preço médio, resultado realizado e não realizado, proventos e rentabilidade por ativo e por titular.
- Cotações automáticas (brapi.dev) e CDI de 12 meses (Banco Central).
- Alocação ARCA (Ações BR · Real estate · Caixa · Internacional) comparada com a meta, e sugestão de aporte que distribui sem vender.
- Proventos por mês e por ativo, com yield on cost.
- Resumo mensal de vendas para o IR (isenção de R$ 20 mil em ações, 20% em FIIs).
- Importação da Movimentação e da Negociação da Área do Investidor B3.

**Recursos inteligentes**
- Lançamento rápido com IA: você escreve, fala ou fotografa a nota fiscal, e o formulário vem preenchido (valor, data, estabelecimento, categoria, cartão e parcelas).
- Assistente que responde perguntas sobre orçamento, faturas, contas a vencer, gastos da semana e carteira, usando só os seus dados.
- Alertas de orçamento (80% e 95%) e lembrete semanal por e-mail com as contas a vencer, as atrasadas e as categorias estouradas.
- Indicadores do Banco Central (SELIC, CDI, IPCA 12m) e grau de independência financeira (proventos + aluguéis ÷ despesa média).
- Simuladores de financiamento SAC × Price, com amortização extra.

**Controle**
- Pendências em calendário (vencido, hoje, próximos 7 e 30 dias), pago × a pagar e recebido × a receber.
- Análises: balanço do mês (despesas ÷ receitas, realizado × planejado, % de cada categoria sobre a receita, detalhe por subcategoria, gastos por cartão), visão anual e matriz de planejamento e controle (categorias × meses, com saldo mensal e acumulado).
- Constância semanal, anotações do mês, modo "esconder valores" e tema claro, escuro ou automático.
- Verificação em duas etapas (TOTP) e exclusão de dados.

**Importação e saída**
- Histórico do Meu Planner Financeiro (cria contas, cartões e categorias), B3, OFX, CSV e a planilha Data/Descrição/Valor. Reimportar o mesmo arquivo não duplica nada, e a detecção de duplicados (rigorosa, padrão ou ampla) evita lançar de novo o que já existe.
- Exportação em Excel no mesmo layout do Meu Planner e backup completo em JSON.

## Como colocar no ar

### 1. Supabase (banco e login)
1. Em supabase.com, crie o projeto `lastro` na região São Paulo.
2. Abra **SQL Editor → New query** e rode, nesta ordem, `supabase/migrations/0001_init.sql` e `0002_premium.sql`.
3. Em **Authentication → Sign In / Providers → Email**, deixe "Confirm email" ligado (recomendado).
4. Em **Authentication → URL Configuration**, coloque em **Site URL** o endereço da Vercel (passo 2).
5. Em **Project Settings → API**, copie o **Project URL** e a chave **anon public**.

### 2. Vercel (hospedagem)
1. Em vercel.com, use **Add New → Project** e importe o repositório `lastro` do GitHub.
2. Framework: Vite (detectado automaticamente).
3. Em **Environment Variables**, configure:
   - `VITE_SUPABASE_URL`: Project URL
   - `VITE_SUPABASE_ANON_KEY`: chave anon public
   - `BRAPI_TOKEN`: token da brapi.dev (fica só no servidor)
   - `ANTHROPIC_API_KEY`: opcional, liga o lançamento com IA e o assistente (console.anthropic.com)
   - `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `CRON_SECRET`: opcionais, ligam o lembrete semanal por e-mail (resend.com). O `CRON_SECRET` pode ser qualquer texto longo; a Vercel o envia sozinha para o cron.
4. Clique em **Deploy**.

### 3. Primeiro uso
1. Abra o endereço, crie sua conta e depois **Criar a casa**.
2. Em **Importar**, solte o `lancamentos_*.xlsx` exportado do Meu Planner.
3. Em **Ajustes**, informe o saldo atual de cada conta e confira os dias de fechamento e vencimento dos cartões.
4. Mande o **código de convite** (em Ajustes) para quem vai dividir a casa com você.
5. No iPhone, abra no Safari e use **Compartilhar → Adicionar à Tela de Início**.

## Desenvolvimento

```bash
cp .env.example .env.local   # preencha
npm install
npm run dev                  # http://localhost:5173 (as rotas /api só rodam com `vercel dev`)
npm test
```

Stack: Vite + React + TypeScript · Supabase (Postgres, Auth, Realtime, RLS por casa) · funções serverless na Vercel (`/api`) · SheetJS · pdf.js.
