import { beforeEach, describe, expect, test } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { getDb } from '../src/db/connect.js';
import { createBooking, getBookingById } from '../src/models/bookings.js';
import { createUser, updateUserById } from '../src/models/users.js';

const bookingRequest = {
  scheduleId: '1',
  tripId: 'alpine-panorama',
  ticketClass: 'standard',
  selectedDay: 'monday',
  passengers: [{
    firstName: 'Alex',
    lastName: 'Example',
    email: 'alex@example.com',
    phone: '555-0100'
  }]
};

// Fixed test credentials: these users are created inside the tests,
// so no real account or .env variable is needed.
const ADMIN = { email: 'admin@test.local', password: 'AdminPass123!' };
const CUSTOMER = { email: 'customer@test.local', password: 'CustomerPass123!' };
const CUSTOMER_EMAIL = CUSTOMER.email;
const OTHER_EMAIL = 'someone-else@example.com'; // someone who is NOT the customer

const MY_BOOKING_ID = 'JR-API-MINE'; // the customer is a passenger
const OTHER_BOOKING_ID = 'JR-API-OTHER'; // the customer is NOT a passenger

const buildBookingData = (id, email) => ({
  ...bookingRequest,
  id,
  passengers: [{
    firstName: 'Test',
    lastName: 'Passenger',
    email,
    phone: '555-0100'
  }]
});

const buildUpdateBody = (email, overrides = {}) => ({
  selectedDay: 'tuesday',
  passengers: [{
    firstName: 'Updated',
    lastName: 'Name',
    email,
    phone: '555-0199'
  }],
  ...overrides
});

// Middlewares respond with { message } and controllers with { error }
const errorText = (response) => response.body.error || response.body.message;

// The login controller reads "identifier" (email or username) and "password"
const loginAs = async ({ email, password }) => {
  const agent = request.agent(app);
  await agent.post('/login').send({ identifier: email, password });
  return agent;
};

// createUser always assigns the "customer" role, so the admin is promoted afterwards
const createAdminAgent = async () => {
  const admin = await createUser('Test Admin', 'test-admin', ADMIN.email, ADMIN.password);
  await updateUserById(admin.id, { role: 'admin' });
  return loginAs(ADMIN);
};

describe('Bookings API', () => {
  test('POST /api/bookings creates a booking and returns 201', async () => {
    const response = await request(app)
      .post('/api/bookings')
      .send({ ...bookingRequest, id: 'CLIENT-PROVIDED-ID' });

    expect(response.status).toBe(201);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.body.booking.id).not.toBe('CLIENT-PROVIDED-ID');
    expect(response.body.booking).toHaveProperty('createdAt');

    const savedBooking = await getDb()
      .collection('bookings')
      .findOne({ id: response.body.booking.id });
    expect(savedBooking).not.toBeNull();
  });

  test('POST /api/bookings rejects invalid booking data', async () => {
    const response = await request(app)
      .post('/api/bookings')
      .send({ ...bookingRequest, ticketClass: 'economy' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid booking data' });
    expect(await getDb().collection('bookings').countDocuments()).toBe(0);
  });

  // GET /api/bookings is now admin only, so these two tests log in as an admin
  test('GET /api/bookings returns an empty bookings array', async () => {
    const adminAgent = await createAdminAgent();

    const response = await adminAgent.get('/api/bookings');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.body).toEqual({ bookings: [] });
  });

  test('GET /api/bookings returns created bookings', async () => {
    const adminAgent = await createAdminAgent();
    await request(app).post('/api/bookings').send(bookingRequest);

    const response = await adminAgent.get('/api/bookings');

    expect(response.status).toBe(200);
    expect(response.body.bookings).toHaveLength(1);
    expect(response.body.bookings[0]).toHaveProperty('ticketClass', 'standard');
  });

  test('GET /api/bookings/:bookingId returns the matching booking', async () => {
    const createdResponse = await request(app)
      .post('/api/bookings')
      .send(bookingRequest);

    const response = await request(app)
      .get(`/api/bookings/${createdResponse.body.booking.id}`);

    expect(response.status).toBe(200);
    expect(response.body.booking).toHaveProperty('id', createdResponse.body.booking.id);
  });

  test('GET /api/bookings/:bookingId returns 404 for an unknown booking code', async () => {
    const response = await request(app).get('/api/bookings/JR-NOT-FOUND');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Booking not found' });
  });
});

