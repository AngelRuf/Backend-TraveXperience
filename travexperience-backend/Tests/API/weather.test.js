/**
 * tests/API/weather.test.js
 * -----------------------------------------------------------------------
 * GET /api/v1/weather es una ruta pública (sin JWT). Se valida solo el
 * comportamiento de validación de query params, que no requiere llamar
 * a la API externa de OpenWeatherMap ni tocar la base de datos.
 * -----------------------------------------------------------------------
 */

require('dotenv').config();
const request = require('supertest');
const app = require('../../src/app');

describe('GET /api/v1/weather — validación de query params', () => {
  const originalApiKey = process.env.OPENWEATHER_API_KEY;

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalApiKey === undefined) {
      delete process.env.OPENWEATHER_API_KEY;
    } else {
      process.env.OPENWEATHER_API_KEY = originalApiKey;
    }
  });

  it('debe responder 422 si lat está fuera de rango', async () => {
    const res = await request(app).get('/api/v1/weather').query({ lat: 999, lng: -99 });
    expect(res.status).toBe(422);
  });

  it('debe responder 422 si destination es demasiado corto', async () => {
    const res = await request(app).get('/api/v1/weather').query({ destination: 'x' });
    expect(res.status).toBe(422);
  });

  it('incluye humedad y fog=true cuando el proveedor reporta neblina', async () => {
    process.env.OPENWEATHER_API_KEY = 'test-api-key';
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        city: { name: 'Xicotepec' },
        list: [{
          dt: 1796428800,
          main: { temp: 18, feels_like: 17, humidity: 85 },
          weather: [{ id: 741, description: 'niebla', icon: '50d' }],
          pop: 0.1,
        }],
      }),
    });

    const res = await request(app).get('/api/v1/weather').query({ lat: 20, lng: -98 });

    expect(res.status).toBe(200);
    expect(res.body.data.weather).toMatchObject({
      location: 'Xicotepec',
      temperature: 18,
      feelsLike: 17,
      description: 'niebla',
      icon: '50d',
      rainProbability: 10,
      humidity: 85,
      fog: true,
    });
  });

  it('incluye fog=false cuando el proveedor reporta una condición sin neblina', async () => {
    process.env.OPENWEATHER_API_KEY = 'test-api-key';
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        list: [{
          main: { temp: 22, feels_like: 22, humidity: 45 },
          weather: [{ id: 800, description: 'cielo despejado', icon: '01d' }],
        }],
      }),
    });

    const res = await request(app).get('/api/v1/weather').query({ lat: 21, lng: -98 });

    expect(res.status).toBe(200);
    expect(res.body.data.weather).toMatchObject({ humidity: 45, fog: false });
  });

  it('detecta neblina por la descripción cuando no hay código meteorológico', async () => {
    process.env.OPENWEATHER_API_KEY = 'test-api-key';
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        list: [{
          main: { temp: 18, feels_like: 17, humidity: 85 },
          weather: [{ description: 'neblina' }],
        }],
      }),
    });

    const res = await request(app).get('/api/v1/weather').query({ lat: 23, lng: -98 });

    expect(res.status).toBe(200);
    expect(res.body.data.weather.fog).toBe(true);
  });

  it('omite humedad y fog cuando el proveedor no entrega esos datos', async () => {
    process.env.OPENWEATHER_API_KEY = 'test-api-key';
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        list: [{
          main: { temp: 22, feels_like: 22 },
          weather: [{}],
        }],
      }),
    });

    const res = await request(app).get('/api/v1/weather').query({ lat: 22, lng: -98 });

    expect(res.status).toBe(200);
    expect(res.body.data.weather).not.toHaveProperty('humidity');
    expect(res.body.data.weather).not.toHaveProperty('fog');
    expect(res.body.data.weather).toMatchObject({ temperature: 22, feelsLike: 22 });
  });
});
