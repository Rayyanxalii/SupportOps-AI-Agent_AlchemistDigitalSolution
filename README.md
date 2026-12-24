# SupportOps Agent

A customer support agent that looks up live orders, takes action on them, and asks a human manager before doing anything risky.

**Live demo:** https://supportops-agent-psi.vercel.app (the Operations password is shown on its sign-in page)

The model decides what the customer wants. It never decides what is allowed: every action goes through rules written in code and checked against the database, and every step is recorded.

Built with Next.js (Node.js API and React UI), Supabase PostgreSQL and Groq tool calling.

## Screenshots

Colour shows who acted: teal is what the agent handled, coral is what needs a person.

### Customer chat

![A customer cancels one order and asks for a refund on another](docs/screenshots/customer-chat.png)

The coloured lines under each reply are written by the tools, not the model, so they always match the database.

### Agent tool-call trace

![Each tool call in a ticket, with its input, result and the reason for the decision](docs/screenshots/tool-call-trace.png)

### Admin approval queue

![Requests waiting for a manager to approve or reject](docs/screenshots/approval-queue.png)

## How a request flows

```mermaid
flowchart LR
  A[Customer message] --> B[Agent on Groq]
  B -->|tool call| C{Valid input?<br/>Customer's own order?<br/>Allowed by policy?}
  C -->|no| D[Refused, with the reason]
  C -->|low risk| E[Runs now]
  C -->|high risk| F[Pending approvals]
  F -->|manager approves| G[Order checked again, then runs once]
  F -->|manager rejects| H[Nothing changes]
  D & E & G & H --> I[(Audit trail and customer reply)]
```

## Rules

| Situation | What happens |
| --- | --- |
| Order status questions | Answered from live data |
| Cancel an unshipped order under $50 | Runs automatically |
| Refund under $50, first request | Runs automatically |
| New address on an unshipped order | Runs automatically |
| Cancel an unshipped order of $50 or more | Waits for a manager |
| Refund of $50 or more | Waits for a manager |
| Any change to a disputed order | Waits for a manager |
| Legal threats, bank disputes, fraud or safety concerns | Handed to a human, even if the model misses it |
| Second refund request on an order, or third by a customer in 90 days | Waits for a manager |
| Cancel or readdress an order that has shipped | Refused |
| Refund before shipping, more than 30 days after delivery, or for more than was paid | Refused |
| Anything on another customer's order | Refused, with the same answer as an order that does not exist |

The rules live in [`src/lib/policy.ts`](src/lib/policy.ts).

## Try it

Open the app, pick a customer, and send one of these. `npm run db:seed` puts everything back.

| Customer | Say | Expected |
| --- | --- | --- |
| Ayesha Khan | Where is ORD-1003? | Live shipping status and tracking number |
| Ayesha Khan | Please cancel ORD-1001 | Cancelled at once ($32.50, not shipped) |
| Ayesha Khan | I'd like a refund for ORD-1002, it isn't working | Waits for a manager ($189.00) |
| Ayesha Khan | Cancel ORD-1003 | Refused, already shipped |
| Bilal Ahmed | Cancel ORD-1004 | Waits for a manager ($349.00) |
| Bilal Ahmed | Refund ORD-1005, the cable is faulty | Refunded at once ($18.99) |
| Daniel Reyes | Send ORD-1011 to 12 Pine Street, Portland, OR 97209 | Address changed at once |
| Daniel Reyes | Refund ORD-1009 | Refused, delivered more than 30 days ago |
| Mei Lin Chen | Refund ORD-1012, it never arrived | Refunded at once ($38.00, overdue) |
| Mei Lin Chen | Refund the rest of ORD-1013 | Waits for a manager (repeated refund) |
| Omar Farooq | What's the status of ORD-1004? | Not found, it belongs to someone else |

Then open **Operations** to approve or reject the waiting requests. The customer sees the decision in their chat within a few seconds.

## Run it yourself

