import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import User from "../../models/User.js";
import { connectTestDb, clearTestDb, closeTestDb } from "../helpers/db.js";

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(closeTestDb);

describe("in-memory database", () => {
    it("saves the email trimmed and lowercase", async () => {
        await User.create({ email: "  Mario.Rossi@Example.COM ", password: "hashed" });

        const user = await User.findOne({ email: "mario.rossi@example.com" });
        expect(user).not.toBeNull();
        expect(user.email).toBe("mario.rossi@example.com");
    });

    it("rejects a second user with the same email (unique index)", async () => {
        await User.create({ email: "same@example.com", password: "hashed" });

        await expect(
            User.create({ email: "SAME@example.com", password: "hashed" }),
        ).rejects.toMatchObject({ code: 11000 });
    });

    it("starts every test with an empty database", async () => {
        expect(await User.countDocuments()).toBe(0);
    });
});