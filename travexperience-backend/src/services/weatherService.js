/**
 * services/weatherService.js
 * -----------------------------------------------------------------------
 * Integración con OpenWeatherMap.
 * Usa el endpoint /forecast (en vez de /weather) porque incluye la
 * probabilidad de lluvia (pop) para el siguiente bloque de 3 horas,
 * dato que la UI de Turismo Local / Itinerarios necesita mostrar.
 *
 * Cachea la respuesta en memoria por par de coordenadas (redondeadas a
 * 2 decimales) durante CACHE_TTL_MS, para no gastar cuota de la API key
 * en cada refresco de pantalla de la App Móvil / Web.
 * -----------------------------------------------------------------------
 */

const logger = require('../utils/logger');

const OPENWEATHER_BASE_URL = 'https://api.openweathermap.org/data/2.5/forecast';
const CACHE_TTL_MS = 12 * 60 * 1000; // 12 minutos
const REQUEST_TIMEOUT_MS = 8000;
const OPEN_METEO_URL = 'https://api.open-meteo.com/v1/forecast';

// Cache en memoria: Map<"lat,lng", { data, expiresAt }>
// NOTA: vive en el proceso Node actual; si se escala a varias instancias
// cada una mantiene su propia caché (suficiente para el piloto).
const cache = new Map();
const forecastCache = new Map();

const roundCoord = (value) => Number(value).toFixed(2);

const buildCacheKey = (lat, lng) => `${roundCoord(lat)},${roundCoord(lng)}`;

const getFromCache = (key) => {
  const entry = cache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return entry.data;
};

const setCache = (key, data) => {
  cache.set(key, { data, expiresAt: Date.now() + CACHE_TTL_MS });
};

const weatherDescriptions = {
  0: 'Despejado',
  1: 'Mayormente despejado',
  2: 'Parcialmente nublado',
  3: 'Nublado',
  45: 'Neblina',
  48: 'Neblina densa',
  51: 'Llovizna ligera',
  61: 'Lluvia ligera',
  63: 'Lluvia moderada',
  65: 'Lluvia fuerte',
  80: 'Chubascos',
  95: 'Tormenta eléctrica',
};

const getFogStatus = (condition) => {
  if (!condition) return undefined;

  const description = condition.description;
  const hasCode = Number.isFinite(condition.id);
  const hasDescription = typeof description === 'string' && description.trim().length > 0;
  if (!hasCode && !hasDescription) return undefined;

  return (
    (hasCode && [701, 741].includes(condition.id)) ||
    (hasDescription && /\b(fog|mist|niebla|neblina|bruma)\b/i.test(description))
  );
};

/**
 * Transforma la respuesta cruda de OpenWeatherMap al payload mínimo que
 * necesita la UI.
 */
const mapForecastToPayload = (raw) => {
  const current = raw.list && raw.list[0];
  if (!current) {
    throw new Error('La respuesta de OpenWeatherMap no contiene pronóstico.');
  }

  const condition = current.weather && current.weather[0];
  const humidity = current.main && current.main.humidity;
  const fog = getFogStatus(condition);

  return {
    location: raw.city ? raw.city.name : null,
    temperature: current.main ? current.main.temp : null,
    feelsLike: current.main ? current.main.feels_like : null,
    description: condition ? condition.description : null,
    icon: condition ? condition.icon : null,
    rainProbability: current.pop !== undefined ? Math.round(current.pop * 100) : null,
    observedAt: current.dt ? new Date(current.dt * 1000).toISOString() : null,
    ...(Number.isFinite(humidity) && humidity >= 0 && humidity <= 100 ? { humidity } : {}),
    ...(fog !== undefined ? { fog } : {}),
  };
};

/**
 * Obtiene el clima para unas coordenadas dadas, usando caché en memoria.
 * Lanza un Error simple (no AppError) si algo falla; el controlador es
 * quien decide cómo traducir eso a una respuesta HTTP.
 * @param {number|string} lat
 * @param {number|string} lng
 */
const getWeatherByCoords = async (lat, lng) => {
  const latitude = Number(lat);
  const longitude = Number(lng);

  if (Number.isNaN(latitude) || Number.isNaN(longitude)) {
    throw new Error('Coordenadas inválidas.');
  }

  const cacheKey = buildCacheKey(latitude, longitude);
  const cached = getFromCache(cacheKey);
  if (cached) {
    return { ...cached, cached: true };
  }

  const apiKey = process.env.OPENWEATHER_API_KEY;
  if (!apiKey) {
    throw new Error('OPENWEATHER_API_KEY no está configurada.');
  }

  const url = new URL(OPENWEATHER_BASE_URL);
  url.searchParams.set('lat', latitude);
  url.searchParams.set('lon', longitude);
  url.searchParams.set('units', 'metric');
  url.searchParams.set('lang', 'es');
  url.searchParams.set('appid', apiKey);

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (networkError) {
    logger.error(`Error de red al consultar OpenWeatherMap: ${networkError.message}`);
    throw new Error('No se pudo contactar al servicio de clima.');
  }

  if (!response.ok) {
    logger.warn(`OpenWeatherMap respondió ${response.status} para [${cacheKey}].`);
    throw new Error('El servicio de clima no respondió correctamente.');
  }

  const raw = await response.json();
  const payload = mapForecastToPayload(raw);

  setCache(cacheKey, payload);

  return { ...payload, cached: false };
};

const getForecastByCoords = async (lat, lng) => {
  const latitude = Number(lat);
  const longitude = Number(lng);
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude < -90 ||
    latitude > 90 ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error('Coordenadas inválidas.');
  }

  const cacheKey = buildCacheKey(latitude, longitude);
  const cached = getFromCacheForForecast(cacheKey);
  if (cached) return cached;

  const url = new URL(OPEN_METEO_URL);
  url.searchParams.set('latitude', latitude);
  url.searchParams.set('longitude', longitude);
  url.searchParams.set(
    'daily',
    'weathercode,temperature_2m_max,temperature_2m_min,precipitation_probability_max'
  );
  url.searchParams.set('timezone', 'America/Mexico_City');

  let response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (networkError) {
    logger.error(`Error de red al consultar Open-Meteo: ${networkError.message}`);
    throw new Error('No se pudo contactar al servicio de clima.');
  }

  if (!response.ok) {
    logger.warn(`Open-Meteo respondió ${response.status} para [${cacheKey}].`);
    throw new Error('El servicio de clima no respondió correctamente.');
  }

  const raw = await response.json();
  const daily = raw.daily;
  if (
    !daily ||
    !Array.isArray(daily.time) ||
    !Array.isArray(daily.temperature_2m_min) ||
    !Array.isArray(daily.temperature_2m_max) ||
    !Array.isArray(daily.weathercode)
  ) {
    throw new Error('La respuesta de Open-Meteo no contiene un pronóstico válido.');
  }

  const forecast = daily.time.map((date, index) => ({
    date,
    tempMin: daily.temperature_2m_min[index],
    tempMax: daily.temperature_2m_max[index],
    description: weatherDescriptions[daily.weathercode[index]] || 'Condición variable',
    rainProbability: daily.precipitation_probability_max?.[index] ?? 0,
  }));
  forecastCache.set(cacheKey, { data: forecast, expiresAt: Date.now() + CACHE_TTL_MS });
  return forecast;
};

const getFromCacheForForecast = (key) => {
  const entry = forecastCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    forecastCache.delete(key);
    return null;
  }
  return entry.data;
};

module.exports = { getWeatherByCoords, getForecastByCoords };
