import { readFileSync } from 'node:fs';
import { describe, expect, test, vi } from 'vitest';
import request from 'supertest';
import app from '../app.js';
import { loginUser } from '../src/controllers/auth.js';
import { createUser, verifyPassword } from '../src/models/users.js';
import { requireUserOwnerOrAdmin } from '../src/middleware/auth.js';
import User from '../src/models/schemas/users.js';

const loginView = readFileSync(new URL('../src/views/auth/login.ejs', import.meta.url), 'utf8');

const createLoginRequest = (identifier) => ({
    body: {
        identifier,
        password: 'InitialPassword123'
    },
    session: {
        regenerate(callback) {
            callback(null);
        }
    }
});

const createLoginResponse = () => {
    const response = {
        redirect: vi.fn(),
        render: vi.fn(),
        status: vi.fn()
    };
    response.status.mockReturnValue(response);
    response.render.mockReturnValue(response);
    return response;
};

describe('Login with email or username', () => {
    test('uses a single email-or-username field in the login view', () => {
        expect(loginView).toContain('Email or username:');
        expect(loginView).toContain('name="identifier"');
        expect(loginView).toContain('type="text"');
    });

    test.each(['test@example.com', 'testuser'])(
        'authenticates using %s',
        async (identifier) => {
            await createUser(
                'Test User',
                'testuser',
                'test@example.com',
                'InitialPassword123'
            );
            const req = createLoginRequest(identifier);
            const res = createLoginResponse();
            const next = vi.fn();

            await loginUser(req, res, next);

            expect(res.redirect).toHaveBeenCalledWith('/dashboard');
            expect(req.session.user).toMatchObject({
                name: 'Test User',
                role: 'customer'
            });
            expect(next).not.toHaveBeenCalled();
        }
    );

    test('normalizes the email or username before lookup', async () => {
        await createUser(
            'Test User',
            'testuser',
            'test@example.com',
            'InitialPassword123'
        );
        const req = createLoginRequest('  TESTUSER  ');
        const res = createLoginResponse();

        await loginUser(req, res, vi.fn());

        expect(res.redirect).toHaveBeenCalledWith('/dashboard');
    });

    test('rejects a missing identifier', async () => {
        const req = createLoginRequest('   ');
        const res = createLoginResponse();

        await loginUser(req, res, vi.fn());

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.render).toHaveBeenCalledWith('auth/login', expect.objectContaining({
            error: 'Email or username and password are required.'
        }));
    });
});

describe('User registration', () => {
    const validRegistration = {
        name: 'New User',
        username: 'newuser',
        email: 'newuser@example.com',
        password: 'RegisteredPassword123'
    };

    test('creates a hashed, customer-role user and allows them to log in afterwards', async () => {
        const response = await request(app)
            .post('/register')
            .send(validRegistration);

        expect(response.status).toBe(302);
        expect(response.headers.location).toBe('/login');

        const savedUser = await User.findOne({ email: validRegistration.email })
            .select('+search')
            .populate('role');
        expect(savedUser).not.toBeNull();
        expect(savedUser).toMatchObject({
            name: validRegistration.name,
            username: validRegistration.username,
            email: validRegistration.email
        });
        expect(savedUser.role.name).toBe('customer');
        expect(savedUser.search).toEqual([
            'new user',
            'newuser',
            'newuser@example.com'
        ]);
        expect(savedUser.passwordHash).not.toBe(validRegistration.password);
        await expect(verifyPassword(validRegistration.password, savedUser.passwordHash))
            .resolves.toBe(true);

        const loginResponse = await request(app)
            .post('/login')
            .send({ identifier: validRegistration.email, password: validRegistration.password });
        expect(loginResponse.status).toBe(302);
        expect(loginResponse.headers.location).toBe('/dashboard');
    });

    test.each(['name', 'username', 'email', 'password'])(
        'returns 400 and creates no user when %s is missing',
        async (missingField) => {
            const incompleteBody = { ...validRegistration };
            delete incompleteBody[missingField];

            const response = await request(app)
                .post('/register')
                .send(incompleteBody);

            expect(response.status).toBe(400);
            expect(response.text).toContain('All fields are required.');
            await expect(User.findOne({ email: validRegistration.email })).resolves.toBeNull();
        }
    );

    test('returns 400 and does not create a duplicate user for an already-registered email', async () => {
        await createUser('Existing User', 'existinguser', validRegistration.email, 'InitialPassword123');

        const response = await request(app)
            .post('/register')
            .send({ ...validRegistration, username: 'anotherusername' });

        expect(response.status).toBe(400);
        expect(response.text).toContain('Email is already registered.');

        const usersWithEmail = await User.find({ email: validRegistration.email });
        expect(usersWithEmail).toHaveLength(1);
        expect(usersWithEmail[0].username).toBe('existinguser');
    });
});

describe('User owner/admin authorization middleware', () => {
    const createResponse = () => {
        const res = {
            status: vi.fn(),
            json: vi.fn()
        };
        res.status.mockReturnValue(res);
        return res;
    };

    test('allows a customer to manage their own user record', () => {
        const req = {
            user: { id: 'user-id', role: 'customer' },
            params: { userId: 'user-id' }
        };
        const res = createResponse();
        const next = vi.fn();

        requireUserOwnerOrAdmin(req, res, next);

        expect(next).toHaveBeenCalledOnce();
        expect(res.status).not.toHaveBeenCalled();
    });

    test('rejects a customer attempting to manage another user', () => {
        const req = {
            user: { id: 'customer-id', role: 'customer' },
            params: { userId: 'other-user-id' }
        };
        const res = createResponse();

        requireUserOwnerOrAdmin(req, res, vi.fn());

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({ message: 'Forbidden' });
    });

    test('allows an admin to manage another user', () => {
        const req = {
            user: { id: 'admin-id', role: 'admin' },
            params: { userId: 'other-user-id' }
        };
        const next = vi.fn();

        requireUserOwnerOrAdmin(req, createResponse(), next);

        expect(next).toHaveBeenCalledOnce();
    });

    test('returns 401 when the request is unauthenticated', () => {
        const req = { user: null, params: { userId: 'user-id' } };
        const res = createResponse();

        requireUserOwnerOrAdmin(req, res, vi.fn());

        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json).toHaveBeenCalledWith({ message: 'Authentication required' });
    });
});
