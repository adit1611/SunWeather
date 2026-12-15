import dns from "node:dns";
import { GoogleGenAI } from "@google/genai";

dns.setDefaultResultOrder("ipv4first");

const apiKey = process.env.GEMINI_API_KEY || process.env.GEMAIP;
if (!apiKey) {
  console.error("Missing GEMINI_API_KEY in .env");
  process.exit(1);
}

const ai = new GoogleGenAI({ apiKey });

async function getWeatherDetails(city) {
  const geoRes = await fetch(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`
  );
  const geoData = await geoRes.json();
  const place = geoData.results?.[0];

  if (!place) {
    return { error: `Location not found for "${city}". Try standard spelling (e.g., Bathinda).` };
  }

  const weatherRes = await fetch(
    `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,relative_humidity_2m,wind_speed_10m`
  );
  const weatherData = await weatherRes.json();

  return {
    location: `${place.name}, ${place.country}`,
    temperature: `${weatherData.current.temperature_2m}°C`,
    humidity: `${weatherData.current.relative_humidity_2m}%`,
    windSpeed: `${weatherData.current.wind_speed_10m} km/h`,
  };
}

const weatherTool = {
  functionDeclarations: [
    {
      name: "getWeatherDetails",
      description: "Get current real-time temperature, humidity, and wind speed for any city.",
      parameters: {
        type: "OBJECT",
        properties: {
          city: {
            type: "STRING",
            description: "Standard English city name, such as Bathinda, Patiala, or Delhi",
          },
        },
        required: ["city"],
      },
    },
  ],
};

// Swap with any active 3.5+ model ID below (e.g., "gemini-3.5-flash-lite" or "gemini-4-hydrogen")
const MODEL = "gemini-3.8-flash";

const userSearch = process.argv.slice(2).join(" ") || "What is the weather of Bathinda?";
console.log("Query:", userSearch);

try {
  const contents = [{ role: "user", parts: [{ text: userSearch }] }];

  let response = await ai.models.generateContent({
    model: MODEL,
    contents,
    config: { tools: [weatherTool] },
  });

  let turns = 0;
  while (response.functionCalls?.length && turns < 5) {
    turns++;
    // Pushing the full candidate content preserves thought signatures required by Gemini 3.5+ / 4 models
    contents.push(response.candidates[0].content);

    const functionResponseParts = [];
    for (const call of response.functionCalls) {
      if (call.name === "getWeatherDetails") {
        console.log(`Calling tool: ${call.name}(${JSON.stringify(call.args)})`);
        const liveWeather = await getWeatherDetails(call.args.city);

        functionResponseParts.push({
          functionResponse: {
            name: call.name,
            response: liveWeather,
          },
        });
      }
    }

    contents.push({ role: "user", parts: functionResponseParts });

    response = await ai.models.generateContent({
      model: MODEL,
      contents,
      config: { tools: [weatherTool] },
    });
  }

  console.log("\nWeather Update:\n" + response.text);
} catch (err) {
  console.error("API Error:", err.message || err);
}