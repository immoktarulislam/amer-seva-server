import { env } from "../config/env.js";
import { getOrCreateCompanySettings } from "./settings.service.js";

export interface WeatherPayload {
  temperatureC: number;
  feelsLikeC: number;
  humidity: number;
  windSpeedKmh: number;
  condition: string;
  weatherCode: number;
  city: string;
  country: string;
  updatedAt: string;
  provider: string;
}

const WEATHER_CODE_LABELS: Record<number, string> = {
  0: "Clear Sky",
  1: "Mainly Clear",
  2: "Partly Cloudy",
  3: "Overcast",
  45: "Foggy",
  48: "Depositing Rime Fog",
  51: "Light Drizzle",
  53: "Moderate Drizzle",
  61: "Light Rain",
  63: "Moderate Rain",
  65: "Heavy Rain",
  71: "Light Snow",
  80: "Rain Showers",
  95: "Thunderstorm",
};

let cachedWeather: { key: string; expiresAt: number; data: WeatherPayload } | null =
  null;

export async function getCompanyWeather(): Promise<WeatherPayload> {
  const settings = await getOrCreateCompanySettings();
  const { latitude, longitude, city, country } = settings.location;
  const cacheKey = `${latitude.toFixed(3)},${longitude.toFixed(3)}`;

  if (cachedWeather && cachedWeather.key === cacheKey && Date.now() < cachedWeather.expiresAt) {
    return cachedWeather.data;
  }

  try {
    if (env.WEATHER_PROVIDER === "openweathermap" && env.WEATHER_API_KEY) {
      const url = `https://api.openweathermap.org/data/2.5/weather?lat=${latitude}&lon=${longitude}&units=metric&appid=${encodeURIComponent(env.WEATHER_API_KEY)}`;
      const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const json = (await res.json()) as {
          main?: { temp?: number; feels_like?: number; humidity?: number };
          wind?: { speed?: number };
          weather?: Array<{ main?: string; id?: number }>;
        };
        const data: WeatherPayload = {
          temperatureC: Math.round((json.main?.temp ?? 0) * 10) / 10,
          feelsLikeC: Math.round((json.main?.feels_like ?? 0) * 10) / 10,
          humidity: json.main?.humidity ?? 0,
          windSpeedKmh: Math.round(((json.wind?.speed ?? 0) * 3.6) * 10) / 10,
          condition: json.weather?.[0]?.main ?? "Clear",
          weatherCode: json.weather?.[0]?.id ?? 0,
          city,
          country,
          updatedAt: new Date().toISOString(),
          provider: "openweathermap",
        };
        cachedWeather = { key: cacheKey, expiresAt: Date.now() + 10 * 60_000, data };
        return data;
      }
    }

    // Open-Meteo (no API key required, production-grade open forecast)
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m`;
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) {
      throw new Error(`Weather API responded with status ${res.status}`);
    }

    const json = (await res.json()) as {
      current?: {
        temperature_2m?: number;
        apparent_temperature?: number;
        relative_humidity_2m?: number;
        wind_speed_10m?: number;
        weather_code?: number;
      };
    };

    const code = json.current?.weather_code ?? 0;
    const data: WeatherPayload = {
      temperatureC: json.current?.temperature_2m ?? 0,
      feelsLikeC: json.current?.apparent_temperature ?? 0,
      humidity: json.current?.relative_humidity_2m ?? 0,
      windSpeedKmh: json.current?.wind_speed_10m ?? 0,
      condition: WEATHER_CODE_LABELS[code] ?? "Fair",
      weatherCode: code,
      city,
      country,
      updatedAt: new Date().toISOString(),
      provider: "open-meteo",
    };

    cachedWeather = { key: cacheKey, expiresAt: Date.now() + 10 * 60_000, data };
    return data;
  } catch {
    // Graceful fallback if offline or external weather API is unreachable
    return {
      temperatureC: 26,
      feelsLikeC: 27,
      humidity: 60,
      windSpeedKmh: 10,
      condition: "Weather Service Unavailable",
      weatherCode: 0,
      city,
      country,
      updatedAt: new Date().toISOString(),
      provider: "offline-fallback",
    };
  }
}
