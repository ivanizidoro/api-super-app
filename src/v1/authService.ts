import { createHash, randomBytes } from 'node:crypto';
import argon2 from 'argon2';
import type { FastifyInstance } from 'fastify';

const ACCESS_TOKEN_TTL = 15 * 60;
const REFRESH_TOKEN_TTL = 30 * 24 * 60 * 60 * 1000;
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1
} as const;

const DUMMY_PASSWORD_HASH = argon2.hash(randomBytes(32).toString('base64url'), ARGON2_OPTIONS);

export type AuthUser = {
  id: string;
  email: string;
  name: string;
  passwordHash: string;
  role: string;
  tenantId: string | null;
  active: boolean;
  tenantStatus: string | null;
};

export type AuthSessionRecord = {
  id: string;
  userId: string;
  tenantId: string | null;
  revokedAt: Date | null;
  user: Omit<AuthUser, 'passwordHash'>;
};

export type RefreshTokenRecord = {
  id: string;
  sessionId: string;
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
  session: AuthSessionRecord;
};

export type AuthSessionSummary = {
  id: string;
  createdAt: Date;
  expiresAt: Date;
};

export interface AuthRepository {
  findUserForAuth(email: string, tenantSlug?: string): Promise<AuthUser | null>;
  createAuthSession(input: {
    userId: string;
    tenantId: string | null;
    refreshTokenHash: string;
    refreshTokenExpiresAt: Date;
  }): Promise<{ id: string }>;
  findActiveSession(sessionId: string, userId: string): Promise<AuthSessionRecord | null>;
  findRefreshToken(tokenHash: string): Promise<RefreshTokenRecord | null>;
  rotateRefreshToken(input: {
    tokenId: string;
    sessionId: string;
    refreshTokenHash: string;
    refreshTokenExpiresAt: Date;
  }): Promise<'rotated' | 'reused' | 'invalid'>;
  revokeSession(sessionId: string, userId: string): Promise<boolean>;
  revokeAllSessions(userId: string): Promise<void>;
  listActiveSessions(userId: string): Promise<AuthSessionSummary[]>;
}

export class InvalidCredentialsError extends Error {
  constructor() {
    super('Invalid email or password.');
    this.name = 'InvalidCredentialsError';
  }
}

export class InvalidRefreshTokenError extends Error {
  constructor() {
    super('The refresh token is invalid or expired.');
    this.name = 'InvalidRefreshTokenError';
  }
}

export class ReusedRefreshTokenError extends Error {
  constructor() {
    super('The refresh token has already been used.');
    this.name = 'ReusedRefreshTokenError';
  }
}

export class PasswordPolicyError extends Error {
  constructor() {
    super('Passwords must contain between 8 and 1024 characters.');
    this.name = 'PasswordPolicyError';
  }
}

function hashRefreshToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

function createRefreshToken() {
  return randomBytes(48).toString('base64url');
}

function isTenantAvailable(user: AuthUser) {
  return user.tenantId === null || user.tenantStatus === 'ACTIVE';
}

async function passwordMatches(passwordHash: string | undefined, password: string) {
  if (!passwordHash || !passwordHash.startsWith('$argon2id$')) {
    await argon2.verify(await DUMMY_PASSWORD_HASH, password);
    return false;
  }
  return argon2.verify(passwordHash, password);
}

export function hashPassword(password: string) {
  if (password.length < 8 || password.length > 1024) {
    throw new PasswordPolicyError();
  }
  return argon2.hash(password, ARGON2_OPTIONS);
}

async function issueTokens(
  app: FastifyInstance,
  user: Omit<AuthUser, 'passwordHash'>,
  sessionId: string,
  refreshToken: string
) {
  const accessToken = app.jwt.sign({
    sub: user.id,
    email: user.email,
    role: user.role,
    tenantId: user.tenantId,
    sid: sessionId
  }, { expiresIn: ACCESS_TOKEN_TTL });

  return {
    accessToken,
    refreshToken,
    tokenType: 'Bearer',
    expiresIn: ACCESS_TOKEN_TTL,
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      tenantId: user.tenantId
    }
  };
}

function withoutPassword(user: AuthUser): Omit<AuthUser, 'passwordHash'> {
  const { passwordHash, ...safeUser } = user;
  void passwordHash;
  return safeUser;
}

export async function authenticateUser(
  app: FastifyInstance,
  email: string,
  password: string,
  tenantSlug?: string
) {
  const user = await app.database.findUserForAuth(email.trim().toLowerCase(), tenantSlug);
  const matches = await passwordMatches(user?.passwordHash, password);
  if (!user || !matches || user.role === 'CLIENT' || !user.active || !isTenantAvailable(user)) {
    throw new InvalidCredentialsError();
  }

  return createAuthenticatedSession(app, user);
}

export async function createAuthenticatedSession(
  app: FastifyInstance,
  user: AuthUser
) {
  const refreshToken = createRefreshToken();
  const refreshTokenExpiresAt = new Date(Date.now() + REFRESH_TOKEN_TTL);
  const session = await app.database.createAuthSession({
    userId: user.id,
    tenantId: user.tenantId,
    refreshTokenHash: hashRefreshToken(refreshToken),
    refreshTokenExpiresAt
  });

  return issueTokens(app, withoutPassword(user), session.id, refreshToken);
}

export async function refreshAuthentication(
  app: FastifyInstance,
  token: string
) {
  const refreshToken = createRefreshToken();
  const record = await app.database.findRefreshToken(hashRefreshToken(token));
  if (!record) throw new InvalidRefreshTokenError();

  if (record.usedAt) {
    if (!record.session.revokedAt) {
      await app.database.rotateRefreshToken({
        tokenId: record.id,
        sessionId: record.sessionId,
        refreshTokenHash: hashRefreshToken(refreshToken),
        refreshTokenExpiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL)
      });
      throw new ReusedRefreshTokenError();
    }
    throw new ReusedRefreshTokenError();
  }

  if (record.revokedAt || record.session.revokedAt) {
    throw new InvalidRefreshTokenError();
  }

  if (
    record.expiresAt.getTime() <= Date.now()
    || !record.session.user.active
    || record.session.user.tenantId !== record.session.tenantId
    || !isTenantAvailable({
      ...record.session.user,
      passwordHash: '',
      tenantStatus: record.session.user.tenantStatus
    })
  ) {
    await app.database.revokeSession(record.sessionId, record.session.userId);
    throw new InvalidRefreshTokenError();
  }

  const result = await app.database.rotateRefreshToken({
    tokenId: record.id,
    sessionId: record.sessionId,
    refreshTokenHash: hashRefreshToken(refreshToken),
    refreshTokenExpiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL)
  });
  if (result === 'reused') throw new ReusedRefreshTokenError();
  if (result !== 'rotated') throw new InvalidRefreshTokenError();

  return issueTokens(
    app,
    record.session.user,
    record.sessionId,
    refreshToken
  );
}
