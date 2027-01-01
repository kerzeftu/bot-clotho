import { chat as aiChat } from "../ai.js";
import { createCapabilityHost } from "../extensions/host.js";
import { WebSearchClient } from "../web-search.js";
import { fetchNanjingWeather } from "../weather.js";

export function createCapabilityRuntime({ getConfig, logger = console }) {
  if (typeof getConfig !== "function") throw new TypeError("getConfig 必须是函数");
  const webSearchClient = new WebSearchClient({ getConfig, logger });
  const capabilityHost = createCapabilityHost({
    chat: aiChat,
    search: (options) => webSearchClient.search(options),
    fetch: (options) => webSearchClient.fetch(options),
    weather: fetchNanjingWeather,
  });
  return { webSearchClient, capabilityHost };
}
