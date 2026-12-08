import { describe, expect, test } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { getDb } from '../src/db/connect.js';
import {
  createUser,
  updateUserById
} from '../src/models/users.js';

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

const password = 'TestPassword123';

const createAccount = async (username, role = 'customer') => {
  const user = await createUser(
    `${username} User`,
    username,
    `${username}@example.com`,
    password
  );

  if (role === 'admin') {
    await updateUserById(user._id.toString(), { role });
  }

  return user;
};

const login = async (user) => {
  const agent = request.agent(app);

  const response = await agent
    .post('/login')
    .send({
      identifier: user.email,
      password
    });

  expect(response.status).toBe(302);

  return agent;
};

const createBookingFor = async (email) => {
  const response = await request(app)
    .post('/api/bookings')
    .send({
      ...bookingRequest,
      passengers: bookingRequest.passengers.map((passenger) => ({
        ...passenger,
        email
      }))
    });

  expect(response.status).toBe(201);

  return response.body.booking.id;
};

const emptyFilters = {
  ticketClass: null,
  startDate: null,
  endDate: null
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

  test('POST /trips/book creates a booking, ignores client-provided id and redirects (302)', async () => {
    const response = await request(app)
      .post('/trips/book')
      .send({ ...bookingRequest, id: 'CLIENT-PROVIDED-ID' });

    expect(response.status).toBe(302);
    expect(response.headers.location).toMatch(/^\/trips\/confirmation\/.+/);

    // The real booking id comes from the Location header, not the body
    const bookingId = response.headers.location.split('/').pop();

    // The server generated its own id instead of using the client's
    expect(bookingId).not.toBe('CLIENT-PROVIDED-ID');

    const savedBooking = await getDb()
      .collection('bookings')
      .findOne({ id: bookingId });
    expect(savedBooking).not.toBeNull();
    expect(savedBooking.tripId).toBe(bookingRequest.tripId);
    expect(savedBooking.ticketClass).toBe(bookingRequest.ticketClass);

    // Nothing was ever saved under the client-provided id
    const spoofed = await getDb()
      .collection('bookings')
      .findOne({ id: 'CLIENT-PROVIDED-ID' });
    expect(spoofed).toBeNull();
  });

  test('POST /api/bookings rejects invalid booking data', async () => {
    const response = await request(app)
      .post('/api/bookings')
      .send({ ...bookingRequest, ticketClass: 'economy' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid booking data' });
  });

  test('POST /trips/book rejects invalid booking data', async () => {
    const response = await request(app)
      .post('/trips/book')
      .send({ ...bookingRequest, ticketClass: 'economy' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid booking data' });
  });

  test('POST /api/bookings rejects invalid tickets', async () => {
    const response = await request(app)
      .post('/api/bookings')
      .send({ ...bookingRequest, selectedDay: 'wednesday', ticketClass: 'premium' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid booking data' });
  });

  test('POST /trips/book rejects invalid tickets', async () => {
    const response = await request(app)
      .post('/trips/book')
      .send({ ...bookingRequest, selectedDay: 'wednesday', ticketClass: 'premium' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid booking data' });
  });

  test('POST /api/bookings rejects invalid days', async () => {
    const response = await request(app)
      .post('/api/bookings')
      // The day is named 'wersday' instead of 'wednesday' on purpose
      // so that we can test what happens if the user uses a day that does not exist
      .send({ ...bookingRequest, selectedDay: 'wersday' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid booking data' });
    expect(await getDb().collection('bookings').countDocuments()).toBe(0);
  });

  test('POST /trips/book rejects invalid days', async () => {
    const response = await request(app)
      .post('/trips/book')
      // The day is named 'wersday' instead of 'wednesday' on purpose
      // so that we can test what happens if the user uses a day that does not exist
      .send({ ...bookingRequest, selectedDay: 'wersday' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ error: 'Invalid booking data' });
  });

  test('GET /api/bookings returns an empty paginated response', async () => {
    const response = await request(app).get('/api/bookings');

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toContain('application/json');
    expect(response.body).toEqual({
      data: [],
      meta: {
        page: 1,
        limit: 10,
        total: 0,
        totalPages: 0,
        sort: 'createdAt',
        order: 'desc',
        filters: emptyFilters
      }
    });
  });

  test('GET /api/bookings returns created bookings with pagination metadata', async () => {
    await request(app).post('/api/bookings').send(bookingRequest);

    const response = await request(app).get('/api/bookings');

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0]).toHaveProperty('ticketClass', 'standard');
    expect(response.body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 1,
      totalPages: 1,
      sort: 'createdAt',
      order: 'desc',
      filters: emptyFilters
    });
  });

  test('GET /api/bookings supports pagination parameters', async () => {
    for (let i = 0; i < 5; i += 1) {
      await request(app).post('/api/bookings').send(bookingRequest);
    }

    const response = await request(app)
      .get('/api/bookings?page=2&limit=2');

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(2);
    expect(response.body.meta).toEqual({
      page: 2,
      limit: 2,
      total: 5,
      totalPages: 3,
      sort: 'createdAt',
      order: 'desc',
      filters: emptyFilters
    });
  });

  test('GET /api/bookings filters bookings by ticket class', async () => {
    await request(app).post('/api/bookings').send(bookingRequest);
    await request(app).post('/api/bookings').send({
      ...bookingRequest,
      ticketClass: 'premium'
    });

    const response = await request(app)
      .get('/api/bookings?ticketClass=premium');

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].ticketClass).toBe('premium');
    expect(response.body.meta.total).toBe(1);
    expect(response.body.meta.filters).toEqual({
      ticketClass: 'premium',
      startDate: null,
      endDate: null
    });
  });

  test('GET /api/bookings filters bookings by creation date range', async () => {
    const oldBooking = {
      ...bookingRequest,
      id: 'JR-OLD-BOOKING',
      createdAt: new Date('2026-01-10T12:00:00.000Z')
    };

    const newBooking = {
      ...bookingRequest,
      id: 'JR-NEW-BOOKING',
      createdAt: new Date('2026-01-20T12:00:00.000Z')
    };

    await getDb().collection('bookings').insertMany([
      oldBooking,
      newBooking
    ]);

    const response = await request(app)
      .get('/api/bookings?startDate=2026-01-15&endDate=2026-01-25');

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].id).toBe('JR-NEW-BOOKING');
    expect(response.body.meta.filters).toEqual({
      ticketClass: null,
      startDate: '2026-01-15',
      endDate: '2026-01-25'
    });
  });

  test('GET /api/bookings combines ticket class and date filters', async () => {
    await getDb().collection('bookings').insertMany([
      {
        ...bookingRequest,
        id: 'JR-STANDARD',
        ticketClass: 'standard',
        createdAt: new Date('2026-01-20T12:00:00.000Z')
      },
      {
        ...bookingRequest,
        id: 'JR-PREMIUM-IN-RANGE',
        ticketClass: 'premium',
        createdAt: new Date('2026-01-20T12:00:00.000Z')
      },
      {
        ...bookingRequest,
        id: 'JR-PREMIUM-OUT-OF-RANGE',
        ticketClass: 'premium',
        createdAt: new Date('2026-02-20T12:00:00.000Z')
      }
    ]);

    const response = await request(app)
      .get('/api/bookings?ticketClass=premium&startDate=2026-01-15&endDate=2026-01-25');

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].id).toBe('JR-PREMIUM-IN-RANGE');
    expect(response.body.meta.total).toBe(1);
  });

  test.each([
    ['invalid ticket class', '/api/bookings?ticketClass=economy'],
    ['invalid start date format', '/api/bookings?startDate=15-01-2026'],
    ['invalid end date format', '/api/bookings?endDate=2026/01/25'],
    ['invalid calendar date', '/api/bookings?startDate=2026-02-30'],
    ['start date after end date', '/api/bookings?startDate=2026-02-01&endDate=2026-01-01']
  ])('GET /api/bookings rejects invalid filters: %s', async (_description, url) => {
    const response = await request(app).get(url);

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty('error');
  });

  test.each([
    ['page=0', '/api/bookings?page=0'],
    ['negative page', '/api/bookings?page=-1'],
    ['non-numeric page', '/api/bookings?page=abc'],
    ['limit=0', '/api/bookings?limit=0'],
    ['non-numeric limit', '/api/bookings?limit=abc'],
    ['limit greater than 100', '/api/bookings?limit=101']
  ])('GET /api/bookings rejects invalid pagination: %s', async (_description, url) => {
    const response = await request(app).get(url);

    expect(response.status).toBe(400);
    expect(response.body).toHaveProperty('error');
  });

  test('GET /api/bookings returns no results when filters have no matches', async () => {
    await getDb().collection('bookings').insertMany([
      {
        ...bookingRequest,
        id: 'JR-STANDARD-01',
        ticketClass: 'standard',
        createdAt: new Date('2026-01-10T12:00:00.000Z')
      },
      {
        ...bookingRequest,
        id: 'JR-PREMIUM-01',
        ticketClass: 'premium',
        createdAt: new Date('2026-01-11T12:00:00.000Z')
      }
    ]);

    const response = await request(app)
      .get('/api/bookings?ticketClass=first');

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
    expect(response.body.meta).toEqual({
      page: 1,
      limit: 10,
      total: 0,
      totalPages: 0,
      sort: 'createdAt',
      order: 'desc',
      filters: {
        ticketClass: 'first',
        startDate: null,
        endDate: null
      }
    });
  });

  test('GET /api/bookings returns the remaining booking on the last page', async () => {
    const bookings = Array.from({ length: 5 }, (_, index) => ({
      ...bookingRequest,
      id: `JR-PAGE-${index + 1}`,
      createdAt: new Date(`2026-01-${String(index + 1).padStart(2, '0')}T12:00:00.000Z`)
    }));

    await getDb().collection('bookings').insertMany(bookings);

    const response = await request(app)
      .get('/api/bookings?page=3&limit=2');

    expect(response.status).toBe(200);
    expect(response.body.data).toHaveLength(1);
    expect(response.body.data[0].id).toBe('JR-PAGE-1');
    expect(response.body.meta).toEqual({
      page: 3,
      limit: 2,
      total: 5,
      totalPages: 3,
      sort: 'createdAt',
      order: 'desc',
      filters: emptyFilters
    });
  });

  test('GET /api/bookings returns an empty page when the requested page exceeds the total pages', async () => {
    const bookings = Array.from({ length: 5 }, (_, index) => ({
      ...bookingRequest,
      id: `JR-OUT-OF-RANGE-${index + 1}`,
      createdAt: new Date(`2026-01-${String(index + 1).padStart(2, '0')}T12:00:00.000Z`)
    }));

    await getDb().collection('bookings').insertMany(bookings);

    const response = await request(app)
      .get('/api/bookings?page=4&limit=2');

    expect(response.status).toBe(200);
    expect(response.body.data).toEqual([]);
    expect(response.body.meta).toEqual({
      page: 4,
      limit: 2,
      total: 5,
      totalPages: 3,
      sort: 'createdAt',
      order: 'desc',
      filters: emptyFilters
    });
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

  // UPDATE BOOKING TESTS

  test('PUT /api/bookings/:bookingId allows a customer to update their own booking', async () => {
    const user = await createAccount('customer-update');
    const agent = await login(user);
    const bookingId = await createBookingFor(user.email);

    const response = await agent
      .put(`/api/bookings/${bookingId}`)
      .send({ ticketClass: 'premium' });

    expect(response.status).toBe(200);
    expect(response.body.booking.ticketClass).toBe('premium');

    const savedBooking = await getDb()
      .collection('bookings')
      .findOne({ id: bookingId });

    expect(savedBooking.ticketClass).toBe('premium');
  });

  test('PUT /api/bookings/:bookingId rejects an unauthenticated user', async () => {
    const response = await request(app)
      .put('/api/bookings/JR-ANY-BOOKING')
      .send({ ticketClass: 'premium' });

    expect(response.status).toBe(401);
  });

  test('PUT /api/bookings/:bookingId prevents a customer from updating another customer booking', async () => {
    const owner = await createAccount('booking-owner');
    const otherUser = await createAccount('other-customer');
    const agent = await login(otherUser);
    const bookingId = await createBookingFor(owner.email);

    const response = await agent
      .put(`/api/bookings/${bookingId}`)
      .send({ ticketClass: 'premium' });

    expect(response.status).toBe(403);

    const savedBooking = await getDb()
      .collection('bookings')
      .findOne({ id: bookingId });

    expect(savedBooking.ticketClass).toBe('standard');
  });

  test('PUT /api/bookings/:bookingId allows an admin to update any booking', async () => {
    const owner = await createAccount('admin-booking-owner');
    const admin = await createAccount('booking-admin', 'admin');
    const agent = await login(admin);
    const bookingId = await createBookingFor(owner.email);

    const response = await agent
      .put(`/api/bookings/${bookingId}`)
      .send({ ticketClass: 'first' });

    expect(response.status).toBe(200);
    expect(response.body.booking.ticketClass).toBe('first');
  });

  test('PUT /api/bookings/:bookingId rejects invalid booking data', async () => {
    const user = await createAccount('invalid-update');
    const agent = await login(user);
    const bookingId = await createBookingFor(user.email);

    const response = await agent
      .put(`/api/bookings/${bookingId}`)
      .send({ ticketClass: 'economy' });

    expect(response.status).toBe(400);
  });

  test('PUT /api/bookings/:bookingId returns 404 for a nonexistent booking', async () => {
    const user = await createAccount('missing-update');
    const agent = await login(user);

    const response = await agent
      .put('/api/bookings/JR-NOT-FOUND')
      .send({ ticketClass: 'premium' });

    expect(response.status).toBe(404);
  });

  test('PUT /api/bookings/:bookingId rejects an empty update', async () => {
    const user = await createAccount('empty-update');
    const agent = await login(user);
    const bookingId = await createBookingFor(user.email);

    const response = await agent
      .put(`/api/bookings/${bookingId}`)
      .send({});

    expect(response.status).toBe(400);
  });

  // DELETE BOOKING TESTS

  test('DELETE /api/bookings/:bookingId allows a customer to delete their own booking', async () => {
    const user = await createAccount('customer-delete');
    const agent = await login(user);
    const bookingId = await createBookingFor(user.email);

    const response = await agent
      .delete(`/api/bookings/${bookingId}`);

    expect(response.status).toBe(204);

    const savedBooking = await getDb()
      .collection('bookings')
      .findOne({ id: bookingId });

    expect(savedBooking).toBeNull();
  });

  test('DELETE /api/bookings/:bookingId rejects an unauthenticated user', async () => {
    const response = await request(app)
      .delete('/api/bookings/JR-ANY-BOOKING');

    expect(response.status).toBe(401);
  });

  test('DELETE /api/bookings/:bookingId prevents a customer from deleting another customer booking', async () => {
    const owner = await createAccount('delete-owner');
    const otherUser = await createAccount('delete-other');
    const agent = await login(otherUser);
    const bookingId = await createBookingFor(owner.email);

    const response = await agent
      .delete(`/api/bookings/${bookingId}`);

    expect(response.status).toBe(403);

    const savedBooking = await getDb()
      .collection('bookings')
      .findOne({ id: bookingId });

    expect(savedBooking).not.toBeNull();
  });

  test('DELETE /api/bookings/:bookingId allows an admin to delete any booking', async () => {
    const owner = await createAccount('admin-delete-owner');
    const admin = await createAccount('delete-admin', 'admin');
    const agent = await login(admin);
    const bookingId = await createBookingFor(owner.email);

    const response = await agent
      .delete(`/api/bookings/${bookingId}`);

    expect(response.status).toBe(204);

    const savedBooking = await getDb()
      .collection('bookings')
      .findOne({ id: bookingId });

    expect(savedBooking).toBeNull();
  });

  test('DELETE /api/bookings/:bookingId returns 404 for a nonexistent booking', async () => {
    const user = await createAccount('missing-delete');
    const agent = await login(user);

    const response = await agent
      .delete('/api/bookings/JR-NOT-FOUND');

    expect(response.status).toBe(404);
  });

  test('GET /api/my-bookings returns 401 for unauthenticated requests', async () => {
    const response = await request(app).get('/api/my-bookings');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      message: 'Authentication required'
    });
  });

  test('GET /api/my-bookings returns 403 for an authenticated admin', async () => {
    const admin = await createAccount('adminbookings', 'admin');
    const agent = await login(admin);

    const response = await agent.get('/api/my-bookings');

    expect(response.status).toBe(403);
    expect(response.body).toEqual({ message: 'Forbidden' });
  });

  test('GET /api/my-bookings returns only the authenticated customer bookings', async () => {
    const customer = await createAccount('customerbookings');
    const otherCustomer = await createAccount('otherbookings');

    await getDb().collection('bookings').insertMany([
      {
        ...bookingRequest,
        id: 'JR-CUSTOMER-BOOKING',
        passengers: [{
          ...bookingRequest.passengers[0],
          email: customer.email
        }]
      },
      {
        ...bookingRequest,
        id: 'JR-OTHER-BOOKING',
        passengers: [{
          ...bookingRequest.passengers[0],
          email: otherCustomer.email
        }]
      }
    ]);

    const agent = await login(customer);
    const response = await agent.get('/api/my-bookings');

    expect(response.status).toBe(200);
    expect(response.body.bookings).toHaveLength(1);
    expect(response.body.bookings[0].id).toBe('JR-CUSTOMER-BOOKING');
  });

  test('GET /api/my-bookings returns an empty array when the customer has no bookings', async () => {
    const customer = await createAccount('emptybookings');
    const agent = await login(customer);

    const response = await agent.get('/api/my-bookings');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ bookings: [] });
  });
});