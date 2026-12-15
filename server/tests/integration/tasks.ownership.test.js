import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from "vitest";
import request from "supertest";
import jwt from "jsonwebtoken";

// servizi esterni finti: niente upload veri ne' email vere
vi.mock("../../config/cloudinary.js", () => ({
    uploadImage: vi.fn(),
    deleteImage: vi.fn(),
}));
vi.mock("../../config/resend.js", () => ({
    sendWelcomeEmail: vi.fn().mockResolvedValue(undefined),
}));

import app from "../../app.js";
import User from "../../models/User.js";
import Task from "../../models/Task.js";
import { connectTestDb, clearTestDb, closeTestDb } from "../helpers/db.js";

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(closeTestDb);

// Due utenti veri nel database: A (proprietario) e B (l'altro utente)
let userA, userB, taskA;
const tokenFor = (user) => jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: "1h" });
const as = (user) => ({ Authorization: `Bearer ${tokenFor(user)}` });

beforeEach(async () => {
    userA = await User.create({ email: "a@example.com", password: "hashed" });
    userB = await User.create({ email: "b@example.com", password: "hashed" });
    taskA = await Task.create({ user: userA._id, title: "Task of A", order: 0 });
});

describe("Task ownership (real database)", () => {
    it("lists only the tasks of the logged-in user", async () => {
        await Task.create({ user: userB._id, title: "Task of B" });

        const res = await request(app).get("/api/tasks").set(as(userB));

        expect(res.status).toBe(200);
        expect(res.body.map((t) => t.title)).toEqual(["Task of B"]);
    });

    it("returns 404 when B reads a task of A", async () => {
        const res = await request(app).get(`/api/tasks/${taskA._id}`).set(as(userB));

        expect(res.status).toBe(404);
        expect(res.body.code).toBe("TASK_NOT_FOUND");
    });

    it("returns 404 when B updates a task of A, and the task does not change", async () => {
        const res = await request(app)
            .patch(`/api/tasks/${taskA._id}`)
            .set(as(userB))
            .send({ title: "Hacked" });

        expect(res.status).toBe(404);
        const fromDb = await Task.findById(taskA._id);
        expect(fromDb.title).toBe("Task of A");
    });

    it("returns 404 when B deletes a task of A, and the task still exists", async () => {
        const res = await request(app).delete(`/api/tasks/${taskA._id}`).set(as(userB));

        expect(res.status).toBe(404);
        expect(await Task.exists({ _id: taskA._id })).not.toBeNull();
    });

    it("does not change the order of A's tasks when B reorders them", async () => {
        const taskB = await Task.create({ user: userB._id, title: "Task of B", order: 0 });

        const res = await request(app)
            .patch("/api/tasks")
            .set(as(userB))
            .send({ tasks: [{ _id: String(taskB._id) }, { _id: String(taskA._id) }] });

        expect(res.status).toBe(200);
        const fromDb = await Task.findById(taskA._id);
        expect(fromDb.order).toBe(0);
    });

    it("ignores user and image in the body (no mass assignment)", async () => {
        const res = await request(app)
            .patch(`/api/tasks/${taskA._id}`)
            .set(as(userA))
            .send({
                title: "Renamed",
                user: String(userB._id),
                image: { url: "https://evil.example.com/x.png", publicId: "evil" },
            });

        expect(res.status).toBe(200);
        const fromDb = await Task.findById(taskA._id);
        expect(fromDb.title).toBe("Renamed");
        expect(String(fromDb.user)).toBe(String(userA._id));
        expect(fromDb.image.url).toBeNull();
    });

    it("creates the task for the logged-in user, whatever user is sent", async () => {
        const res = await request(app)
            .post("/api/tasks")
            .set(as(userA))
            .send({ title: "New task", user: String(userB._id) });

        expect(res.status).toBe(201);
        const fromDb = await Task.findById(res.body._id);
        expect(String(fromDb.user)).toBe(String(userA._id));
    });

    it("returns 400 for an invalid task id", async () => {
        const res = await request(app).get("/api/tasks/not-an-id").set(as(userA));

        expect(res.status).toBe(400);
        expect(res.body.code).toBe("INVALID_ID");
    });
});