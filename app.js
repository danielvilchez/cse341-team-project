import express from 'express';
import Path from 'path';
import { fileURLToPath } from 'url';
import pkg from './package.json' with { type: 'json' };
import session from 'express-session';
import globalMiddleware from './src/middleware/global.js';
import { loadSessionUser } from './src/middleware/auth.js';
import routes from './src/routes/router.js';
import swaggerUi from 'swagger-ui-express';
import swaggerDocument from './swagger.json' with { type: 'json' };
import MongoStore from 'connect-mongo';
import { DEFAULT_DATABASE_NAME } from './src/db/connect.js';
import { SESSION_COLLECTION_NAME } from './src/db/sessions.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = Path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);

// Swagger Docs
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Add version info to res.locals for access in templates.
app.use((req, res, next) => {
    res.locals.appVersion = pkg.version;
    next();
});

// Configure static files and EJS templates
app.use(express.static(Path.join(__dirname, 'public')));
app.set('view engine', 'ejs');
app.set('views', Path.join(__dirname, 'src/views'));

// Parse JSON and URL-encoded request bodies
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// --- SESSION MIDDLEWARE ---
const SESSION_SECRET = process.env.SESSION_SECRET;
if (!SESSION_SECRET) {
    throw new Error('SESSION_SECRET is not defined. Add it to your .env file.');
}

app.use(session({
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    rolling: true,
    store: MongoStore.create({
        mongoUrl: process.env.MONGODB_URI,
        dbName: process.env.MONGODB_DB_NAME || DEFAULT_DATABASE_NAME,
        collectionName: SESSION_COLLECTION_NAME,
        ttl: 60 * 60 * 24,
        autoRemove: process.env.NODE_ENV === 'test' ? 'disabled' : 'native'
    }),
    cookie: {
        maxAge: 60 * 60 * 1000,
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax'
    }
}));
// -----------------------------------

app.use(globalMiddleware);
app.use(loadSessionUser);
app.use('/', routes);

// Error handlers
app.use((req, res, next) => {
    const err = new Error('Page Not Found');
    err.status = 404;
    next(err);
});

app.use((err, req, res, next) => {
    const isUserMutation = ['PUT', 'DELETE'].includes(req.method)
        && /^\/api\/users\/[^/]+$/.test(req.path);

    if (isUserMutation && err.type === 'entity.parse.failed') {
        return res.status(400).json({ message: 'Invalid user data.' });
    }

    return next(err);
});

app.use((err, req, res, next) => {
    const status = err.status || 500;
    const template = status === 404 ? '404' : '500';
    const context = {
        title: status === 404 ? 'Page Not Found' : 'Server Error',
        error: err.message,
        stack: err.stack
    };
    return res.status(status).render(`errors/${template}`, context);
});

export default app;