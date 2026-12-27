
import swaggerJsdoc from "swagger-jsdoc";

const options = {
  definition: {
    openapi: "3.0.3",

    info: {
      title: "Tomato Delivery Platform API",
      version: "1.0.0",
      description: `
Backend API for the Tomato food delivery platform.

Features:
- Authentication and role-based access
- Order creation and lifecycle management
- Idempotent order creation
- Rider location tracking
- Concurrent-safe rider dispatch
- Payment webhook verification
- AI-powered customer support
- Operations delay classification

Live tracking is provided through Socket.IO.
Connect using a JWT and emit the join_order event with the orderId.
      `,
    },

    servers: [
      {
        url: "https://tomato-api-server.onrender.com",
        description: "Render Production",
      },
      {
        url: "http://localhost:3000",
        description: "Local development",
      },
    ],

    tags: [
      { name: "Orders", description: "Order management" },
      { name: "Riders", description: "Rider location and delivery offers" },
      { name: "Payments", description: "Payment webhook integration" },
      { name: "Evaluation", description: "Automated evaluator test hooks" },
      { name: "Support", description: "AI support and operations" },
      { name: "Authentication", description: "User authentication" },
    ],

    components: {
      securitySchemes: {
        bearerAuth: {
          type: "http",
          scheme: "bearer",
          bearerFormat: "JWT",
        },
      },

      schemas: {
        Error: {
          type: "object",
          properties: {
            success: { type: "boolean", example: false },
            message: {
              type: "string",
              example: "Validation failed",
            },
          },
        },

        OrderStatus: {
          type: "string",
          enum: [
            "PLACED",
            "ACCEPTED",
            "READY",
            "PICKED_UP",
            "DELIVERED",
            "CANCELLED",
          ],
        },

        CreateOrderRequest: {
          type: "object",
          required: [
            "restaurantId",
            "items",
            "deliveryAddress",
            "deliveryLat",
            "deliveryLng",
          ],
          properties: {
            restaurantId: {
              type: "string",
              example: "restaurant_id",
            },
            items: {
              type: "array",
              minItems: 1,
              items: {
                type: "object",
                required: ["menuItemId", "quantity"],
                properties: {
                  menuItemId: {
                    type: "string",
                    example: "menu_item_id",
                  },
                  quantity: {
                    type: "integer",
                    minimum: 1,
                    maximum: 20,
                    example: 2,
                  },
                },
              },
            },
            deliveryAddress: {
              type: "string",
              example: "Pune, Maharashtra, India",
            },
            deliveryLat: {
              type: "number",
              minimum: -90,
              maximum: 90,
              example: 18.5204,
            },
            deliveryLng: {
              type: "number",
              minimum: -180,
              maximum: 180,
              example: 73.8567,
            },
          },
        },

        UpdateOrderStatusRequest: {
          type: "object",
          required: ["status"],
          properties: {
            status: {
              type: "string",
              enum: [
                "ACCEPTED",
                "READY",
                "PICKED_UP",
                "DELIVERED",
                "CANCELLED",
              ],
              example: "ACCEPTED",
            },
          },
        },

        RiderLocationRequest: {
          type: "object",
          required: ["latitude", "longitude"],
          properties: {
            latitude: {
              type: "number",
              minimum: -90,
              maximum: 90,
              example: 18.5204,
            },
            longitude: {
              type: "number",
              minimum: -180,
              maximum: 180,
              example: 73.8567,
            },
          },
        },

        EvalActorsRequest: {
          type: "object",
          required: [
            "riders",
            "restaurants",
            "customers",
            "near",
            "rider_capacity",
          ],
          properties: {
            riders: {
              type: "integer",
              minimum: 0,
              maximum: 500,
              example: 3,
            },
            restaurants: {
              type: "integer",
              minimum: 0,
              maximum: 500,
              example: 2,
            },
            customers: {
              type: "integer",
              minimum: 0,
              maximum: 500,
              example: 2,
            },
            near: {
              type: "object",
              required: ["lat", "lng"],
              properties: {
                lat: {
                  type: "number",
                  minimum: -90,
                  maximum: 90,
                  example: 18.5204,
                },
                lng: {
                  type: "number",
                  minimum: -180,
                  maximum: 180,
                  example: 73.8567,
                },
              },
            },
            rider_capacity: {
              type: "integer",
              minimum: 1,
              maximum: 20,
              example: 2,
            },
          },
        },

        EvalActorsResponse: {
          type: "object",
          properties: {
            riders: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  token: { type: "string" },
                  capacity: { type: "integer" },
                },
              },
            },
            restaurants: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  token: { type: "string" },
                },
              },
            },
            customers: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  id: { type: "string" },
                  token: { type: "string" },
                },
              },
            },
          },
        },

        PaymentWebhookRequest: {
          type: "object",
          required: ["id", "type", "data"],
          properties: {
            id: {
              type: "string",
              example: "evt_payment_123",
            },
            type: {
              type: "string",
              enum: ["payment.succeeded"],
              example: "payment.succeeded",
            },
            data: {
              type: "object",
              required: ["order_id", "amount"],
              properties: {
                order_id: {
                  type: "string",
                  example: "order_id",
                },
                amount: {
                  oneOf: [
                    { type: "number" },
                    { type: "string" },
                  ],
                  example: 450,
                },
              },
            },
          },
        },
      },
    },

    paths: {
      // ==========================================
      // AUTHENTICATION
      // ==========================================

      "/api/v1/auth/register": {
        post: {
          tags: ["Authentication"],
          summary: "Register a new customer",
          description: "Creates a new customer account.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["name", "email", "password"],
                  properties: {
                    name: {
                      type: "string",
                      example: "Sourav",
                    },
                    email: {
                      type: "string",
                      format: "email",
                      example: "sourav@example.com",
                    },
                    phone: {
                      type: "string",
                      example: "9876543210",
                    },
                    password: {
                      type: "string",
                      format: "password",
                      minLength: 8,
                      example: "password123",
                    },
                  },
                },
              },
            },
          },
          responses: {
            201: { description: "User registered successfully" },
            400: { description: "Validation failed" },
            409: { description: "Email already registered" },
          },
        },
      },

      "/api/v1/auth/login": {
        post: {
          tags: ["Authentication"],
          summary: "Login user",
          description: "Authenticates a user and returns a JWT.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["email", "password"],
                  properties: {
                    email: {
                      type: "string",
                      format: "email",
                      example: "sourav@example.com",
                    },
                    password: {
                      type: "string",
                      format: "password",
                      example: "password123",
                    },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: "Login successful; JWT returned" },
            400: { description: "Validation failed" },
            401: { description: "Invalid email or password" },
          },
        },
      },

      "/api/v1/auth/me": {
        get: {
          tags: ["Authentication"],
          summary: "Get current authenticated user",
          security: [{ bearerAuth: [] }],
          responses: {
            200: { description: "User details retrieved" },
            401: { description: "Unauthorized" },
            404: { description: "User not found" },
          },
        },
      },

      "/api/v1/auth/admin-test": {
        get: {
          tags: ["Authentication"],
          summary: "Test admin authorization",
          description: "Accessible only to authenticated ADMIN users.",
          security: [{ bearerAuth: [] }],
          responses: {
            200: { description: "Admin access granted" },
            401: { description: "Unauthorized" },
            403: { description: "Admin role required" },
          },
        },
      },

      // ==========================================
      // ORDERS
      // ==========================================

      "/api/orders": {
        post: {
          tags: ["Orders"],
          summary: "Create a new order",
          description:
            "Creates an order for the authenticated customer. Repeated requests with the same Idempotency-Key return the existing order.",
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: "header",
              name: "Idempotency-Key",
              required: true,
              schema: {
                type: "string",
                minLength: 8,
                maxLength: 128,
              },
              example: "order-request-123",
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/CreateOrderRequest",
                },
              },
            },
          },
          responses: {
            201: { description: "Order created successfully" },
            200: {
              description: "Existing order returned for idempotent request",
            },
            400: {
              description: "Missing or invalid idempotency key or request body",
            },
            401: { description: "Unauthorized" },
            403: { description: "Customer role required" },
          },
        },
      },

      "/api/orders/{id}": {
        get: {
          tags: ["Orders"],
          summary: "Get order details",
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: "path",
              name: "id",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            200: {
              description: "Order details including id, status and total",
            },
            401: { description: "Unauthorized" },
            403: { description: "Forbidden" },
            404: { description: "Order not found" },
          },
        },
      },

      "/api/orders/{id}/status": {
        post: {
          tags: ["Orders"],
          summary: "Update order status",
          description:
            "Updates an order according to the order lifecycle and authenticated user's role.",
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: "path",
              name: "id",
              required: true,
              schema: { type: "string" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/UpdateOrderStatusRequest",
                },
              },
            },
          },
          responses: {
            200: { description: "Order status updated" },
            400: { description: "Invalid status" },
            401: { description: "Unauthorized" },
            403: { description: "Forbidden transition or role" },
            404: { description: "Order not found" },
            409: { description: "Invalid order state transition" },
          },
        },
      },

      // ==========================================
      // RIDERS
      // ==========================================

      "/api/riders/{id}/location": {
        post: {
          tags: ["Riders"],
          summary: "Update rider GPS location",
          description:
            "Updates rider coordinates. Riders should send location pings every 5 seconds.",
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: "path",
              name: "id",
              required: true,
              schema: { type: "string" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/RiderLocationRequest",
                },
              },
            },
          },
          responses: {
            200: { description: "Rider location updated" },
            400: { description: "Invalid coordinates" },
            401: { description: "Unauthorized" },
            403: { description: "Rider role or ownership check failed" },
          },
        },
      },

      "/api/riders/{id}/offers": {
        get: {
          tags: ["Riders"],
          summary: "Get pending rider offers",
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: "path",
              name: "id",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            200: {
              description: "Pending offers for this rider",
              content: {
                "application/json": {
                  schema: {
                    type: "object",
                    properties: {
                      offers: {
                        type: "array",
                        items: {
                          type: "object",
                          properties: {
                            offer_id: { type: "string" },
                            order_id: { type: "string" },
                          },
                        },
                      },
                    },
                  },
                  example: {
                    offers: [
                      {
                        offer_id: "offer_123",
                        order_id: "order_123",
                      },
                    ],
                  },
                },
              },
            },
            401: { description: "Unauthorized" },
            403: { description: "Forbidden" },
          },
        },
      },

      "/api/riders/{id}/offers/{offerId}/accept": {
        post: {
          tags: ["Riders"],
          summary: "Accept a delivery offer",
          description:
            "Accepts a pending offer while enforcing rider capacity and preventing duplicate order assignment.",
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: "path",
              name: "id",
              required: true,
              schema: { type: "string" },
            },
            {
              in: "path",
              name: "offerId",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            200: { description: "Offer accepted successfully" },
            401: { description: "Unauthorized" },
            403: { description: "Forbidden" },
            404: { description: "Offer not found" },
            409: {
              description:
                "Offer expired, order already assigned, or rider capacity unavailable",
            },
          },
        },
      },

      "/api/riders/{id}/offers/{offerId}/reject": {
        post: {
          tags: ["Riders"],
          summary: "Reject a delivery offer",
          security: [{ bearerAuth: [] }],
          parameters: [
            {
              in: "path",
              name: "id",
              required: true,
              schema: { type: "string" },
            },
            {
              in: "path",
              name: "offerId",
              required: true,
              schema: { type: "string" },
            },
          ],
          responses: {
            200: { description: "Offer rejected successfully" },
            401: { description: "Unauthorized" },
            403: { description: "Forbidden" },
            404: { description: "Offer not found" },
            409: { description: "Offer expired or already processed" },
          },
        },
      },

      // ==========================================
      // PAYMENTS
      // ==========================================

      "/api/payments/webhook": {
        post: {
          tags: ["Payments"],
          summary: "Receive payment provider webhook",
          description:
            'Verifies the HMAC-SHA256 signature using the timestamp and exact raw request body. Duplicate event IDs are acknowledged without reprocessing.',
          parameters: [
            {
              in: "header",
              name: "X-Signature",
              required: true,
              description:
                'Format: t=<unix timestamp>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>',
              schema: { type: "string" },
              example: "t=1735000000,v1=hex_signature",
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/PaymentWebhookRequest",
                },
              },
            },
          },
          responses: {
            200: {
              description: "Payment webhook processed or duplicate acknowledged",
            },
            400: { description: "Invalid payload or amount" },
            401: { description: "Missing, expired or invalid signature" },
            404: { description: "Order or payment not found" },
            409: { description: "Payment is not pending" },
          },
        },
      },

      // ==========================================
      // EVALUATION
      // ==========================================

      "/api/eval/actors": {
        post: {
          tags: ["Evaluation"],
          summary: "Create evaluator test actors",
          description:
            "Creates rider, restaurant and customer accounts for automated tests. Available only when EVAL_HOOKS_ENABLED=true.",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  $ref: "#/components/schemas/EvalActorsRequest",
                },
              },
            },
          },
          responses: {
            201: {
              description: "Evaluator actors created",
              content: {
                "application/json": {
                  schema: {
                    $ref: "#/components/schemas/EvalActorsResponse",
                  },
                },
              },
            },
            400: { description: "Invalid actor counts or coordinates" },
            404: { description: "Evaluator hooks are disabled" },
          },
        },
      },

      // ==========================================
      // SUPPORT
      // ==========================================

      "/api/support/ask": {
        post: {
          tags: ["Support"],
          summary: "Ask AI customer support",
          security: [{ bearerAuth: [] }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["question", "orderId"],
                  properties: {
                    question: {
                      type: "string",
                      example: "Where is my order?",
                    },
                    orderId: {
                      type: "string",
                      example: "order_123",
                    },
                  },
                },
              },
            },
          },
          responses: {
            200: { description: "AI support response generated" },
            401: { description: "Unauthorized" },
            403: { description: "Customer role required" },
            404: { description: "Order not found" },
          },
        },
      },

      "/api/support/delayed-orders": {
        get: {
          tags: ["Support"],
          summary: "Get delayed orders for operations",
          security: [{ bearerAuth: [] }],
          responses: {
            200: {
              description: "Delayed order classifications retrieved",
            },
            401: { description: "Unauthorized" },
            403: { description: "Admin role required" },
          },
        },
      },
    },
  },

  apis: [],
};

export const openapiSpecification = swaggerJsdoc(options);