describe('Protected bookings API', () => {
  let adminAgent;
  let customerAgent;

  // tests/setup.js drops the whole database before every test,
  // so users, sessions and bookings are recreated here each time.
  beforeEach(async () => {
    await createUser('Test Customer', 'test-customer', CUSTOMER.email, CUSTOMER.password);

    adminAgent = await createAdminAgent();
    customerAgent = await loginAs(CUSTOMER);

    await createBooking(buildBookingData(MY_BOOKING_ID, CUSTOMER_EMAIL));
    await createBooking(buildBookingData(OTHER_BOOKING_ID, OTHER_EMAIL));
  });

  describe('login sanity check', () => {
    test('admin session is authenticated and customer session is not an admin', async () => {
      // If this fails, the problem is the test login, not the routes
      const adminRes = await adminAgent.get('/api/bookings');
      const customerRes = await customerAgent.get('/api/bookings');

      expect(adminRes.status).toBe(200);
      expect(customerRes.status).toBe(403); // 403 (not 401) confirms the login worked
    });
  });

  describe('GET /api/bookings (admin only)', () => {
    test('returns 401 without a session', async () => {
      const response = await request(app).get('/api/bookings');

      expect(response.status).toBe(401);
      expect(errorText(response)).toBeDefined();
    });

    test('returns 403 for a non-admin and does not leak bookings', async () => {
      const response = await customerAgent.get('/api/bookings');

      expect(response.status).toBe(403);
      expect(response.body.bookings).toBeUndefined();
    });

    test('admin receives all bookings', async () => {
      const response = await adminAgent.get('/api/bookings');

      expect(response.status).toBe(200);
      expect(response.body.bookings).toBeInstanceOf(Array);
      const ids = response.body.bookings.map((booking) => booking.id);
      expect(ids).toContain(MY_BOOKING_ID);
      expect(ids).toContain(OTHER_BOOKING_ID);
    });
  });

  describe('PUT /api/bookings/:id', () => {
    test('401: returns an error without a session and does not change the booking', async () => {
      const response = await request(app)
        .put(`/api/bookings/${MY_BOOKING_ID}`)
        .send(buildUpdateBody(CUSTOMER_EMAIL));

      expect(response.status).toBe(401);
      expect(errorText(response)).toBeDefined();
      const saved = await getBookingById(MY_BOOKING_ID);
      expect(saved.passengers[0].firstName).toBe('Test');
    });

    test('404: returns an error when the booking does not exist', async () => {
      const response = await customerAgent
        .put('/api/bookings/DOES-NOT-EXIST')
        .send(buildUpdateBody(CUSTOMER_EMAIL));

      expect(response.status).toBe(404);
      expect(errorText(response)).toBeDefined();
    });

    test('403: a non-admin who is not a passenger cannot update, and the booking is unchanged', async () => {
      const response = await customerAgent
        .put(`/api/bookings/${OTHER_BOOKING_ID}`)
        .send(buildUpdateBody(OTHER_EMAIL));

      expect(response.status).toBe(403);
      expect(errorText(response)).toBeDefined();
      expect(response.body.updated).toBeUndefined();
      const saved = await getBookingById(OTHER_BOOKING_ID);
      expect(saved.passengers[0].firstName).toBe('Test');
      expect(saved.selectedDay).toBe('monday');
    });

    test('200: a passenger can update their own booking and receives { updated }', async () => {
      const response = await customerAgent
        .put(`/api/bookings/${MY_BOOKING_ID}`)
        .send(buildUpdateBody(CUSTOMER_EMAIL));

      expect(response.status).toBe(200);
      expect(response.body.updated).toBeDefined();
      expect(response.body.updated.id).toBe(MY_BOOKING_ID);
      expect(response.body.updated.selectedDay).toBe('tuesday');
      expect(response.body.updated.passengers[0].firstName).toBe('Updated');

      const saved = await getBookingById(MY_BOOKING_ID);
      expect(saved.passengers[0].firstName).toBe('Updated');
      expect(saved.selectedDay).toBe('tuesday');
    });

    test('200: an admin can update a booking where they are not a passenger', async () => {
      const response = await adminAgent
        .put(`/api/bookings/${OTHER_BOOKING_ID}`)
        .send(buildUpdateBody(OTHER_EMAIL));

      expect(response.status).toBe(200);
      expect(response.body.updated.id).toBe(OTHER_BOOKING_ID);
      const saved = await getBookingById(OTHER_BOOKING_ID);
      expect(saved.passengers[0].firstName).toBe('Updated');
      expect(saved.selectedDay).toBe('tuesday');
    });

    test('400: rejects an empty passengers list and does not change the booking', async () => {
      const response = await customerAgent
        .put(`/api/bookings/${MY_BOOKING_ID}`)
        .send(buildUpdateBody(CUSTOMER_EMAIL, { passengers: [] }));

      expect(response.status).toBe(400);
      expect(errorText(response)).toBeDefined();
      const saved = await getBookingById(MY_BOOKING_ID);
      expect(saved.passengers[0].firstName).toBe('Test');
    });

    test('does not allow changing the booking id through the body', async () => {
      await customerAgent
        .put(`/api/bookings/${MY_BOOKING_ID}`)
        .send(buildUpdateBody(CUSTOMER_EMAIL, { id: 'HACKED-ID' }));

      expect(await getBookingById('HACKED-ID')).toBeNull();
      expect(await getBookingById(MY_BOOKING_ID)).not.toBeNull();
    });
  });

  describe('DELETE /api/bookings/:id', () => {
    test('401: returns an error without a session and does not delete the booking', async () => {
      const response = await request(app).delete(`/api/bookings/${MY_BOOKING_ID}`);

      expect(response.status).toBe(401);
      expect(errorText(response)).toBeDefined();
      expect(await getBookingById(MY_BOOKING_ID)).not.toBeNull();
    });

    test('404: returns an error when the booking does not exist', async () => {
      const response = await customerAgent.delete('/api/bookings/DOES-NOT-EXIST');

      expect(response.status).toBe(404);
      expect(errorText(response)).toBeDefined();
    });

    test('403: a non-admin who is not a passenger cannot delete, and the booking remains', async () => {
      const response = await customerAgent.delete(`/api/bookings/${OTHER_BOOKING_ID}`);

      expect(response.status).toBe(403);
      expect(errorText(response)).toBeDefined();
      expect(response.body.deleted).toBeUndefined();
      expect(await getBookingById(OTHER_BOOKING_ID)).not.toBeNull();
    });

    test('200: a passenger can delete their own booking and receives { deleted }', async () => {
      const response = await customerAgent.delete(`/api/bookings/${MY_BOOKING_ID}`);

      expect(response.status).toBe(200);
      expect(response.body.deleted).toBeDefined();
      expect(response.body.deleted.id).toBe(MY_BOOKING_ID);
      expect(await getBookingById(MY_BOOKING_ID)).toBeNull();
      // It must not delete other bookings
      expect(await getBookingById(OTHER_BOOKING_ID)).not.toBeNull();
    });

    test('200: an admin can delete a booking where they are not a passenger', async () => {
      const response = await adminAgent.delete(`/api/bookings/${OTHER_BOOKING_ID}`);

      expect(response.status).toBe(200);
      expect(response.body.deleted.id).toBe(OTHER_BOOKING_ID);
      expect(await getBookingById(OTHER_BOOKING_ID)).toBeNull();
    });
  });
});