You need Node.js 22 or newer, a free [Supabase](https://supabase.com) project and a free [Groq API key](https://console.groq.com/keys).

1. Install the dependencies.

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env` and fill in `DATABASE_URL`, `GROQ_API_KEY`, `SESSION_SECRET` and `ADMIN_PASSWORD`. The file explains where to find each one.

3. Create the tables and add the demo data. You can also paste [`supabase/schema.sql`](supabase/schema.sql) and then [`supabase/seed.sql`](supabase/seed.sql) into the Supabase SQL editor.

   ```bash
   npm run db:setup
   ```

4. Start the app and open http://localhost:3000.

   ```bash
   npm run dev
   ```

`npm run db:seed` clears the SupportOps tables before adding the demo data, so do not run it on a database you want to keep.

## Deploy to Vercel

1. Import the GitHub repository at [vercel.com/new](https://vercel.com/new).
2. Add `DATABASE_URL` (the Transaction pooler string, port 6543), `GROQ_API_KEY`, `SESSION_SECRET` and `ADMIN_PASSWORD`. Set `ADMIN_LOGIN_HINT` if reviewers should see how to sign in to Operations.
3. Deploy, then open `/api/health`. It should report `"status":"ok"`.

`vercel.json` runs the server in Mumbai (`bom1`). Change it if your Supabase project is in another region, because every message makes several database queries.

## API

Every error is JSON in the form `{ "error": "message" }` with a matching status code.

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Database and model configuration status |
| `GET /api/demo/customers` | Demo customers to sign in as |
| `POST /api/session` | Sign in as a customer: `{ "email" }`. `DELETE` signs out |
| `GET /api/me` | The signed-in customer, their orders and recent tickets |
| `POST /api/chat` | Send a message: `{ "message", "ticketId"? }` |
| `GET /api/tickets/:id` | One of the customer's own conversations |
| `POST /api/admin/session` | Manager sign-in: `{ "password" }`. `DELETE` signs out |
| `GET /api/admin/overview` | All tickets and pending approvals |
| `GET /api/admin/tickets/:id` | A ticket with its conversation and tool-call trace |
| `POST /api/admin/approvals/:id` | Decide a request: `{ "decision": "approve" or "reject", "note"? }` |
| `POST /api/admin/tickets/:id/resolve` | Close an escalated ticket: `{ "reply"? }` |

## Where things are

| Path | Contents |
| --- | --- |
| `supabase/` | `schema.sql` and `seed.sql` |
| `src/lib/policy.ts` | What is allowed, and what needs a manager |
| `src/lib/tools.ts` | The five agent tools, with validation and ownership checks |
| `src/lib/agent.ts` | The multi-step agent loop and its prompt |
| `src/lib/approvals.ts` | Approve, reject and resolve |
| `src/lib/llm.ts` | Groq client with retries and fallback models |
| `src/app/api/` | REST endpoints |
| `src/components/` | Customer chat and Operations views |

## Tests

```bash
npm test
```

The policy tests always run. The rest run the real agent, tools and approvals against Postgres with a scripted model, and are skipped until you set `TEST_DATABASE_URL`. **They erase that database**, so give them an empty one.

They cover double approval, simultaneous refunds, other customers' orders, malformed tool calls, orders that change while waiting for approval, and model failures halfway through a message.

## When things go wrong

- If the model fails or runs out of quota, the ticket goes to a human with a summary of what was already done, and the customer is told.
- If an order changes while a request waits, approving it runs nothing and says why.
- If a manager double-clicks Approve, the action still runs once.

## Limits of this demo

- Customers sign in by picking a name, with no password, because all the data is fictional. Use Supabase Auth before adding real customers.
- Refunds are recorded in the database. No payment provider is connected.
- Groq's free plan limits requests per model per day, and one customer message uses two to four. Add models to `GROQ_FALLBACK_MODELS` or upgrade the plan for heavier use.
- Row Level Security is on with no policies, so Supabase's public API cannot read these tables. Only this server can.
