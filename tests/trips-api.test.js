import { describe, expect, test } from 'vitest';
import request from 'supertest';
import app from '../app.js';

describe('Trips API', () => {
  describe('GET /api/trips', () => {
    test('returns a paginated list of trips', async () => {
      const response = await request(app).get('/api/trips');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('data');
      expect(response.body).toHaveProperty('pagination');
      expect(response.body.data).toBeInstanceOf(Array);
      expect(response.body.pagination.page).toBe(1);
      expect(response.body.pagination.limit).toBe(10);
      expect(response.body.pagination).toHaveProperty('totalItems');
      expect(response.body.pagination).toHaveProperty('totalPages');
      expect(response.body.pagination).toHaveProperty('hasNextPage');
      expect(response.body.pagination).toHaveProperty('hasPreviousPage');
    });

    test('respects the limit parameter', async () => {
      const response = await request(app).get('/api/trips?limit=2');

      expect(response.status).toBe(200);
      expect(response.body.data.length).toBeLessThanOrEqual(2);
      expect(response.body.pagination.limit).toBe(2);
    });

    test('respects the page parameter', async () => {
      const response = await request(app).get('/api/trips?page=2&limit=2');

      expect(response.status).toBe(200);
      expect(response.body.pagination.page).toBe(2);
    });

    test('returns 400 for invalid pagination parameters', async () => {
      const response = await request(app).get('/api/trips?page=abc');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('errors');
    });

    test('returns 400 when limit exceeds 50', async () => {
      const response = await request(app).get('/api/trips?limit=100');

      expect(response.status).toBe(400);
      expect(response.body).toHaveProperty('errors');
    });
  });

  describe('GET /api/trips/:id', () => {
    test('returns a single trip for a valid id', async () => {
      const response = await request(app).get('/api/trips/alpine-panorama');

      expect(response.status).toBe(200);
      expect(response.body).toHaveProperty('id', 'alpine-panorama');
      expect(response.body).toHaveProperty('name');
    });

    test('returns 404 for a non-existent id', async () => {
      const response = await request(app).get('/api/trips/does-not-exist');

      expect(response.status).toBe(404);
      expect(response.body).toHaveProperty('message');
    });
  });

  describe('GET /api/trips - Search and Filters', () => {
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
  });
});