import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import bcrypt from "bcryptjs";

vi.mock("../config/passport.js", () => ({
  default: {
    initialize: () => (req, res, next) => next(),
    session: () => (req, res, next) => next(),
    authenticate: () => (req, res, next) => {
      req.user = { _id: "google-user-id" };
      next();
    },
    use: vi.fn(),
    serializeUser: vi.fn(),
    deserializeUser: vi.fn(),
  },
}));

vi.mock("../config/cloudinary.js", () => ({
  uploadImage: vi.fn(),
  deleteImage: vi.fn(),
}));

vi.mock("../config/resend.js", () => ({
  sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../models/User.js", () => ({
  default: {
    findOne: vi.fn(),
    findById: vi.fn(),
    create: vi.fn(),
  },
}));

vi.mock("../models/AuthCode.js", () => ({
  default: {
    create: vi.fn(),
    findOneAndDelete: vi.fn(),
  },
}));


vi.mock("../models/Task.js", () => ({
  default: {
    find: vi.fn(),
    findOne: vi.fn(),
    create: vi.fn(),
    findOneAndUpdate: vi.fn(),
    findOneAndDelete: vi.fn(),
    bulkWrite: vi.fn(),
  },
}));

import app from "../app.js";
import User from "../models/User.js";
import AuthCode from "../models/AuthCode.js";
import jwt from "jsonwebtoken";
import { hashCode } from "../utils/authCode.js";

describe("POST /api/auth/register", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 400 when fields are missing", async () => {
    const res = await request(app).post("/api/auth/register").send({ email: "" });
    expect(res.status).toBe(400);
  });

  it("returns 400 when email already in use", async () => {
    User.findOne.mockResolvedValueOnce({ _id: "existing", email: "test@example.com" });
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "test@example.com", password: "password123" });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Email already in use");
  });

  it("creates user and returns 201", async () => {
    User.findOne.mockResolvedValueOnce(null);
    User.create.mockResolvedValueOnce({ _id: "new-id", email: "new@example.com" });
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "new@example.com", password: "password123" });
    expect(res.status).toBe(201);
    expect(res.body.message).toMatch(/Account created/);
  });
});

describe("POST /api/auth/login", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns 400 when fields are missing", async () => {
    const res = await request(app).post("/api/auth/login").send({});
    expect(res.status).toBe(400);
  });

  it("returns 400 when user not found", async () => {
    User.findOne.mockResolvedValueOnce(null);
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "notfound@example.com", password: "pass" });
    expect(res.status).toBe(400);
    expect(res.body.message).toBe("Invalid credentials");
  });

  it("returns 400 for Google-only account", async () => {
    User.findOne.mockResolvedValueOnce({ email: "google@example.com", googleId: "g123", password: null });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "google@example.com", password: "pass" });
    expect(res.status).toBe(400);
  });

  it("returns 400 for wrong password", async () => {
    const hashed = await bcrypt.hash("correctpass", 10);
    User.findOne.mockResolvedValueOnce({ email: "test@example.com", password: hashed, googleId: null });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "test@example.com", password: "wrongpass" });
    expect(res.status).toBe(400);
  });

  it("returns token on successful login", async () => {
    const hashed = await bcrypt.hash("correctpass", 10);
    User.findOne.mockResolvedValueOnce({
      _id: "user-id",
      email: "test@example.com",
      password: hashed,
      googleId: null,
    });
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "test@example.com", password: "correctpass" });
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("token");
  });
});

describe("POST /api/auth/demo", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns a token for existing demo user", async () => {
    User.findOne.mockResolvedValueOnce({
      _id: "demo-id",
      email: "demo@studytracker.com",
      password: "hashed",
    });
    const res = await request(app).post("/api/auth/demo");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("token");
  });

  it("creates demo user if not found and returns token", async () => {
    User.findOne.mockResolvedValueOnce(null);
    User.create.mockResolvedValueOnce({
      _id: "new-demo-id",
      email: "demo@studytracker.com",
    });
    const res = await request(app).post("/api/auth/demo");
    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty("token");
  });

});


describe("Auth error handling", () => {
  beforeEach(() => vi.clearAllMocks());

  it("does not leak internal error details on login", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => { });
    User.findOne.mockRejectedValueOnce(new Error("mongo connection string leaked"));

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "test@example.com", password: "pass" });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ message: "Server error", code: "INTERNAL_ERROR" });
    spy.mockRestore();
  });
});


