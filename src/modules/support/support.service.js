
import { GoogleGenAI } from "@google/genai";

import {
  getOrderTrackingData,
  getRiderLocation,
  classifyOrderDelay,
} from "./support.tools.js";

const createError = (message, statusCode) => {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
};

if (!process.env.GEMINI_API_KEY) {
  throw new Error("GEMINI_API_KEY is missing from environment variables");
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
});

const MODEL = process.env.GEMINI_MODEL || "gemini-3.6-flash";

const MAX_RETRIES = 2;
const MAX_TOOL_ROUNDS = 5;

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const sendGeminiMessage = async (chat, message) => {
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      return await chat.sendMessage({ message });
    } catch (error) {
      const status = error.status;

      const retryable = [429, 500, 502, 503, 504].includes(status);

      if (!retryable || attempt === MAX_RETRIES) {
        throw error;
      }

      const delay = 1000 * 2 ** attempt;

      console.warn(
        `Gemini returned ${status}. Retrying in ${delay}ms...`
      );

      await sleep(delay);
    }
  }

  throw createError("Gemini service is temporarily unavailable", 503);
};

const supportTools = [
  {
    functionDeclarations: [
      {
        name: "get_order_tracking_data",
        description:
          "Retrieve the authenticated customer's real order status, restaurant, assigned rider and payment information.",
        parameters: {
          type: "OBJECT",
          properties: {
            orderId: {
              type: "STRING",
              description: "The customer's order ID.",
            },
          },
          required: ["orderId"],
        },
      },
      {
        name: "get_rider_location",
        description:
          "Retrieve the latest recorded GPS location of the rider assigned to the customer's order.",
        parameters: {
          type: "OBJECT",
          properties: {
            orderId: {
              type: "STRING",
              description: "The customer's order ID.",
            },
          },
          required: ["orderId"],
        },
      },
      {
        name: "classify_order_delay",
        description:
          "Analyze actual order timestamps and dispatch offers to classify operational delivery delays.",
        parameters: {
          type: "OBJECT",
          properties: {
            orderId: {
              type: "STRING",
              description: "The customer's order ID.",
            },
          },
          required: ["orderId"],
        },
      },
    ],
  },
];

const executeSupportTool = async (
  functionName,
  customerId,
  orderId
) => {
  const safeArgs = { orderId, customerId };

  switch (functionName) {
    case "get_order_tracking_data":
      return getOrderTrackingData(safeArgs);

    case "get_rider_location":
      return getRiderLocation(safeArgs);

    case "classify_order_delay":
      return classifyOrderDelay(safeArgs);

    default:
      throw createError("Unsupported support tool", 400);
  }
};

export const askSupport = async ({
  question,
  orderId,
  customerId,
}) => {
  if (
    typeof question !== "string" ||
    !question.trim() ||
    question.length > 1000
  ) {
    throw createError(
      "Question must contain between 1 and 1000 characters",
      400
    );
  }

  if (!orderId || typeof orderId !== "string") {
    throw createError("A valid order ID is required", 400);
  }

  // Verify order ownership before calling Gemini.
  const verifiedOrder = await getOrderTrackingData({
    orderId,
    customerId,
  });

  const chat = ai.chats.create({
    model: MODEL,
    config: {
      systemInstruction: `
You are Tomato's customer support assistant.

Rules:
1. Answer questions using real backend tool results.
2. Never invent order status, rider location, ETA, payment status or delay reasons.
3. Always call the relevant backend tools before answering tracking or delay questions.
4. Use get_order_tracking_data for order status.
5. Use get_rider_location for rider GPS information.
6. Use classify_order_delay for operational delay questions.
7. If information is unavailable, explicitly say so.
8. Never invent an ETA. Only provide an ETA if a backend tool supplies it.
9. Do not expose internal IDs unnecessarily.
10. Keep customer responses concise and helpful.

The authenticated customer's order ID is ${orderId}.
      `,
      tools: supportTools,
      maxOutputTokens: 700,
    },
  });

  let response = await sendGeminiMessage(
    chat,
    `
Customer question: ${question}

Answer using the available backend tools.
    `
  );

  const toolResults = [];
  let delayClassification = null;
  let toolRounds = 0;

  while (response.functionCalls?.length > 0) {
    if (toolRounds >= MAX_TOOL_ROUNDS) {
      throw createError(
        "AI exceeded the maximum tool execution rounds",
        503
      );
    }

    toolRounds++;

    const functionResponses = await Promise.all(
      response.functionCalls.map(async (call) => {
        try {
          const result = await executeSupportTool(
            call.name,
            customerId,
            orderId
          );

          toolResults.push({
            tool: call.name,
            success: true,
          });

          if (call.name === "classify_order_delay") {
            delayClassification = result;
          }

          return {
            functionResponse: {
              name: call.name,
              response: {
                success: true,
                data: result,
              },
            },
          };
        } catch (error) {
          if (error.statusCode === 404) {
            throw error;
          }

          console.error(
            `Support tool ${call.name} failed:`,
            error.message
          );

          toolResults.push({
            tool: call.name,
            success: false,
          });

          return {
            functionResponse: {
              name: call.name,
              response: {
                success: false,
                error: "The requested information is temporarily unavailable.",
              },
            },
          };
        }
      })
    );

    response = await sendGeminiMessage(
      chat,
      functionResponses
    );
  }

  const answer = response.text?.trim();

  if (!answer) {
    throw createError(
      "AI support could not generate a response. Please try again.",
      503
    );
  }

  return {
    orderId: verifiedOrder.orderId,
    orderStatus: verifiedOrder.status,
    answer,
    delayClassification,
    toolsUsed: toolResults,
  };
};
