import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';

export function createAuth(db, secret) {
  const issue = (u) => ({
    token: jwt.sign({ sub: String(u.id), name: u.name, role: u.role }, secret, { expiresIn: '7d' }),
    user: { id: u.id, email: u.email, name: u.name, role: u.role },
  });
  return {
    async signup({ email, password, name }) {
      email = String(email || '').trim().toLowerCase();
      name = String(name || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw httpError(400, 'Enter a valid email');
      if (typeof password !== 'string' || password.length < 6 || password.length > 72) throw httpError(400, 'Password must be 6 to 72 characters');
      if (!name || name.length > 40) throw httpError(400, 'Name must be 1 to 40 characters');
      // The role is never read from the request: everyone who signs up is a fan.
      const [user] = await db.query(
        'INSERT INTO users (email, name, password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING *',
        [email, name, await bcrypt.hash(password, 10)]);
      if (!user) throw httpError(409, 'That email is already registered');
      return issue(user);
    },
    async login({ email, password }) {
      const [user] = await db.query('SELECT * FROM users WHERE email = $1', [String(email || '').trim().toLowerCase()]);
      if (!user || !(await bcrypt.compare(String(password || ''), user.password_hash))) throw httpError(401, 'Wrong email or password');
      return issue(user);
    },
    async seedAdmin(email, password) {
      if (!email || !password) return;
      await db.query(
        `INSERT INTO users (email, name, password_hash, role) VALUES ($1,'Admin',$2,'admin')
         ON CONFLICT (email) DO UPDATE SET password_hash = $2, role = 'admin'`,
        [email.toLowerCase(), await bcrypt.hash(password, 10)]);
    },
    // Express middleware. The role comes from the database, so a demotion takes effect at once.
    require(role) {
      return async (req, _res, next) => {
        try {
          const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
          if (!token) throw httpError(401, 'Log in first');
          let claims;
          try { claims = jwt.verify(token, secret, { algorithms: ['HS256'] }); } catch { throw httpError(401, 'Session expired, log in again'); }
          const [user] = await db.query('SELECT id, name, email, role FROM users WHERE id = $1', [Number(claims.sub)]);
          if (!user) throw httpError(401, 'Log in again');
          if (role && user.role !== role) throw httpError(403, 'Not allowed');
          req.user = user;
          next();
        } catch (e) { next(e); }
      };
    },
  };
}

export const httpError = (status, message) => Object.assign(new Error(message), { status });
