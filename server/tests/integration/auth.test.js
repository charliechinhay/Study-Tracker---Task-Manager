import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";


vi.mock("../../config/cloudinary.js", () => ({
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
}));
vi.mock("../../config/resend.js", () => ({
    sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
}));

import app from "../../app.js";
import User from "../../models/User.js";
import AuthCode from "../../models/AuthCode.js";
import { createAuthCode, hashCode } from "../../utils/authCode.js";
import { connectTestDb, clearTestDb, closeTestDb } from "../helpers/db.js";

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(closeTestDb);

const register = (email, password = "password123") =>
    request(app).post("/api/auth/register").send({ email, password });

describe("Register and login (real database)", () => {
    it("saves the email lowercase and the password hashed", async () => {
        const res = await register("  Mario@Example.COM ");

        expect(res.status).toBe(201);
        const user = await User.findOne({ email: "mario@example.com" });
        expect(user).not.toBeNull();
        expect(user.password).not.toBe("password123");
        expect(user.password).toMatch(/^\$2[aby]\$/);
    });

    it("rejects the same email written with different case", async () => {
        await register("same@example.com");

        const res = await register("SAME@Example.com");

        expect(res.status).toBe(400);
        expect(res.body.code).toBe("EMAIL_IN_USE");
        expect(await User.countDocuments()).toBe(1);
    });

    it("logs in with the email in any case", async () => {
        await register("login@example.com");

        const res = await request(app)
            .post("/api/auth/login")
            .send({ email: "LOGIN@example.com", password: "password123" });

        expect(res.status).toBe(200);
        const user = await User.findOne({ email: "login@example.com" });
        expect(jwt.verify(res.body.token, process.env.JWT_SECRET).id).toBe(String(user._id));
    });

    it("creates only one demo user, even with many demo logins", async () => {
        await request(app).post("/api/auth/demo").expect(200);
        await request(app).post("/api/auth/demo").expect(200);

        expect(await User.countDocuments({ email: "demo@studytracker.com" })).toBe(1);
    });
});

describe("Google one-time code (real database)", () => {
    const exchange = (code) =>
        request(app).post("/api/auth/google/exchange").send({ code });

    it("stores only the hash of the code, never the code itself", async () => {
        const user = await User.create({ email: "g@example.com", googleId: "g1" });

        const code = await createAuthCode(user._id);

        const saved = await AuthCode.findOne();
        expect(saved.codeHash).toBe(hashCode(code));
        expect(await AuthCode.exists({ codeHash: code })).toBeNull();
    });

    it("works only once: the second exchange is rejected", async () => {
        const user = await User.create({ email: "g@example.com", googleId: "g1" });
        const code = await createAuthCode(user._id);

        const first = await exchange(code);
        const second = await exchange(code);

        expect(first.status).toBe(200);
        expect(jwt.verify(first.body.token, process.env.JWT_SECRET).id).toBe(String(user._id));
        expect(second.status).toBe(400);
        expect(second.body.code).toBe("INVALID_CODE");
        expect(await AuthCode.countDocuments()).toBe(0);
    });

    it("rejects an expired code even if MongoDB has not deleted it yet", async () => {
        const user = await User.create({ email: "g@example.com", googleId: "g1" });
        const code = "b".repeat(64);
        await AuthCode.create({
            codeHash: hashCode(code),
            user: user._id,
            expiresAt: new Date(Date.now() - 1000),
        });

        const res = await exchange(code);

        expect(res.status).toBe(400);
        expect(res.body.code).toBe("INVALID_CODE");
    });

    it("has the TTL index that makes MongoDB delete expired codes", async () => {
        const indexes = await AuthCode.collection.indexes();
        const ttl = indexes.find((index) => index.key.expiresAt === 1);

        expect(ttl).toBeDefined();
        expect(ttl.expireAfterSeconds).toBe(0);
    });
});