<div align="center">

# Gastos Fixos

**Saiba quanto cada cartão, Pix e débito automático vai tirar da sua conta em cada mês.**

<img src="https://img.shields.io/badge/Node.js-22%2B-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22+">
<img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6">
<img src="https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white" alt="NestJS 12">
<img src="https://img.shields.io/badge/Prisma-7-2D3748?logo=prisma&logoColor=white" alt="Prisma 7">
<img src="https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 17">
<img src="https://img.shields.io/badge/BullMQ-Redis_7-DC382D?logo=redis&logoColor=white" alt="BullMQ com Redis 7">
<img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black" alt="React 19">

</div>

## Sobre

Gastos fixos saem por caminhos diferentes: o aluguel no Pix automático, uma assinatura no cartão, o plano de saúde no débito em conta. Saber o total do mês é fácil. Difícil é saber **quanto sai de cada lugar**, principalmente no cartão de crédito, em que uma compra do dia 28 pode só pesar na fatura de dois meses depois.

O usuário cadastra a regra de cada gasto, e a aplicação:

- monta o **calendário** do mês, com cada fatura no dia em que ela vence;
- mostra **quanto cada forma de pagamento cobra** no mês e a projeção dos 6 seguintes;
- guarda o **histórico** de reajustes e de trocas de cartão, sem alterar os meses anteriores;
- envia **lembretes por e-mail** antes de cada vencimento.

É um projeto pessoal de portfólio, full-stack, com foco no backend.

Desenvolvi este projeto com apoio de IA (Claude), que escreveu a maior parte do código. A ideia e as decisões de produto são minhas, como acompanhar os gastos por forma de pagamento e contar o cartão pela fatura.

## Telas

**Calendário:** o que sai da conta em cada dia, com a fatura no dia em que ela vence.

![Calendário de dezembro de 2026 com gastos e faturas em cada dia](docs/imagens/calendario.png)

**Resumo:** quanto cada forma de pagamento cobra no mês e a projeção dos 6 seguintes.

![Resumo do mês por forma de pagamento e por categoria, com a projeção dos próximos 6 meses](docs/imagens/resumo.png)

## Stack

| Camada | Tecnologias |
|---|---|
| **Backend** | Node.js, TypeScript, NestJS, Prisma, PostgreSQL |
| **Filas e e-mail** | BullMQ com Redis, Nodemailer |
| **Frontend** | React, Vite, styled-components, TanStack Query, React Hook Form, Zod |
| **Testes** | Vitest, Supertest |
| **Ambiente local** | Docker Compose com PostgreSQL, Redis e Mailpit |

## Decisões técnicas

### Vencimentos são calculados, não gravados

Um gasto é uma regra, como "todo dia 31, a partir de janeiro". O calendário de qualquer mês é calculado na hora, e o banco só guarda fatos: pagamentos feitos e lembretes enviados. Assim, nenhum job precisa gerar meses futuros, e mudar a regra não obriga a corrigir registros já criados. O cálculo sempre parte do primeiro vencimento, por isso um gasto do dia 31 vence em 28/02 e volta para 31/03.

### No cartão, conta o mês em que a fatura vence

Uma compra feita antes do fechamento entra na fatura do mês; no dia do fechamento ou depois, na seguinte. Num cartão que fecha dia 25 e vence dia 5, uma compra de 28/10 só sai da conta em 05/12, e é em dezembro que ela conta. A regra é uma função pura, em [`credit-card.ts`](backend/src/domain/credit-card.ts).

### Refresh token rotativo

O access token dura 15 minutos e fica só na memória do navegador. O refresh token vai num cookie `httpOnly`, e o banco guarda apenas o hash dele. Cada uso troca o token por um novo. Se um token já usado reaparece, alguém pode ter uma cópia dele, e a sessão inteira é encerrada.

### Lembretes em fila, com BullMQ

Uma varredura diária cria um job para cada vencimento próximo. Se um envio falha, só ele é refeito, e o banco registra o que já saiu para não repetir o lembrete. Para poucos usuários, um cron simples bastaria; a fila compensa quando envios falham ou o volume cresce.

As outras decisões, o modelo de dados e a lista de rotas estão em [`docs/detalhes-tecnicos.md`](docs/detalhes-tecnicos.md).

## Como rodar

Você precisa do Node.js 22 (ou mais recente) e do Docker.

```bash
git clone https://github.com/gabrielbarros23/gastos-fixos.git
cd gastos-fixos
docker compose up -d   # PostgreSQL, Redis e Mailpit

cd backend
cp .env.example .env
npm install
npm run db:deploy      # aplica as migrations
npm run db:seed        # cria a conta demo
npm run start:dev
```

Em outro terminal, a partir da raiz do projeto:

```bash
cd frontend
npm install
npm run dev
```

| Endereço | O que é |
|---|---|
| http://localhost:5173 | Aplicação. Na tela de login, o botão **Preencher** coloca os dados da conta demo |
| http://localhost:3000/api/docs | Documentação da API (Swagger) |
| http://localhost:8025 | Mailpit, onde chegam os e-mails de lembrete |

Para testar a API sem o frontend, importe a [coleção do Insomnia](docs/insomnia/gastos-fixos.json).

## Testes

Os testes unitários cobrem as regras de datas, recorrência e fatura, sem banco. Os end-to-end sobem a API inteira contra PostgreSQL, Redis e um servidor de e-mail locais.

```bash
cd backend
npm test            # unitários
npm run test:e2e    # end-to-end (precisa do Docker no ar)

cd ../frontend
npm test
```

---

**Autor:** Gabriel Barros Bezerra · [LinkedIn](https://www.linkedin.com/in/gabriel-barros-bezerra/) · [GitHub](https://github.com/gabrielbarros23)
