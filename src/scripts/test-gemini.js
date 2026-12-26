
import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;
const model = process.env.GEMINI_MODEL || "gemini-3.6-flash";

if (!apiKey) {
  throw new Error("GEMINI_API_KEY is missing");
}

const ai = new GoogleGenAI({ apiKey });

async function testGemini() {
  console.log("Testing Gemini API...");
  console.log("Requested model:", model);

  try {
    const response = await ai.models.generateContent({
      model,
      contents: "Reply with exactly: Tomato AI support is ready.",
      config: {
        maxOutputTokens: 1024,
      },
    });

    console.log("\nActual model:", response.modelVersion);
    console.log("Finish reason:", response.candidates?.[0]?.finishReason);
    console.log("Response:", response.text);

    if (!response.text) {
      console.error("No text generated. Inspecting candidates:");
      console.dir(response.candidates, { depth: 5 });
      return;
    }

    console.log("\nGemini connection verified successfully!");
  } catch (error) {
    console.error("\nGemini API failed:");
    console.error("Status:", error.status);
    console.error("Message:", error.message);
  }
}

await testGemini();
