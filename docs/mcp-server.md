# ShopFlow MCP server

`apps/mcp-service` lets AI apps use ShopFlow: "order 2 blue kettles and pay from my wallet", "cancel my last order". It speaks MCP (Model Context Protocol), the standard way to offer an app's actions to an AI as tools.

```
Claude Code  --HTTP + token-->  mcp-service (3005)  --REST-->  order 3001, inventory 3002, payment 3003
```

It is a thin layer over the public REST APIs. It has no database, takes no part in the Saga, and the three services do not know it exists.

It is not the support agent (`apps/support-agent-service`). That one is ShopFlow's own assistant. This server is for other people's AI apps.

## Set it up with Claude Code

1. Start ShopFlow. Either everything in Docker:

   ```bash
   npm run stack:up
   ```

   or the infrastructure in Docker, and each service in its own terminal:

   ```bash
   npm run infra:up
   npm run start:dev                      # inventory-service
   npm run start:dev -- order-service
   npm run start:dev -- payment-service
   npm run start:dev -- mcp-service
   ```

2. Create an access token. The command also prints the next one, ready to paste:

   ```bash
   npm run mcp:token -- --admin
   ```

   | Option              | Meaning                                                               |
   | ------------------- | --------------------------------------------------------------------- |
   | `--customer <uuid>` | Act as this customer. Without it, the token is for a new customer     |
   | `--admin`           | Also allow the admin tools. Without it, the token is for shopping only |
   | `--days <n>`        | How long it lasts: 30 days by default, at most 365                    |

3. Paste the `claude mcp add ...` command it printed, in the folder where you want to use ShopFlow. In Claude Code, `/mcp` then shows `shopflow` as connected. `claude mcp remove shopflow` takes it out again.

Things to try:

- "Create a product 'Blue kettle', SKU KETTLE-BLUE, 1499.50 rupees, 10 in stock."
- "Top up my wallet with 5000 and order 2 blue kettles."
- "List my orders. What happened to the last one?"
- "Cancel it, and tell me when the money is back."

## The tools

| Tool               | What it does                                                    | Changes data?                 |
| ------------------ | --------------------------------------------------------------- | ----------------------------- |
| `search_products`  | Finds products by name or SKU                                   | No                            |
| `get_product`      | One product, with its price and stock                           | No                            |
| `create_order`     | Places an order and waits for the stock check and the payment   | Yes: charges the customer     |
| `list_my_orders`   | The customer's orders, newest first                             | No                            |
| `get_order`        | One order: its lines, amounts and every status it has been in   | No                            |
| `cancel_order`     | Cancels an order. A paid one is refunded                        | Yes: cannot be undone         |
| `get_payment`      | The payment of one order                                        | No                            |
| `get_my_wallet`    | The wallet balance                                              | No                            |
| `top_up_my_wallet` | Adds test money to the wallet                                   | Yes                           |
| `create_product`   | Adds a product. Admin tokens only                               | Yes                           |
| `restock_product`  | Adds units to a product's stock. Admin tokens only              | Yes                           |

Creating coupons, editing products, the CSV import and invoice downloads are not offered.

## What the code guarantees

The AI may misunderstand a request, or be talked into something. None of the following depends on it:

- **The customer comes from the token.** No tool has an input for it, and an unknown input is an error. Another customer's order gets the same answer as one that does not exist, also for an admin.
- **Admin tools need an admin token.** Without one they are not in the list, and calling them anyway fails.
- **One `create_order` call never makes two orders.** If the order service does not answer, the order is sent once more with the same `Idempotency-Key`. Two calls are two orders, so AI apps are told to ask the user first (`destructiveHint`).
- **Other changes are never tried again**, because the first try may have worked. The answer tells the AI what to check first.

`create_order` waits up to 10 seconds for the Saga, so the AI normally gets CONFIRMED, FAILED or CANCELLED and not PENDING. If the time runs out, it gets the order as it is.

ShopFlow's own errors go to the AI with their code, message and details, and sometimes a hint. Anything unexpected is logged, and the AI only hears that something went wrong.

## Access tokens

A token is a JWT signed with `MCP_TOKEN_SECRET`. It holds the customer ID, what it allows (`shop`, `admin`), the address of the server it is for, and when it ends. A missing, expired, changed or foreign token gets a 401.

- **A token is a password.** Whoever has it can order as that customer until it ends. Claude Code keeps it in its settings file in your home folder.
- **One token cannot be cancelled early.** Changing `MCP_TOKEN_SECRET` cancels all of them.
- **ShopFlow's own APIs have no login.** The token protects this server only, so do not put ShopFlow on the internet as it is.
- **The default secret is public**, in this repository. It is for your own machine. In production the service does not start without its own secret.

## Settings

| Variable                | Outside production                | Meaning                                              |
| ----------------------- | --------------------------------- | ---------------------------------------------------- |
| `MCP_TOKEN_SECRET`      | a public local secret             | Signs the tokens. At least 32 characters             |
| `MCP_SERVER_URL`        | `http://localhost:3005/api/mcp`   | This server's address, as AI apps reach it           |
| `ORDER_SERVICE_URL`     | `http://localhost:3001`           | The order service                                    |
| `INVENTORY_SERVICE_URL` | `http://localhost:3002`           | The inventory service                                |
| `PAYMENT_SERVICE_URL`   | `http://localhost:3003`           | The payment service                                  |

All five are required in production. `npm run mcp:token` and the server must use the same secret and address, or the server refuses the token. The script and Docker Compose both read `.env`; `npm run start:dev` does not, so export the two variables in that terminal if you change them.

## When something does not work

| What you see                             | Why, and what to do                                                                                                          |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `/mcp` shows `shopflow` as failed        | The service is not running (`curl localhost:3005/health/ready`), or the token has ended or was made with another secret      |
| "ShopFlow did not answer"                | One of the three services is down. The tools of the others keep working                                                      |
| `UNKNOWN_PRODUCTS` for a new product     | It reaches the order service through Kafka a moment after it is created. Try again after a few seconds                       |
| An order stays PENDING                   | Kafka or a service is down. The order goes on once it is back                                                                |

Every call has a correlation ID that goes along to the services. Take it from a log line of `mcp-service` and search the other services' logs for it to see the whole journey.

## Not done yet

- **Kubernetes:** it needs a Secret for `MCP_TOKEN_SECRET`, and a chart option for a service without a database.
- **claude.ai and Claude Desktop connectors:** they need a public HTTPS address and OAuth.
