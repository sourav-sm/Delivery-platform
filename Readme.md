# Tomato Delivery Platform

A scalable backend for a food delivery platform, built with **Node.js, Express, PostgreSQL, Prisma, Redis, BullMQ, and Socket.IO**.

The platform is designed to handle high-volume order processing, asynchronous rider dispatch, real-time delivery tracking, secure payment webhooks, and AI-powered customer support.

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Technology Stack](#technology-stack)
- [Features](#features)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Running the Application](#running-the-application)
- [API Documentation](#api-documentation)
- [Required API Contract](#required-api-contract)
- [Order Lifecycle](#order-lifecycle)
- [Rider Dispatch System](#rider-dispatch-system)
- [Real-Time Tracking](#real-time-tracking)
- [Payment Webhooks](#payment-webhooks)
- [AI Support](#ai-support)
- [Testing](#testing)
- [Project Structure](#project-structure)

## Overview

Tomato is a food delivery backend designed around the following requirements:

- Process approximately 50,000 orders per day in one city.
- Assign the nearest available rider when an order becomes ready.
- Prevent duplicate order assignments.
- Ensure riders never exceed their delivery capacity.
- Expire unaccepted delivery offers and automatically try another rider.
- Track rider locations and provide customers with live updates.
- Verify payment webhooks securely and process them idempotently.
- Provide AI-powered customer support using actual order data.

The system uses an asynchronous dispatch architecture so rider assignment does not block HTTP requests.

## Architecture

```text
                    Clients
                       |
                       v
                Express REST API
                       |
          +------------+------------+
          |            |            |
          v            v            v
       Orders       Riders       Payments
          |            |            |
          v            v            v
      PostgreSQL     Redis       Webhooks
          |
          v
       BullMQ Queue
          |
          v
     Dispatch Worker
          |
          v
    Rider Selection
          |
          v
    Delivery Offers
          |
          v
    Rider Acceptance
          |
          v
    Order Assignment

       Socket.IO Gateway
              |
              v
      Live Order Tracking

       AI Support Module
              |
              v
       Gemini API + Tools
              |
              v
       PostgreSQL Order Data
```

### Core components

| Component | Responsibility |
|---|---|
| Express API | REST endpoints and request handling |
| PostgreSQL | Persistent application data |
| Prisma | Database access and transactions |
| Redis GEO | Efficient rider location indexing |
| BullMQ | Asynchronous dispatch and offer expiration |
| Dispatch Worker | Finds eligible riders and creates offers |
| Socket.IO | Real-time order and rider updates |
| Gemini API | AI-powered customer support |

## Technology Stack

- **Runtime:** Node.js
- **Backend:** Express.js
- **Database:** PostgreSQL
- **ORM:** Prisma
- **Location Index:** Redis GEO
- **Queue:** BullMQ
- **Real-Time Communication:** Socket.IO
- **Authentication:** JWT
- **Password Hashing:** bcryptjs
- **Validation:** Zod
- **AI Integration:** Google Gemini API
- **Testing:** Jest and Supertest
- **API Documentation:** Swagger UI and OpenAPI

## Features

### 1. Authentication and Authorization

- JWT-based authentication.
- Password hashing using bcrypt.
- Role-based access control.

Supported roles:

- `CUSTOMER`
- `RESTAURANT`
- `RIDER`
- `ADMIN`

Protected endpoints verify both authentication and authorization.

### 2. Order Management

- Create orders with an idempotency key.
- Validate restaurant and menu item information.
- Calculate order totals using database prices.
- Maintain order lifecycle transitions.
- Prevent invalid status transitions.
- Enforce payment success before restaurant acceptance.

### 3. Asynchronous Rider Dispatch

- Dispatch begins when an order reaches `READY`.
- Redis GEO is used to find nearby riders.
- Riders must have a recent location update.
- Riders must have available capacity.
- Offers expire after 30 seconds.
- Rejected or expired offers trigger another dispatch attempt.
- Database transactions protect concurrent assignments.

### 4. Rider Location Management

- Riders submit GPS coordinates through the location API.
- Redis GEO stores coordinates for proximity searches.
- PostgreSQL stores persistent rider location information.
- Riders without location updates for more than 60 seconds are marked offline.
- Location updates are broadcast to active order subscribers.

### 5. Real-Time Tracking

Socket.IO provides real-time communication between customers, riders, and the backend.

Customers can receive:

- Order status updates.
- Rider location updates.
- Distance information.
- Estimated delivery time.

### 6. Payment Integration

- HMAC-SHA256 signature verification.
- Timestamp validation.
- Payment amount verification.
- Duplicate webhook event protection.
- Payment status updates through database transactions.

### 7. AI Customer Support

AI support uses Google Gemini function calling with backend tools to retrieve actual order information.

Supported capabilities include:

- Order status inquiries.
- Rider tracking information.
- Payment information.
- Order delay classification.

An operations endpoint also retrieves delayed order classifications for administrators.

## Getting Started

### Prerequisites

Install the following:

- Node.js
- PostgreSQL
- Redis
- npm

### 1. Clone the repository

```bash
git clone <YOUR_PUBLIC_GITHUB_REPOSITORY_URL>
cd Delivery-Platform/backend
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the backend directory.

```env
PORT=3000

DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/tomato_delivery"

REDIS_URL="redis://localhost:6379"

JWT_SECRET="replace_with_a_secure_random_secret"
JWT_EXPIRES_IN="1d"

PAYMENT_WEBHOOK_SECRET="replace_with_your_webhook_secret"

EVAL_HOOKS_ENABLED=false

GEMINI_API_KEY="your_gemini_api_key"
GEMINI_MODEL="your_supported_gemini_model"
```

Replace the placeholders with your local configuration.

**Important:** Never commit `.env` or expose production secrets in the repository.

For automated evaluation, configure:

```env
EVAL_HOOKS_ENABLED=true
PAYMENT_WEBHOOK_SECRET=whsec_aiopen_r2_test
```

### 4. Set up the database

Configure PostgreSQL and create the application database.

Run Prisma migrations:

```bash
npx prisma migrate dev
```

Generate Prisma Client:

```bash
npx prisma generate
```

### 5. Start Redis

Ensure Redis is running and accessible using the configured `REDIS_URL`.

Verify the connection:

```bash
redis-cli ping
```

Expected output:

```text
PONG
```

## Running the Application

The API server and asynchronous workers run as separate processes.

### Start the API server

```bash
npm run dev
```

The API will be available at:

```text
http://localhost:3000
```

### Start background workers

Open another terminal:

```bash
npm run worker
```

The worker processes dispatch jobs, offer expiration, and rider availability monitoring.

Both the API server and workers must be running for asynchronous dispatch to work.

## API Documentation

Interactive OpenAPI documentation is available at:

```text
http://localhost:3000/docs
```

The Swagger UI provides endpoint descriptions, request schemas, authentication requirements, and response information.

## Required API Contract

All evaluator-required endpoints are supported.

| Method | Endpoint | Description |
|---|---|---|
| POST | `/api/orders` | Create an order |
| POST | `/api/orders/:id/status` | Update order status |
| GET | `/api/orders/:id` | Retrieve order details |
| POST | `/api/riders/:id/location` | Update rider location |
| POST | `/api/riders/:id/offers/:offerId/accept` | Accept a delivery offer |
| GET | `/api/riders/:id/offers` | Retrieve pending rider offers |
| POST | `/api/payments/webhook` | Process payment webhook |
| POST | `/api/eval/actors` | Create evaluator test actors |
| POST | `/api/support/ask` | Ask AI customer support |
| GET | `/api/support/delayed-orders` | Retrieve delayed orders for admins |

The evaluator-required `/api/orders` routes are also available under `/api/v1/orders`.

### Create an Order

`POST /api/orders`

Headers:

```http
Authorization: Bearer <CUSTOMER_TOKEN>
Idempotency-Key: order-request-123
Content-Type: application/json
```

Request:

```json
{
  "restaurantId": "restaurant_id",
  "items": [
    {
      "menuItemId": "menu_item_id",
      "quantity": 2
    }
  ],
  "deliveryAddress": "Pune, Maharashtra",
  "deliveryLat": 18.5204,
  "deliveryLng": 73.8567
}
```

A new order returns HTTP `201`. Repeating the request with the same customer and idempotency key returns the existing order.

Order responses include:

- `id`
- `status`
- `total`

### Update Order Status

`POST /api/orders/:id/status`

Request:

```json
{
  "status": "READY"
}
```

The permitted transition depends on the authenticated user's role and the current order status.

### Update Rider Location

`POST /api/riders/:id/location`

Request:

```json
{
  "latitude": 18.5204,
  "longitude": 73.8567
}
```

### Accept a Rider Offer

`POST /api/riders/:id/offers/:offerId/accept`

Requires a valid rider JWT.

### Retrieve Rider Offers

`GET /api/riders/:id/offers`

Response:

```json
{
  "offers": [
    {
      "offer_id": "offer_id",
      "order_id": "order_id"
    }
  ]
}
```

### Evaluator Actor Creation

`POST /api/eval/actors`

This endpoint is available when `EVAL_HOOKS_ENABLED=true`.

Request:

```json
{
  "riders": 3,
  "restaurants": 2,
  "customers": 2,
  "near": {
    "lat": 18.5204,
    "lng": 73.8567
  },
  "rider_capacity": 2
}
```

Response structure:

```json
{
  "riders": [
    {
      "id": "rider_id",
      "token": "rider_jwt",
      "capacity": 2
    }
  ],
  "restaurants": [
    {
      "id": "restaurant_id",
      "token": "restaurant_jwt"
    }
  ],
  "customers": [
    {
      "id": "customer_id",
      "token": "customer_jwt"
    }
  ]
}
```

### Payment Webhook

`POST /api/payments/webhook`

Required header:

```http
X-Signature: t=<unix_timestamp>,v1=<hex_signature>
```

Payload:

```json
{
  "id": "evt_payment_123",
  "type": "payment.succeeded",
  "data": {
    "order_id": "order_id",
    "amount": 450
  }
}
```

The signature is calculated using HMAC-SHA256 over:

```text
<timestamp>.<raw_request_body>
```

The webhook secret must match the configured `PAYMENT_WEBHOOK_SECRET`.

## Order Lifecycle

The order follows this state machine:

```text
PLACED
   |
   v
ACCEPTED
   |
   v
READY
   |
   v
PICKED_UP
   |
   v
DELIVERED
```

Cancellation is supported according to the applicable role and order state.

Restaurant acceptance is permitted only after successful payment.

When the restaurant marks an order as `READY`, an asynchronous dispatch job is queued.

## Rider Dispatch System

Dispatch is handled by BullMQ workers rather than inside the order HTTP request.

### Dispatch workflow

1. Restaurant marks an order as `READY`.
2. The API adds a dispatch job to BullMQ.
3. The worker searches Redis GEO for nearby riders.
4. Eligible riders are checked for:
   - Recent location updates.
   - Available capacity.
   - Appropriate availability status.
5. An offer is created for a selected rider.
6. The offer expires after 30 seconds if not accepted.
7. Another rider can be offered the delivery.
8. Rider acceptance atomically reserves capacity and assigns the order.

### Concurrency protection

The acceptance flow uses:

- Serializable database transactions.
- Conditional database updates.
- Atomic rider capacity increments.
- Conditional order assignment.
- Retry handling for serialization conflicts.

These safeguards prevent two riders from successfully claiming the same order or a rider from exceeding their capacity.

## Real-Time Tracking

Live tracking is implemented using Socket.IO.

### Connection

Connect to the backend Socket.IO server using a valid JWT:

```javascript
import { io } from "socket.io-client";

const socket = io("http://localhost:3000", {
  auth: {
    token: "<JWT_TOKEN>"
  }
});
```

### Subscribe to an order

After connecting, emit:

```javascript
socket.emit("join_order", {
  orderId: "<ORDER_ID>"
});
```

The server verifies the user's access to the order before joining the corresponding order room.

### Events

The server broadcasts:

**`order_status_updated`**

Sent when an order status changes.

**`rider_location_updated`**

Sent when the assigned rider updates their location.

Location updates include information such as:

- Rider ID.
- Latitude and longitude.
- Distance from the delivery destination.
- Estimated time of arrival.
- Rider/order status.
- Update timestamp.

The ETA is an estimate based on the available location and distance calculation, not a guaranteed arrival time.

## Payment Webhooks

The payment module validates:

1. Signature header format.
2. Webhook timestamp freshness.
3. HMAC-SHA256 signature.
4. Event payload.
5. Payment amount against the order and payment records.
6. Payment status before processing.

Webhook event IDs are stored to prevent duplicate processing.

Only a successfully verified payment can move an order toward restaurant acceptance.

## AI Support

The support module integrates Google Gemini with backend tools.

The AI does not rely only on generated answers. It can retrieve order information through backend functions.

Available support tools include:

- Order tracking information.
- Rider location.
- Payment information.
- Delay classification.

Customer endpoint:

```http
POST /api/support/ask
```

Admin endpoint:

```http
GET /api/support/delayed-orders
```

Customer support is restricted to the authenticated customer's own orders. Delayed-order classification is restricted to administrators.

## Testing

Run the automated test suite:

```bash
npm test
```

### Dispatch acceptance stress test

```bash
node tests/dispatch/acceptance-stress-test.js
```

This test creates competing rider acceptance requests and checks:

- No rider exceeds their capacity.
- No order is assigned more than once.
- Successful assignments respect rider capacity.

### Dispatch load test

```bash
DOTENV_CONFIG_PATH=.env.test npm run worker
```

In another terminal, run:

```bash
node tests/dispatch/load-test.js
```

This exercises asynchronous dispatch offer generation with multiple riders and orders.

### Socket.IO test

```bash
node src/scripts/socket-test.js
```

This verifies authenticated order subscriptions and real-time tracking events.

### Rider simulator

```bash
node src/scripts/rider-simulator.js
```

This simulates rider GPS updates at regular intervals.

## Project Structure

```text

backend/
│
├── prisma/
│   ├── migrations/
│   └── schema.prisma
│
├── src/
│   ├── config/
│   │   ├── db.js
│   │   ├── redis.js
│   │   └── swagger.js
│   │
│   ├── generated/
│   │   ├── internal/
│   │   ├── models/
│   │   ├── browser.ts
│   │   ├── client.ts
│   │   ├── commonInputTypes.ts
│   │   ├── enums.ts
│   │   └── models.ts
│   │
│   ├── middlewares/
│   │   ├── auth.middleware.js
│   │   └── error.middleware.js
│   │
│   ├── modules/
│   │   ├── auth/
│   │   ├── dispatch/
│   │   ├── eval/
│   │   ├── orders/
│   │   ├── payments/
│   │   ├── riders/
│   │   └── support/
│   │
│   ├── realtime/
│   │   └── socket.js
│   │
│   ├── scripts/
│   │   ├── create-admin.js
│   │   ├── mock-payment-provider.js
│   │   ├── rider-simulator.js
│   │   ├── socket-test.js
│   │   └── test-gemini.js
│   │
│   ├── app.js
│   ├── server.js
│   └── workers.js
│
├── tests/
│   ├── dispatch/
│   │   ├── accept-offer.test.js
│   │   ├── acceptance-stress-test.js
│   │   └── load-test.js
│   └── setup.js
│
├── .env
├── .env.test
├── .gitignore
├── docker-compose.yml
├── jest.config.js
├── package.json
├── package-lock.json
├── prisma.config.js
├── prisma7.config.ts
└── README.md

```

## Engineering Considerations

- HTTP requests do not wait for rider dispatch processing.
- Redis GEO enables efficient proximity searches.
- PostgreSQL remains the source of truth for order assignments and rider capacity.
- Database transactions protect critical assignment operations.
- Webhook signatures are verified against the raw request body.
- JWT authentication and role-based authorization protect application resources.
- Background workers handle dispatch and rider availability monitoring independently of the API process.

---

**Built as a backend engineering project demonstrating asynchronous processing, transactional consistency, real-time communication, and scalable API design.**