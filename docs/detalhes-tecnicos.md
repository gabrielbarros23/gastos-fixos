# Detalhes técnicos

Complemento do [README](../README.md), para quem quiser ver as decisões e a organização do projeto mais a fundo.

[Arquitetura](#arquitetura) · [Decisões técnicas](#decisões-técnicas) · [Modelo de dados](#modelo-de-dados) · [Testes](#testes) · [API](#api) · [Deploy](#deploy) · [Estrutura do repositório](#estrutura-do-repositório) · [Próximos passos](#próximos-passos)

## Arquitetura

```mermaid
flowchart LR
    SPA["Frontend<br/>React + TanStack Query"]
    HTTP["API NestJS<br/>controllers · services · domínio"]
    R[("Redis<br/>filas BullMQ")]
    W["Workers BullMQ<br/>mesmo processo da API"]
    MAIL["E-mail<br/>SMTP · Mailpit em dev"]
    PG[("PostgreSQL")]

    SPA -- "REST /api<br/>Bearer + cookie httpOnly" --> HTTP
    HTTP -- enfileira --> R
    R -- jobs agendados --> W
    W -- lembretes --> MAIL
    HTTP -- Prisma --> PG
    W -- Prisma --> PG
```

A API é um monolito modular: cada recurso é um módulo Nest (controller, service e DTOs), com acesso a dados direto pelo Prisma, sem uma camada de repositório a mais. As regras que envolvem tempo e dinheiro ficam em `domain/`, sem dependência de Nest nem de banco: o service carrega os dados, o domínio calcula e o DTO monta a resposta.

Os workers do BullMQ rodam no mesmo processo da API. Como o agendamento fica no Redis, a varredura diária de lembretes roda uma única vez, mesmo com várias instâncias no ar.

## Decisões técnicas

### 1. Um gasto é uma regra, e os vencimentos são calculados

A tabela `expenses` guarda a regra: frequência, intervalo, primeiro vencimento e fim. Os vencimentos de qualquer período são calculados quando o calendário pede. Consultar 2030 custa o mesmo que consultar o mês atual, e nenhum job precisa "gerar" meses futuros. Só o que é **fato** vai para o banco: pagamentos e lembretes enviados, identificados pela chave natural `(expense_id, due_date)`.

- O cálculo sempre parte do dia âncora: um gasto do dia 31 vence em 31/01, 28/02 e **31/03**, em vez de ficar preso no dia 28.
- O primeiro vencimento de um período é encontrado direto, em O(1), sem percorrer a série desde o início.

### 2. No cartão de crédito, conta o mês em que a fatura vence

Cada cartão de crédito tem dia de fechamento e de vencimento. Uma compra feita antes do fechamento entra na fatura daquele mês; no dia do fechamento ou depois, na seguinte. O calendário e o resumo contam a compra no mês em que **a fatura vence**, que é quando o dinheiro sai da conta.

| Cartão que fecha dia 25 e vence dia 5 | Fatura | Conta em |
|---|---|---|
| Compra em 10/10 | fecha 25/10, vence 05/11 | novembro |
| Compra em 28/10 | fecha 25/11, vence 05/12 | dezembro |

- A regra é uma função pura em [`credit-card.ts`](../backend/src/domain/credit-card.ts), testada para **todos os dias de dois anos** em cinco ciclos de cartão, inclusive fechamento no dia 31 e ano bissexto.
- Uma compra no cartão só fica "atrasada" depois que a fatura vence, e a fatura inteira pode ser marcada como paga de uma vez.

### 3. Mudanças valem a partir de uma data

Valor e forma de pagamento são históricos com data de vigência (`expense_amounts` e `expense_payment_methods`). Trocar a Netflix do Nubank para o PicPay em junho é inserir uma linha vigente desde junho: os meses anteriores continuam no Nubank. Uma única função genérica (`recordAt`) responde "o que valia nesta data?" para os dois históricos.

A API também separa **reajuste** de **correção**. No reajuste, o preço mudou a partir de uma data e o passado fica como estava. Na correção, o valor estava errado desde o início, e o passado é corrigido junto.

### 4. Autenticação com refresh token rotativo

- **Access token:** JWT de 15 minutos, enviado no header `Authorization` e guardado só em memória no frontend. Ele nunca vai para o `localStorage`, que um ataque XSS conseguiria ler.
- **Refresh token:** valor aleatório de 256 bits, em cookie `httpOnly` e `SameSite=Strict`, enviado só para `/api/auth`. O banco guarda apenas o hash SHA-256.
- **Rotação com detecção de reuso:** cada uso revoga o token e emite outro da mesma família. Se um token já usado reaparece, alguém pode ter uma cópia dele, e a família inteira é revogada. Duas requisições simultâneas com o mesmo token são resolvidas por um `UPDATE` condicional.
- **Outras proteções:** guard global (toda rota é protegida, a menos que seja marcada com `@Public()`), limite de 5 tentativas por minuto no login, comparação com um hash falso quando o e-mail não existe (o tempo de resposta não revela quem tem conta) e 404, em vez de 403, para recursos de outro usuário.

```mermaid
sequenceDiagram
    autonumber
    participant N as Navegador
    participant X as Atacante com cópia do token A
    participant A as API

    N->>A: POST /api/auth/refresh (token A)
    A->>A: revoga A e emite B, da mesma família
    A-->>N: novo access token + cookie com o token B
    X->>A: POST /api/auth/refresh (token A, já usado)
    A->>A: reuso detectado: revoga a família inteira
    A-->>X: 401
    N->>A: POST /api/auth/refresh (token B)
    A-->>N: 401: volta ao login, e o atacante também perde o acesso
```

### 5. Lembretes por e-mail confiáveis

- Um **job scheduler** do BullMQ (cron + fuso horário) dispara a varredura todo dia às 8h.
- A varredura só enfileira: um job por vencimento em aberto dentro da antecedência escolhida pelo usuário. Assim, cada e-mail tem as próprias tentativas (até 5, com backoff exponencial), e um SMTP instável não obriga a refazer a varredura.
- **Idempotência em duas camadas:** o `jobId` determinístico transforma duas varreduras no mesmo dia em um único job, e a tabela `reminder_logs`, com chave única `(expense_id, due_date)`, é o registro permanente de que o lembrete já saiu. Há um limite: se o processo cair entre o SMTP aceitar o e-mail e o banco gravar o envio, a nova tentativa manda de novo. Não existe "exatamente uma vez" com um servidor externo.
- Antes de enviar, o worker confere tudo de novo, porque o usuário pode ter pago ou desligado os lembretes depois da varredura. O envio é limitado a 10 e-mails por segundo.
- Uma fila de manutenção apaga os refresh tokens expirados todo dia às 3h.

### 6. Dinheiro e datas sem armadilhas

- Valores em **centavos inteiros** (R$ 55,90 = `5590`), nunca em ponto flutuante.
- Vencimentos são datas de calendário: coluna `date` no banco e o tipo `CalendarDate` no código, com toda a aritmética em UTC. O fuso só entra para responder "que dia é hoje em São Paulo?", por meio de um relógio injetável (`Clock`) que os testes conseguem fixar.

### 7. O banco garante as regras

- **CHECK constraints** escritas à mão nas migrations. Alguns exemplos: cartão de crédito sempre tem fechamento e vencimento, os últimos dígitos só existem em cartões, e o fim de um gasto nunca vem antes do início.
- **Índice único sem diferenciar maiúsculas** em categorias e formas de pagamento, e `RESTRICT` para impedir excluir as que estão em uso.
- **Conflitos detectados pela própria constraint** e convertidos em 409, sem o "consulta antes de inserir", que está sujeito a condição de corrida.
- **IDs UUIDv7:** não dá para enumerá-los e, por serem ordenados no tempo, indexam melhor que o v4.

### 8. Validação e erros padronizados

- As variáveis de ambiente são validadas na inicialização, e a API não sobe com configuração inválida.
- `ValidationPipe` global com `whitelist` e `forbidNonWhitelisted`: um campo desconhecido gera erro 400, em vez de ser ignorado em silêncio.
- Um filtro global devolve todo erro no mesmo formato, com os erros por campo:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Dados inválidos",
  "details": [{ "field": "closingDay", "message": "Informe o dia de fechamento da fatura" }],
  "path": "/api/payment-methods",
  "timestamp": "2026-10-14T23:45:16.251Z"
}
```

### 9. Frontend

- **Sessão renovada sem o usuário perceber:** ao receber 401, o axios renova o token e repete a requisição. Se várias requisições falham juntas, todas esperam a mesma renovação; sem isso, a detecção de reuso derrubaria a própria sessão.
- TanStack Query para os dados do servidor, e React Hook Form com Zod espelhando as validações da API.
- Calendário e gráficos feitos à mão com CSS Grid e styled-components, sem bibliotecas de componentes ou de gráficos. Tema claro e escuro, modais com `<dialog>` nativo e carregamento de cada página sob demanda.

## Modelo de dados

```mermaid
erDiagram
    users ||--o{ refresh_tokens : "sessões"
    users ||--o{ categories : "cria"
    users ||--o{ payment_methods : "cadastra"
    users ||--o{ expenses : "possui"
    categories ||--o{ expenses : "agrupa"
    expenses ||--o{ expense_amounts : "valor por vigência"
    expenses ||--o{ expense_payment_methods : "forma por vigência"
    payment_methods |o--o{ expense_payment_methods : "usada em"
    expenses ||--o{ payments : "pagamentos"
    expenses ||--o{ reminder_logs : "lembretes enviados"

    refresh_tokens {
        text token_hash UK "SHA-256"
        uuid family_id "cadeia de rotação"
        timestamptz revoked_at
    }
    payment_methods {
        enum type "crédito, débito, Pix..."
        int closing_day "só crédito"
        int due_day "só crédito"
        text last_digits "4 dígitos, só cartões"
    }
    expenses {
        enum frequency "semanal, mensal, anual"
        int interval
        date start_date "dia âncora"
        date end_date
        int installment_count
        date deactivated_at
    }
    expense_amounts {
        int amount_cents
        date effective_from
    }
    expense_payment_methods {
        uuid payment_method_id "null = sem forma"
        date effective_from
    }
    payments {
        date due_date "qual vencimento"
        int paid_amount_cents
        date paid_at
    }
    reminder_logs {
        date due_date
        enum status "PENDING ou SENT"
    }
```

O schema completo, com os comentários de cada campo, está em [`backend/prisma/schema.prisma`](../backend/prisma/schema.prisma).

## Testes

- **Unitários do backend** (`backend/src/**/*.spec.ts`): ficam ao lado do código e cobrem o domínio (aritmética de datas, recorrência, fatura de cartão, históricos e totais), a validação das variáveis de ambiente, os dados da conta demo e o texto do e-mail. Não usam banco.
- **End-to-end do backend** (`backend/test/*.e2e-spec.ts`): sobem a aplicação inteira, com a mesma configuração usada em produção, contra um banco separado (`gastos_test`), Redis e Mailpit. Limpam as tabelas entre um teste e outro e conferem os e-mails pela API HTTP do Mailpit.
- **Unitários do frontend** (`frontend/src/lib/*.test.ts`): formatação de dinheiro, datas e textos.

## API

- **Swagger** em `http://localhost:3000/api/docs`, gerado a partir dos DTOs e dos comentários do código pelo plugin do Nest.
- **Coleção do Insomnia** em [`docs/insomnia/gastos-fixos.json`](insomnia/gastos-fixos.json), com 40 requisições. Os scripts guardam o token e os IDs criados para as requisições seguintes, e cada requisição tem uma descrição dos erros que dá para provocar.

Todas as rotas têm o prefixo `/api`:

| Recurso | Rotas |
|---|---|
| Autenticação | `POST /auth/register` · `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` |
| Usuário | `GET /users/me` · `PATCH /users/me` |
| Categorias | `GET /categories` · `POST /categories` · `PATCH /categories/:id` · `DELETE /categories/:id` |
| Formas de pagamento | `GET /payment-methods` · `POST /payment-methods` · `PATCH /payment-methods/:id` · `DELETE /payment-methods/:id` |
| Gastos | `GET /expenses` · `POST /expenses` · `GET /expenses/:id` · `PATCH /expenses/:id` · `DELETE /expenses/:id` · `POST /expenses/:id/deactivate` · `POST /expenses/:id/activate` |
| Histórico de valores | `GET /expenses/:expenseId/amounts` · `POST /expenses/:expenseId/amounts` · `PATCH /expenses/:expenseId/amounts/:amountId` · `DELETE /expenses/:expenseId/amounts/:amountId` |
| Histórico de forma de pagamento | `GET /expenses/:expenseId/payment-methods` · `POST /expenses/:expenseId/payment-methods` · `PATCH /expenses/:expenseId/payment-methods/:assignmentId` · `DELETE /expenses/:expenseId/payment-methods/:assignmentId` |
| Calendário e resumo | `GET /occurrences?from=&to=` · `GET /summary?month=` |
| Pagamento de um vencimento | `PUT /expenses/:expenseId/occurrences/:dueDate/payment` · `DELETE /expenses/:expenseId/occurrences/:dueDate/payment` |
| Pagamento de uma fatura | `PUT /payment-methods/:paymentMethodId/invoices/:dueDate/payment` · `DELETE /payment-methods/:paymentMethodId/invoices/:dueDate/payment` |
| Lembretes (só fora de produção) | `POST /reminders/run` |
| Saúde | `GET /health` |

## Deploy

O deploy de demonstração usa os planos gratuitos do [Render](https://render.com), com os serviços descritos em [`render.yaml`](../render.yaml), e do [Neon](https://neon.com), para o PostgreSQL.

- **Uma imagem só:** o [`Dockerfile`](../Dockerfile) compila o frontend e a API, e a própria API entrega o site. Com tudo na mesma origem, o cookie do refresh token funciona sem CORS.
- **Migrations ao subir:** o contêiner aplica as que faltam antes de iniciar a API. Se uma falhar, a API não sobe.
- **Conta demo sempre em dia:** com `DEMO_MODE=true`, um job diário recria a conta demo e desfaz o que os visitantes mudaram. Os lembretes passam pela fila, mas os e-mails não são enviados, porque qualquer visitante pode se cadastrar com o e-mail de outra pessoa.
- **Limite por visitante:** atrás do proxy do Render, a API não vê o IP de quem acessa. `CLIENT_IP_HEADER` diz em qual header ele vem; sem isso, as 5 tentativas de login por minuto seriam divididas entre todo mundo.
- **Primeiro acesso lento:** no plano gratuito, o serviço dorme após 15 minutos sem visitas e leva cerca de um minuto para acordar.

Para publicar uma cópia, crie um banco no Neon e, no Render, um Blueprint a partir do repositório. Ele pede só a `DATABASE_URL`: use a connection string direta do Neon, sem connection pooling.

## Estrutura do repositório

```text
gastos-fixos/
├── backend/
│   ├── prisma/              schema, migrations (com CHECK constraints) e seed da conta demo
│   ├── src/
│   │   ├── domain/          regras puras: datas, recorrência, fatura, históricos e totais
│   │   ├── auth/            login, refresh token rotativo e guard JWT
│   │   ├── expenses/        gastos e seus históricos de valor e de forma de pagamento
│   │   ├── occurrences/     calendário, resumo e faturas
│   │   ├── reminders/       agendamento e workers dos lembretes (BullMQ)
│   │   ├── mail/            envio por SMTP e template do e-mail
│   │   ├── demo/            dados da conta demo e recriação diária no deploy
│   │   ├── categories/  payment-methods/  payments/  users/
│   │   └── common/  config/  prisma/
│   └── test/                testes end-to-end (Supertest + infraestrutura real)
├── frontend/
│   └── src/
│       ├── api/             cliente HTTP, renovação de sessão e hooks do TanStack Query
│       ├── features/        calendário, resumo, gastos, carteira, categorias e ajustes
│       └── components/  lib/  styles/
├── docs/                    este documento e a coleção do Insomnia
├── docker-compose.yml       PostgreSQL, Redis e Mailpit para o ambiente local
├── Dockerfile               imagem do deploy: a API com o build do frontend
└── render.yaml              serviços do deploy no Render
```

## Próximos passos

- [ ] Deploy com Docker, usando PostgreSQL e Redis gerenciados
- [ ] CI no GitHub Actions rodando lint, tipos e todos os testes
- [ ] Lembrete por fatura ("a fatura do Nubank vence amanhã · R$ 271,90")
- [ ] Parcelamento informando o valor total, com a sobra de centavos na primeira parcela
