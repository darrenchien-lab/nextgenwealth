'use strict'
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
require('dotenv').config()
const { query } = require('../db/pool')
const { loadSql } = require('../db/loadSql')
const { AppError, badRequest, unauthorized, conflict } = require('../shared/utils')
const mailer = require('./mailer')

const RESET_TOKEN_TTL_MS = 60 * 60 * 1000
const VERIFICATION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000

const JWT_SECRET = process.env.JWT_SECRET
const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || '1h'
// "Keep me signed in" on a personal device: a long-lived session instead.
const JWT_REMEMBER_EXPIRES_IN = process.env.JWT_REMEMBER_EXPIRES_IN || '30d'
const SALT_ROUNDS = 10

const SQL = {
  insertVerificationToken: loadSql('auth/insertVerificationToken'),
  getUserIdByEmail: loadSql('auth/getUserIdByEmail'),
  createUser: loadSql('auth/createUser'),
  getLoginByEmail: loadSql('auth/getLoginByEmail'),
  insertRevokedToken: loadSql('auth/insertRevokedToken'),
  pruneExpiredRevokedTokens: loadSql('auth/pruneExpiredRevokedTokens'),
  getUserByEmailForReset: loadSql('auth/getUserByEmailForReset'),
  insertPasswordResetToken: loadSql('auth/insertPasswordResetToken'),
  getPasswordResetTokenByHash: loadSql('auth/getPasswordResetTokenByHash'),
  updatePasswordHash: loadSql('auth/updatePasswordHash'),
  markPasswordResetTokenUsed: loadSql('auth/markPasswordResetTokenUsed'),
  pruneExpiredPasswordResetTokens: loadSql('auth/pruneExpiredPasswordResetTokens'),
  getVerificationTokenByHash: loadSql('auth/getVerificationTokenByHash'),
  markEmailVerified: loadSql('auth/markEmailVerified'),
  markVerificationTokenUsed: loadSql('auth/markVerificationTokenUsed'),
  getUserByEmailForResend: loadSql('auth/getUserByEmailForResend'),
  pruneExpiredEmailVerificationTokens: loadSql('auth/pruneExpiredEmailVerificationTokens'),
  getUserById: loadSql('auth/getUserById'),
  updateDisplayName: loadSql('auth/updateDisplayName'),
  getPasswordHashById: loadSql('auth/getPasswordHashById'),
  setSessionCutoff: loadSql('auth/setSessionCutoff'),
  deleteUser: loadSql('auth/deleteUser')
}

// Repeated wrong passwords for one email from one address are refused for a
// while, so a password can't be guessed by trying many in a row. Kept in
// memory: enough for a single server, and a restart only resets the count.
const MAX_FAILED_LOGINS = 5
const LOCKOUT_MS = 15 * 60 * 1000
const failedLogins = new Map()

const attemptKey = (email, ip) => `${String(email || '').trim().toLowerCase()}|${ip || ''}`

const assertNotLockedOut = (key) => {
  const entry = failedLogins.get(key)
  if (!entry) return
  if (Date.now() - entry.firstAt > LOCKOUT_MS) {
    failedLogins.delete(key)
    return
  }
  if (entry.count >= MAX_FAILED_LOGINS) {
    const minutes = Math.ceil((entry.firstAt + LOCKOUT_MS - Date.now()) / 60000)
    throw new AppError(429, 'TOO_MANY_ATTEMPTS', `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}, or reset your password.`)
  }
}

const recordFailedLogin = (key) => {
  const entry = failedLogins.get(key)
  if (!entry || Date.now() - entry.firstAt > LOCKOUT_MS) failedLogins.set(key, { count: 1, firstAt: Date.now() })
  else entry.count += 1
}

const isValidEmail = (email) => typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)

const createAndSendVerificationToken = async (user) => {
  const rawToken = crypto.randomBytes(32).toString('hex')
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
  const expiresAt = new Date(Date.now() + VERIFICATION_TOKEN_TTL_MS)
  await query(SQL.insertVerificationToken, [user.id, tokenHash, expiresAt])
  await mailer.sendVerificationEmail(user.email, rawToken)
}

const register = async ({ email, password }) => {
  if (!isValidEmail(email)) throw badRequest('A valid email is required')
  if (typeof password !== 'string' || password.length < 8) {
    throw badRequest('Password must be at least 8 characters')
  }

  const existing = await query(SQL.getUserIdByEmail, [email])
  if (existing.rowCount > 0) {
    throw conflict('An account with this email already exists')
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)
  const result = await query(SQL.createUser, [email, passwordHash])
  const user = result.rows[0]
  await createAndSendVerificationToken(user)
  return user
}

