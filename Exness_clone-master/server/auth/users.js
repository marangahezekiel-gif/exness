const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DB_PATH = path.join(__dirname, '..', 'data', 'users.json');
const ADMIN_EMAIL = 'mtetezi121@gmail.com';

class UserStore {
  constructor() {
    this.users = new Map();
    this.nextAccountId = 100001;
    this.load();
    this.ensureAdmin();
  }

  // ── Persistence ──

  load() {
    try {
      const dir = path.dirname(DB_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      if (fs.existsSync(DB_PATH)) {
        const data = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
        this.nextAccountId = data.nextAccountId || 100001;
        for (const user of (data.users || [])) {
          this.users.set(user.login, user);
        }
        console.log(`Loaded ${this.users.size} user accounts`);
      }
    } catch (e) {
      console.error('Failed to load users:', e.message);
    }
  }

  save() {
    try {
      const dir = path.dirname(DB_PATH);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const data = {
        nextAccountId: this.nextAccountId,
        users: Array.from(this.users.values())
      };
      fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
    } catch (e) {
      console.error('Failed to save users:', e.message);
    }
  }

  // ── Admin seed ──

  ensureAdmin() {
    // Check if admin already exists
    for (const [_, user] of this.users) {
      if (user.email === ADMIN_EMAIL) {
        // Make sure they have admin role
        if (user.role !== 'admin') {
          user.role = 'admin';
          this.save();
        }
        return;
      }
    }
    // No admin yet — create one with default password (change on first login)
    const login = String(this.nextAccountId++);
    const { hash, salt } = this.hashPassword('admin123');
    const admin = {
      login,
      name: 'Admin',
      email: ADMIN_EMAIL,
      passwordHash: hash,
      passwordSalt: salt,
      phone: '',
      country: '',
      role: 'admin',
      tokens: [],
      createdAt: Date.now(),
      lastLogin: null,
      verified: true,
      leverage: 500,
      currency: 'USD',
      startingBalance: 50000,
    };
    this.users.set(login, admin);
    this.save();
    console.log(`Admin account created: ${ADMIN_EMAIL} (ID: ${login}, password: admin123)`);
  }

  isAdmin(login) {
    const user = this.users.get(login);
    return user && user.role === 'admin';
  }

  isAdminToken(token) {
    for (const [_, user] of this.users) {
      const tokenEntry = user.tokens.find(t => t.token === token);
      if (tokenEntry && user.role === 'admin') return { valid: true, login: user.login };
    }
    return { valid: false };
  }

  // ── Password hashing ──

  hashPassword(password, salt) {
    if (!salt) salt = crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512').toString('hex');
    return { hash, salt };
  }

  verifyPassword(password, hash, salt) {
    const result = this.hashPassword(password, salt);
    return result.hash === hash;
  }

  // ── Token generation ──

  generateToken() {
    return crypto.randomBytes(32).toString('hex');
  }

  // ── User operations ──

  register({ name, email, password, phone, country }) {
    // Validate
    if (!email || !password || !name) {
      return { error: 'Name, email, and password are required' };
    }

    if (password.length < 6) {
      return { error: 'Password must be at least 6 characters' };
    }

    // Check if email already exists
    for (const [_, user] of this.users) {
      if (user.email === email.toLowerCase()) {
        return { error: 'Email already registered' };
      }
    }

    // Create MT5 login (account number)
    const login = String(this.nextAccountId++);

    // Hash password
    const { hash, salt } = this.hashPassword(password);

    const user = {
      login,
      name,
      email: email.toLowerCase(),
      passwordHash: hash,
      passwordSalt: salt,
      phone: phone || '',
      country: country || '',
      role: email.toLowerCase() === ADMIN_EMAIL ? 'admin' : 'user',
      tokens: [],
      createdAt: Date.now(),
      lastLogin: null,
      verified: true,
      leverage: 500,
      currency: 'USD',
      startingBalance: 10000,
    };

    this.users.set(login, user);
    this.save();

    const token = this.generateToken();
    user.tokens.push({ token, createdAt: Date.now(), lastUsed: Date.now() });
    this.save();

    return {
      success: true,
      login: user.login,
      name: user.name,
      email: user.email,
      role: user.role,
      token,
      leverage: user.leverage,
      currency: user.currency,
      startingBalance: user.startingBalance,
    };
  }

  authenticate({ login, email, password }) {
    let user = null;

    // Find by login ID or email
    if (login) {
      user = this.users.get(login.toString());
    }
    if (!user && email) {
      for (const [_, u] of this.users) {
        if (u.email === email.toLowerCase()) {
          user = u;
          break;
        }
      }
    }

    if (!user) {
      return { error: 'Account not found' };
    }

    if (!this.verifyPassword(password, user.passwordHash, user.passwordSalt)) {
      return { error: 'Invalid password' };
    }

    // Create session token
    const token = this.generateToken();
    user.tokens.push({ token, createdAt: Date.now(), lastUsed: Date.now() });

    // Keep max 5 active tokens per user
    if (user.tokens.length > 5) {
      user.tokens = user.tokens.slice(-5);
    }

    user.lastLogin = Date.now();
    this.save();

    return {
      success: true,
      login: user.login,
      name: user.name,
      email: user.email,
      role: user.role,
      token,
      leverage: user.leverage,
      currency: user.currency,
      startingBalance: user.startingBalance,
    };
  }

  validateToken(token) {
    for (const [_, user] of this.users) {
      const tokenEntry = user.tokens.find(t => t.token === token);
      if (tokenEntry) {
        tokenEntry.lastUsed = Date.now();
        return { valid: true, login: user.login, name: user.name, email: user.email, role: user.role };
      }
    }
    return { valid: false };
  }

  revokeToken(token) {
    for (const [_, user] of this.users) {
      const idx = user.tokens.findIndex(t => t.token === token);
      if (idx !== -1) {
        user.tokens.splice(idx, 1);
        this.save();
        return true;
      }
    }
    return false;
  }

  getUser(login) {
    const user = this.users.get(login);
    if (!user) return null;
    return {
      login: user.login,
      name: user.name,
      email: user.email,
      phone: user.phone,
      country: user.country,
      role: user.role,
      leverage: user.leverage,
      currency: user.currency,
      createdAt: user.createdAt,
      lastLogin: user.lastLogin,
    };
  }

  updateUser(login, updates) {
    const user = this.users.get(login);
    if (!user) return { error: 'User not found' };

    if (updates.name) user.name = updates.name;
    if (updates.phone) user.phone = updates.phone;
    if (updates.country) user.country = updates.country;
    if (updates.leverage) user.leverage = updates.leverage;

    if (updates.password) {
      const { hash, salt } = this.hashPassword(updates.password);
      user.passwordHash = hash;
      user.passwordSalt = salt;
    }

    this.save();
    return { success: true };
  }

  listUsers() {
    const list = [];
    for (const [_, user] of this.users) {
      list.push({
        login: user.login,
        name: user.name,
        email: user.email,
        role: user.role,
        phone: user.phone,
        country: user.country,
        leverage: user.leverage,
        createdAt: user.createdAt,
        lastLogin: user.lastLogin,
      });
    }
    return list;
  }

  deleteUser(login) {
    const user = this.users.get(login);
    if (!user) return { error: 'User not found' };
    if (user.role === 'admin') return { error: 'Cannot delete admin' };
    this.users.delete(login);
    this.save();
    return { success: true };
  }

  setRole(login, role) {
    const user = this.users.get(login);
    if (!user) return { error: 'User not found' };
    user.role = role;
    this.save();
    return { success: true };
  }
}

module.exports = UserStore;
