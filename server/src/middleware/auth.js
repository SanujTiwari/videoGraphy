const jsonwebtoken = require("jsonwebtoken");
const { db } = require("../db/database");

function getSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret || Buffer.byteLength(secret) < 32) {
        throw new Error('JWT_SECRET must be configured with at least 32 bytes.');
    }
    return secret;
}

async function verifySession(token) {
    const decoded = jsonwebtoken.verify(token, getSecret());
    const user = await db.prepare('SELECT id, email, full_name, role, session_version FROM users WHERE id = ?').get(decoded.id);
    if (!user || decoded.session_version !== user.session_version) throw new Error('Session is no longer valid');
    return user;
}

async function authenticateToken(req, res, next) {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) {
        return res.status(401).json({ error: 'Access token required' });
    }
    try {
        req.user = await verifySession(token);
        next();
    }
    catch (err) {
        if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError' || err.message === 'Session is no longer valid') {
            return res.status(401).json({ error: 'Invalid or expired session' });
        }
        next(err);
    }
}
function requireRole(allowedRoles) {
    return (req, res, next) => {
        if (!req.user) {
            return res.status(401).json({ error: 'Unauthorized' });
        }
        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({ error: `Forbidden. Role '${req.user.role}' is not authorized for this action.` });
        }
        next();
    };
}
function generateToken(payload, expiresIn = '7d') {
    return jsonwebtoken.sign(payload, getSecret(), { expiresIn });
}

module.exports = { authenticateToken, requireRole, generateToken, verifySession, getSecret };