// expiresInSeconds overrides both defaults (used to hand out a replacement
// token that lasts as long as the one it replaces).
const issueTokenForUser = (userId, { rememberMe = false, expiresInSeconds } = {}) => {
  const jti = crypto.randomUUID()
  const expiresIn = expiresInSeconds || (rememberMe ? JWT_REMEMBER_EXPIRES_IN : JWT_EXPIRES_IN)
  const token = jwt.sign({ sub: userId, jti }, JWT_SECRET, { expiresIn })
  const decoded = jwt.decode(token)
  return { token, jti, expiresAt: new Date(decoded.exp * 1000) }
}

const login = async ({ email, password, rememberMe }, { ip } = {}) => {
  if (!isValidEmail(email) || typeof password !== 'string') {
    throw unauthorized('Invalid email or password')
  }
  const key = attemptKey(email, ip)
  assertNotLockedOut(key)

  const result = await query(SQL.getLoginByEmail, [email])
  const user = result.rows[0]
  if (!user) {
    recordFailedLogin(key)
    throw unauthorized('Invalid email or password')
  }

  const passwordMatches = await bcrypt.compare(password, user.password_hash)
  if (!passwordMatches) {
    recordFailedLogin(key)
    throw unauthorized('Invalid email or password')
  }
  failedLogins.delete(key)

  if (!user.email_verified_at) {
    throw new AppError(403, 'EMAIL_NOT_VERIFIED', 'Please verify your email before logging in. Check your inbox for the verification link.')
  }

  const { token, expiresAt } = issueTokenForUser(user.id, { rememberMe: rememberMe === true })
  return { token, expiresAt }
}

const getMe = async (userId) => {
  const user = (await query(SQL.getUserById, [userId])).rows[0]
  if (!user) throw unauthorized('This account no longer exists')
  return { id: user.id, email: user.email, displayName: user.display_name, createdAt: user.created_at, emailVerified: Boolean(user.email_verified_at) }
}

// The name the app greets the user by; an empty one clears it.
const updateProfile = async (userId, { displayName } = {}) => {
  if (displayName !== undefined && displayName !== null && typeof displayName !== 'string') throw badRequest('displayName must be text')
  const name = typeof displayName === 'string' ? displayName.trim().replace(/\s+/g, ' ') : ''
  if (name.length > 60) throw badRequest('The name can be at most 60 characters')
  const row = (await query(SQL.updateDisplayName, [name || null, userId])).rows[0]
  if (!row) throw unauthorized('This account no longer exists')
  return { id: row.id, email: row.email, displayName: row.display_name, createdAt: row.created_at, emailVerified: Boolean(row.email_verified_at) }
}

// Checks the signed-in user's own password before a sensitive change. A wrong
// one is a 400 (not 401, which the app reads as "your session ended") and
// counts toward the same lockout as wrong passwords at login.
const assertOwnPassword = async (userId, password) => {
  const key = `account|${userId}`
  assertNotLockedOut(key)
  const row = (await query(SQL.getPasswordHashById, [userId])).rows[0]
  if (!row) throw unauthorized('This account no longer exists')
  if (typeof password !== 'string' || !(await bcrypt.compare(password, row.password_hash))) {
    recordFailedLogin(key)
    throw new AppError(400, 'WRONG_PASSWORD', 'That password is incorrect')
  }
  failedLogins.delete(key)
}

// On the public demo (DEMO_MODE=1 on the server) everyone shares the demo
// account, so its password, its sessions and the account itself are locked.
const SHARED_DEMO_EMAIL = 'demo@example.com'
const assertNotSharedDemo = async (userId) => {
  if (process.env.DEMO_MODE !== '1') return
  const user = (await query(SQL.getUserById, [userId])).rows[0]
  if (user?.email === SHARED_DEMO_EMAIL) {
    throw new AppError(403, 'DEMO_ACCOUNT_LOCKED', 'This is the shared demo account, so this is turned off.')
  }
}

// Changes the password, ends every other session, and returns a fresh token
// (as long-lived as the current one) so this device stays signed in.
const changePassword = async (userId, { currentPassword, newPassword } = {}, { tokenLifetimeSeconds } = {}) => {
  await assertNotSharedDemo(userId)
  if (typeof newPassword !== 'string' || newPassword.length < 8) throw badRequest('The new password must be at least 8 characters')
  await assertOwnPassword(userId, currentPassword)
  if (newPassword === currentPassword) throw badRequest('Choose a password different from your current one')
  await query(SQL.updatePasswordHash, [await bcrypt.hash(newPassword, SALT_ROUNDS), userId])
  await query(SQL.setSessionCutoff, [userId, 0])
  const { token, expiresAt } = issueTokenForUser(userId, { expiresInSeconds: tokenLifetimeSeconds })
  return { token, expiresAt }
}

