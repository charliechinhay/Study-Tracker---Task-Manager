import { randomBytes, createHash } from "node:crypto";
import AuthCode from "../models/AuthCode.js";

const CODE_TTL_MS = 60 * 1000;

export const hashCode = (code) => createHash("sha256").update(code).digest("hex");
export const createAuthCode = async (userId) => {
    const code = randomBytes(32).toString("hex");
    await AuthCode.create({
        codeHash: hashCode(code),
        user: userId,
        expiresAt: new Date(Date.now() + CODE_TTL_MS),
    });
    return code;
};

export const consumeAuthCode = async (code) => {
    const authCode = await AuthCode.findOneAndDelete({
        codeHash: hashCode(code),
        expiresAt: { $gt: new Date() },
    });
    return authCode?.user ?? null;
};