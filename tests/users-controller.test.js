import { describe, expect, test, vi } from 'vitest';
import mongoose from 'mongoose';
import {
    createUser,
    findUserById
} from '../src/models/users.js';
import {
    deleteUserHandler,
    getUsersHandler,
    updateUserHandler
} from '../src/controllers/users.js';

const createResponse = () => {
    const res = {
        status: vi.fn(),
        json: vi.fn(),
        end: vi.fn()
    };
    res.status.mockReturnValue(res);
    return res;
};

const createTestUser = (username, email) => createUser(
    `${username} User`,
    username,
    email,
    'InitialPassword123'
);

describe('User API controllers', () => {
    test('returns only the authenticated customer from the user list', async () => {
        const user = await createTestUser('customer', 'customer@example.com');
        await createTestUser('another', 'another@example.com');
        const req = {
            user: { id: user._id.toString(), role: 'customer' },
            query: {}
        };
        const res = createResponse();

        await getUsersHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json).toHaveBeenCalledWith({
            users: [{
                id: user._id.toString(),
                name: 'customer User',
                username: 'customer',
                email: 'customer@example.com',
                role: 'customer'
            }],
            pagination: {
                page: 1, limit: 10, totalItems: 1, totalPages: 1,
                hasNextPage: false, hasPreviousPage: false
            },
            filters: { q: null, role: null }
        });
    });

    test('returns all users to an admin', async () => {
        await createTestUser('customer', 'customer@example.com');
        await createTestUser('another', 'another@example.com');
        const req = { user: { id: 'admin-id', role: 'admin' }, query: {} };
        const res = createResponse();

        await getUsersHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json.mock.calls[0][0].users).toHaveLength(2);
        expect(res.json.mock.calls[0][0].pagination.totalItems).toBe(2);
        expect(res.json.mock.calls[0][0].users[0]).not.toHaveProperty('passwordHash');
    });

    test('returns 404 when the authenticated customer record cannot be found', async () => {
        // This branch is unreachable over real HTTP: by the time a customer's record is
        // deleted, invalidateUserSessions() has already ended their session, so the request
        // never reaches this handler. It is still real, reachable code, so it is covered here
        // directly against the controller instead of through Supertest.
        const missingUserId = new mongoose.Types.ObjectId().toString();
        const req = { user: { id: missingUserId, role: 'customer' }, query: {} };
        const res = createResponse();

        await getUsersHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
        expect(res.json).toHaveBeenCalledWith({ message: 'User not found' });
    });

    test('updates a user and refreshes the current session display name', async () => {
        const user = await createTestUser('customer', 'customer@example.com');
        const req = {
            user: { id: user._id.toString(), role: 'customer' },
            params: { userId: user._id.toString() },
            query: {},
            body: { name: 'Updated Customer', currentPassword: 'InitialPassword123' },
            session: { user: { id: user._id.toString(), name: 'customer User', role: 'customer' } }
        };
        const res = createResponse();

        await updateUserHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(200);
        expect(res.json.mock.calls[0][0].user.name).toBe('Updated Customer');
        expect(res.json.mock.calls[0][0].user).not.toHaveProperty('passwordHash');
        expect(req.session.user.name).toBe('Updated Customer');
    });

    test('rejects a customer role change', async () => {
        const user = await createTestUser('customer', 'customer@example.com');
        const req = {
            user: { id: user._id.toString(), role: 'customer' },
            params: { userId: user._id.toString() },
            query: {},
            body: { role: 'admin', currentPassword: 'InitialPassword123' }
        };
        const res = createResponse();

        await updateUserHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(403);
        expect(res.json).toHaveBeenCalledWith({ message: 'Forbidden' });
    });

    test('returns 400 for an empty name update', async () => {
        const user = await createTestUser('customer', 'customer@example.com');
        const req = {
            user: { id: user._id.toString(), role: 'customer' },
            params: { userId: user._id.toString() },
            query: {},
            body: { name: '  ', currentPassword: 'InitialPassword123' }
        };
        const res = createResponse();

        await updateUserHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith({ message: 'Invalid user data.' });
    });

    test("deletes the authenticated user's account and destroys the session", async () => {
        const user = await createTestUser('customer', 'customer@example.com');
        const req = {
            user: { id: user._id.toString(), role: 'customer' },
            params: { userId: user._id.toString() },
            body: { password: 'InitialPassword123' },
            session: {
                destroy(callback) {
                    callback(null);
                }
            }
        };
        const res = createResponse();

        await deleteUserHandler(req, res);

        expect(res.status).toHaveBeenCalledWith(204);
        expect(res.end).toHaveBeenCalled();
        await expect(findUserById(user._id.toString())).resolves.toBeNull();
    });
});