// Ends every session on every device, this one included.
const logoutEverywhere = async (userId) => {
  await assertNotSharedDemo(userId)
  await query(SQL.setSessionCutoff, [userId, 1])
}

// Deletes the account and, through the foreign keys, everything in it.
const deleteAccount = async (userId, { password } = {}) => {
  await assertNotSharedDemo(userId)
  await assertOwnPassword(userId, password)
  await query(SQL.deleteUser, [userId])
}

const logout = async (tokenId, expiresAt) => {
  await query(SQL.insertRevokedToken, [tokenId, expiresAt])
}

const pruneExpiredRevokedTokens = async () => {
  const result = await query(SQL.pruneExpiredRevokedTokens)
  return result.rowCount
}

// Always responds the same way whether or not the email is registered, so
// this endpoint can't be used to discover which emails have accounts.
const requestPasswordReset = async (email) => {
  if (!isValidEmail(email)) throw badRequest('A valid email is required')

  const result = await query(SQL.getUserByEmailForReset, [email])
  const user = result.rows[0]
  if (user) {
    const rawToken = crypto.randomBytes(32).toString('hex')
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex')
    const expiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS)
    await query(SQL.insertPasswordResetToken, [user.id, tokenHash, expiresAt])
    await mailer.sendPasswordResetEmail(user.email, rawToken)
  }
  return { message: 'If that email is registered, a password reset link has been sent.' }
}

const resetPassword = async ({ token, newPassword }) => {
  if (typeof token !== 'string' || token.trim() === '') throw badRequest('A reset token is required')
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    throw badRequest('Password must be at least 8 characters')
  }

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
  const result = await query(SQL.getPasswordResetTokenByHash, [tokenHash])
  const record = result.rows[0]
  if (!record || record.used_at || new Date(record.expires_at) < new Date()) {
    throw badRequest('This reset link is invalid or has expired')
  }

  const passwordHash = await bcrypt.hash(newPassword, SALT_ROUNDS)
  await query(SQL.updatePasswordHash, [passwordHash, record.user_id])
  await query(SQL.markPasswordResetTokenUsed, [record.id])
  // Whoever was signed in before the reset (maybe the person who lost the
  // password) is signed out everywhere; the owner logs in again with the new one.
  await query(SQL.setSessionCutoff, [record.user_id, 1])
}

const pruneExpiredPasswordResetTokens = async () => {
  const result = await query(SQL.pruneExpiredPasswordResetTokens)
  return result.rowCount
}

const verifyEmail = async (token) => {
  if (typeof token !== 'string' || token.trim() === '') throw badRequest('A verification token is required')

  const tokenHash = crypto.createHash('sha256').update(token).digest('hex')
  const result = await query(SQL.getVerificationTokenByHash, [tokenHash])
  const record = result.rows[0]
  if (!record || record.used_at || new Date(record.expires_at) < new Date()) {
    throw badRequest('This verification link is invalid or has expired')
  }

  await query(SQL.markEmailVerified, [record.user_id])
  await query(SQL.markVerificationTokenUsed, [record.id])
}

// Same "respond identically either way" shape as requestPasswordReset, so
// this can't be used to discover which emails have accounts.
const resendVerificationEmail = async (email) => {
  if (!isValidEmail(email)) throw badRequest('A valid email is required')

  const result = await query(SQL.getUserByEmailForResend, [email])
  const user = result.rows[0]
  if (user && !user.email_verified_at) {
    await createAndSendVerificationToken(user)
  }
  return { message: 'If that email is registered and not yet verified, a verification link has been sent.' }
}

const pruneExpiredEmailVerificationTokens = async () => {
  const result = await query(SQL.pruneExpiredEmailVerificationTokens)
  return result.rowCount
}

module.exports = {
  register,
  login,
  logout,
  getMe,
  updateProfile,
  changePassword,
  logoutEverywhere,
  deleteAccount,
  pruneExpiredRevokedTokens,
  issueTokenForUser,
  requestPasswordReset,
  resetPassword,
  pruneExpiredPasswordResetTokens,
  verifyEmail,
  resendVerificationEmail,
  pruneExpiredEmailVerificationTokens
}
