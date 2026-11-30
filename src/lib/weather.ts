export interface WeatherAdvisory {
  city: string;
  temperatureC: number | null;
  condition: string;
  advisory: string;
  extraBufferMin: number;
  source: "open-meteo" | "unavailable";
}

export function interpretWmoCode(code: number): {
  condition: string;
  advisory: string;
  extraBufferMin: number;
} {
  if (code === 0 || code === 1) {
    return {
      condition: "Clear / Sunny",
      advisory: "Clear travel conditions across roads, rail, and airports.",
      extraBufferMin: 0,
    };
  }
  if (code === 2 || code === 3) {
    return {
      condition: "Partly Cloudy",
      advisory: "Normal visibility and smooth multimodal transfers expected.",
      extraBufferMin: 0,
    };
  }
  if (code === 45 || code === 48) {
    return {
      condition: "Fog / Low Visibility",
      advisory: "Fog may delay morning trains and flights. Keep +20 min extra transfer buffer.",
      extraBufferMin: 20,
    };
  }
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) {
    return {
      condition: "Rain / Showers",
      advisory: "Wet roads can slow cabs and autos. Prefer covered metro/cab transfers (+15 min buffer).",
      extraBufferMin: 15,
    };
  }
  if (code >= 95) {
    return {
      condition: "Thunderstorm",
      advisory: "Severe weather risk for flights and open bike taxis. Choose enclosed cab/rail options (+30 min buffer).",
      extraBufferMin: 30,
    };
  }
  return {
    condition: "Moderate Weather",
    advisory: "Check local traffic before leaving for your station or airport.",
    extraBufferMin: 5,
  };
}

export async function fetchDestinationWeather(
  city: string,
  lat: number,
  lng: number
): Promise<WeatherAdvisory> {
  const unavailable: WeatherAdvisory = {
    city, temperatureC: null, condition: "Weather unavailable",
    advisory: "Check the India Meteorological Department forecast before departure.", extraBufferMin: 0, source: "unavailable",
  };
  // The public Open-Meteo API is licensed for non-commercial use.
  if (process.env.NODE_ENV === "production" || process.env.TRAVELONE_WEATHER_DISABLED === "true") return unavailable;
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=temperature_2m,weather_code&timezone=Asia%2FKolkata`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3500), next: { revalidate: 1800 } });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const temp =
      typeof data?.current?.temperature_2m === "number"
        ? Math.round(data.current.temperature_2m)
        : null;
    const wmo: unknown = data?.current?.weather_code;
    if (typeof wmo !== "number" || !Number.isInteger(wmo)) return unavailable;
    const info = interpretWmoCode(wmo);

    return {
      city,
      temperatureC: temp,
      condition: info.condition,
      advisory:
        temp !== null && temp >= 40
          ? `High heat (${temp}°C). Prefer AC transport and avoid long walking legs.`
          : info.advisory,
      extraBufferMin: info.extraBufferMin,
      source: "open-meteo",
    };
  } catch {
    return unavailable;
  }
}