describe("Auth input validation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("rejects a password shorter than 8 characters on register", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "new@example.com", password: "1234567" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(res.body.errors).toEqual([
      { field: "password", message: "Password must be at least 8 characters" },
    ]);
    expect(User.create).not.toHaveBeenCalled();
  });

  it("rejects an invalid email on register", async () => {
    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "not-an-email", password: "password123" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(res.body.errors[0].field).toBe("email");
  });

  it("saves the email trimmed and lowercase on register", async () => {
    User.findOne.mockResolvedValueOnce(null);
    User.create.mockResolvedValueOnce({ _id: "new-id" });

    const res = await request(app)
      .post("/api/auth/register")
      .send({ email: "  New@Example.COM ", password: "password123" });

    expect(res.status).toBe(201);
    expect(User.findOne).toHaveBeenCalledWith({ email: "new@example.com" });
    expect(User.create).toHaveBeenCalledWith(
      expect.objectContaining({ email: "new@example.com" }),
    );
  });

  it("returns VALIDATION_ERROR when login fields are missing", async () => {
    const res = await request(app).post("/api/auth/login").send({});

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(User.findOne).not.toHaveBeenCalled();
  });

  it("finds the user with a lowercase email on login", async () => {
    const hashed = await bcrypt.hash("correctpass", 10);
    User.findOne.mockResolvedValueOnce({ _id: "user-id", password: hashed });

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "Test@Example.com", password: "correctpass" });

    expect(res.status).toBe(200);
    expect(User.findOne).toHaveBeenCalledWith({ email: "test@example.com" });
  });

  it("returns GOOGLE_LOGIN_REQUIRED for a Google-only account", async () => {
    User.findOne.mockResolvedValueOnce({ email: "google@example.com", googleId: "g123", password: null });

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "google@example.com", password: "whatever" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("GOOGLE_LOGIN_REQUIRED");
  });

  it("returns 400 instead of 500 for a user without password", async () => {
    User.findOne.mockResolvedValueOnce({ _id: "user-id", email: "nopass@example.com" });

    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "nopass@example.com", password: "whatever" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_CREDENTIALS");
  });
});


describe("Demo account", () => {
  beforeEach(() => vi.clearAllMocks());

  it("creates the demo user with a random password, not a hardcoded one", async () => {
    User.findOne.mockResolvedValueOnce(null);
    User.create.mockResolvedValueOnce({ _id: "new-demo-id" });

    const res = await request(app).post("/api/auth/demo");

    expect(res.status).toBe(200);
    const { password } = User.create.mock.calls[0][0];
    expect(await bcrypt.compare("demo123", password)).toBe(false);
  });

  it("rejects /login with the demo email", async () => {
    const res = await request(app)
      .post("/api/auth/login")
      .send({ email: "Demo@StudyTracker.com", password: "demo123" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("INVALID_CREDENTIALS");
    expect(User.findOne).not.toHaveBeenCalled();
  });
});


describe("Google login with one-time code", () => {
  beforeEach(() => vi.clearAllMocks());

  const CODE = "a".repeat(64);

  it("redirects with a one-time code, never with the token", async () => {
    AuthCode.create.mockResolvedValueOnce({});

    const res = await request(app).get("/api/auth/google/callback");

    expect(res.status).toBe(302);
    const url = new URL(res.headers.location);
    expect(url.origin).toBe("http://localhost:5173");
    expect(url.searchParams.get("token")).toBeNull();
    const code = url.searchParams.get("code");
    expect(code).toMatch(/^[0-9a-f]{64}$/);


    const saved = AuthCode.create.mock.calls[0][0];
    expect(saved.codeHash).toBe(hashCode(code));
    expect(saved.codeHash).not.toBe(code);
    expect(saved.user).toBe("google-user-id");
    const ttl = saved.expiresAt.getTime() - Date.now();
    expect(ttl).toBeGreaterThan(55 * 1000);
    expect(ttl).toBeLessThanOrEqual(60 * 1000);
  });

  it("redirects with an error if the code cannot be saved", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => { });
    AuthCode.create.mockRejectedValueOnce(new Error("db down"));

    const res = await request(app).get("/api/auth/google/callback");

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("http://localhost:5173/?error=google_failed");
    spy.mockRestore();
  });

  it("exchanges a valid code for a token", async () => {
    AuthCode.findOneAndDelete.mockResolvedValueOnce({ user: "google-user-id" });

    const res = await request(app).post("/api/auth/google/exchange").send({ code: CODE });

    expect(res.status).toBe(200);
    expect(jwt.verify(res.body.token, process.env.JWT_SECRET).id).toBe("google-user-id");
    expect(AuthCode.findOneAndDelete).toHaveBeenCalledWith({
      codeHash: hashCode(CODE),
      expiresAt: { $gt: expect.any(Date) },
    });
  });

  it("rejects a code that is unknown, expired or already used", async () => {
    AuthCode.findOneAndDelete.mockResolvedValueOnce(null);

    const res = await request(app).post("/api/auth/google/exchange").send({ code: CODE });

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ message: "Invalid or expired code", code: "INVALID_CODE" });
  });

  it("rejects a malformed code without touching the database", async () => {
    const res = await request(app).post("/api/auth/google/exchange").send({ code: "abc" });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe("VALIDATION_ERROR");
    expect(AuthCode.findOneAndDelete).not.toHaveBeenCalled();
  });
});