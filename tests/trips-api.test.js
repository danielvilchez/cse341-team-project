import { describe, expect, test } from 'vitest';
import request from 'supertest';
import app from '../app.js';

 describe('GET /api/trips - Search, Filter, and Sort', () => {
    test('searches by q parameter', async () => {
      const response = await request(app).get('/api/trips?q=sakura');
      expect(response.status).toBe(200);
      expect(response.body.data.length).toBeGreaterThan(0);
      expect(response.body.data[0].name).toContain('Sakura');
    });

    test('filters by region', async () => {
      const response = await request(app).get('/api/trips?region=central');
      expect(response.status).toBe(200);
      response.body.data.forEach(trip => {
        expect(trip.region).toBe('central');
      });
    });

    test('filters by season', async () => {
      const response = await request(app).get('/api/trips?season=autumn');
      expect(response.status).toBe(200);
      response.body.data.forEach(trip => {
        expect(trip.bestSeason).toBe('autumn');
      });
    });

    test('combines search and filter', async () => {
      const response = await request(app).get('/api/trips?q=alpine&region=central');
      expect(response.status).toBe(200);
      response.body.data.forEach(trip => {
        expect(trip.region).toBe('central');
      });
    });

    test('returns 400 for invalid sort field', async () => {
      const response = await request(app).get('/api/trips?sort=invalidField');
      expect(response.status).toBe(400);
    });

    test('returns 400 for invalid sort order', async () => {
      const response = await request(app).get('/api/trips?order=wrong');
      expect(response.status).toBe(400);
    });

    test('escapes regex metacharacters in search', async () => {
      const response = await request(app).get('/api/trips?q=[');
      expect(response.status).toBe(200);
    });

    test('returns empty data when no trips match search', async () => {
      const response = await request(app).get('/api/trips?q=xyzabc123');
      expect(response.status).toBe(200);
      expect(response.body.data).toEqual([]);
    });

    // --- NEW TESTS based on Felipe's feedback ---
    test('returns 400 for repeated q parameters', async () => {
      const response = await request(app).get('/api/trips?q=a&q=b');
      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('errors');
    });

    test('returns 400 for a search longer than 100 characters', async () => {
      const longQuery = 'a'.repeat(101);
      const response = await request(app).get(`/api/trips?q=${longQuery}`);
      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('errors');
    });
  });