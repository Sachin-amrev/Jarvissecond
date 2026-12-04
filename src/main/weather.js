'use strict';
// Live weather from Open-Meteo (free, no API key). Only the city name you
// set in Settings is sent, to look up its coordinates.
const settings = require('./settings');

const CODES = {
  0: ['Clear sky', '☀️', '🌙'], 1: ['Mainly clear', '🌤️', '🌙'], 2: ['Partly cloudy', '⛅', '☁️'], 3: ['Overcast', '☁️', '☁️'],
  45: ['Fog', '🌫️'], 48: ['Freezing fog', '🌫️'],
  51: ['Light drizzle', '🌦️'], 53: ['Drizzle', '🌦️'], 55: ['Heavy drizzle', '🌧️'], 56: ['Freezing drizzle', '🌧️'], 57: ['Freezing drizzle', '🌧️'],
  61: ['Light rain', '🌦️'], 63: ['Rain', '🌧️'], 65: ['Heavy rain', '🌧️'], 66: ['Freezing rain', '🌧️'], 67: ['Freezing rain', '🌧️'],
  71: ['Light snow', '🌨️'], 73: ['Snow', '🌨️'], 75: ['Heavy snow', '❄️'], 77: ['Snow grains', '🌨️'],
  80: ['Rain showers', '🌦️'], 81: ['Rain showers', '🌧️'], 82: ['Violent showers', '⛈️'], 85: ['Snow showers', '🌨️'], 86: ['Snow showers', '❄️'],
  95: ['Thunderstorm', '⛈️'], 96: ['Thunderstorm, hail', '⛈️'], 99: ['Thunderstorm, hail', '⛈️'],
};
const describe = (code, isDay = 1) => {
  const c = CODES[code] || ['Unknown', '🌡️'];
  return { label: c[0], icon: !isDay && c[2] ? c[2] : c[1] };
};

const geoCache = new Map();
let cache = { key: '', at: 0, data: null };

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error(`Weather service error (${res.status}).`);
  return res.json();
}

async function geocode(city) {
  const k = city.toLowerCase();
  if (geoCache.has(k)) return geoCache.get(k);
  const j = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=en&format=json`);
  const r = j.results && j.results[0];
  if (!r) throw new Error(`I couldn't find a place called "${city}".`);
  const place = { lat: r.latitude, lon: r.longitude, name: r.name, country: r.country_code || r.country || '' };
  geoCache.set(k, place);
  return place;
}

/** city: optional override; otherwise the Settings city. */
async function get({ city, force = false } = {}) {
  const s = settings.load();
  const target = String(city || s.weatherCity || '').trim().slice(0, 80);
  if (!target) return { configured: false };
  const unit = s.tempUnit === 'fahrenheit' ? 'fahrenheit' : 'celsius';
  const key = `${target.toLowerCase()}|${unit}`;
  if (!force && cache.key === key && Date.now() - cache.at < 10 * 60 * 1000) return cache.data;

  const place = await geocode(target);
  const q = new URLSearchParams({
    latitude: place.lat, longitude: place.lon, timezone: 'auto', forecast_days: '5', temperature_unit: unit, wind_speed_unit: 'kmh',
    current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  });
  const j = await getJson(`https://api.open-meteo.com/v1/forecast?${q}`);
  const cur = j.current;
  const now = describe(cur.weather_code, cur.is_day);
  const data = {
    configured: true,
    city: place.name,
    country: place.country,
    unit: unit === 'fahrenheit' ? '°F' : '°C',
    temp: Math.round(cur.temperature_2m),
    feels: Math.round(cur.apparent_temperature),
    humidity: cur.relative_humidity_2m,
    wind: Math.round(cur.wind_speed_10m),
    ...now,
    daily: j.daily.time.map((d, i) => ({
      day: i === 0 ? 'Today' : new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short' }),
      max: Math.round(j.daily.temperature_2m_max[i]),
      min: Math.round(j.daily.temperature_2m_min[i]),
      rain: j.daily.precipitation_probability_max ? j.daily.precipitation_probability_max[i] : null,
      ...describe(j.daily.weather_code[i]),
    })),
    updatedAt: Date.now(),
  };
  if (!city || city.toLowerCase() === String(s.weatherCity).toLowerCase()) cache = { key, at: Date.now(), data };
  return data;
}

function start(onUpdate) {
  const tick = () => get().then(onUpdate).catch((e) => onUpdate({ configured: true, error: e.message }));
  tick();
  const t = setInterval(tick, 15 * 60 * 1000);
  return { stop: () => clearInterval(t), refresh: () => get({ force: true }).then(onUpdate).catch((e) => onUpdate({ configured: true, error: e.message })) };
}

module.exports = { get, start };
