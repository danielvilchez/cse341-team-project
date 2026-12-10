import { describe, expect, test, beforeAll } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { getDb } from '../src/db/connect.js';
import { createUser } from '../src/models/users.js';
import { updateUserById } from '../src/models/users.js';

const password = 'TestPassword123';

const createAccount = async (username, role = 'customer') => {
  const user = await createUser(`${username} User`, username, `${username}@example.com`, password);
  if (role === 'admin') {
    await updateUserById(user._id.toString(), { role });
  }
  return user;
};

const login = async (user) => {
  const agent = request.agent(app);
  await agent.post('/login').send({ identifier: user.email, password });
  return agent;
};

describe('Trips API - Write Operations', () => {
  test('POST /api/trips creates a trip as admin', async () => {
    const admin = await createAccount('admin', 'admin');
    const agent = await login(admin);
    
    const response = await agent.post('/api/trips').send({
      id: 'test-trip',
      name: 'Test Trip',
      region: 'central',
      startStation: 'Tokyo',
      endStation: 'Kyoto',
      duration: 2.5
    });
    
    expect(response.status).toBe(201);
    expect(response.body.name).toBe('Test Trip');
    
    const saved = await getDb().collection('trips').findOne({ id: 'test-trip' });
    expect(saved).not.toBeNull();
  });

  test('POST /api/trips rejects unauthenticated users', async () => {
    const response = await request(app).post('/api/trips').send({ id: 'x', name: 'x', region: 'x' });
    expect(response.status).toBe(401);
  });

  test('POST /api/trips rejects non-admin users', async () => {
    const customer = await createAccount('customer');
    const agent = await login(customer);
    const response = await agent.post('/api/trips').send({ id: 'x', name: 'x', region: 'x' });
    expect(response.status).toBe(403);
  });

  test('PUT /api/trips/:id updates a trip as admin', async () => {
    const admin = await createAccount('admin2', 'admin');
    const agent = await login(admin);
    
    const response = await agent.put('/api/trips/alpine-panorama').send({
      name: 'Updated Alpine',
      region: 'central'
    });
    
    expect(response.status).toBe(200);
    expect(response.body.name).toBe('Updated Alpine');
  });

  test('DELETE /api/trips/:id deletes a trip as admin', async () => {
    const admin = await createAccount('admin3', 'admin');
    const agent = await login(admin);
    
    const response = await agent.delete('/api/trips/romantic-gorge');
    
    expect(response.status).toBe(204);
    
    const saved = await getDb().collection('trips').findOne({ id: 'romantic-gorge' });
    expect(saved).toBeNull();
  });
});