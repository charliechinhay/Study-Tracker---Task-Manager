import express from "express";
import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import User from "../models/User.js";
import auth from "../middleware/auth.js";
import passport from "../config/passport.js";
import { sendWelcomeEmail } from "../config/resend.js";
import AppError from "../utils/AppError.js";
import { loginLimiter, signupLimiter } from "../middleware/rateLimit.js";
import validate from "../middleware/validate.js";
import { registerSchema, loginSchema, exchangeCodeSchema } from "../validation/authSchemas.js";
import { createAuthCode, consumeAuthCode } from "../utils/authCode.js";

const router = express.Router();

// post / api/ auth/ register
const DEMO_EMAIL = "demo@studytracker.com";
router.post("/register", signupLimiter, validate(registerSchema), async (req, res) => {
  const { email, password } = req.body ?? {};
  const existingUser = await User.findOne({ email });
  if (existingUser) {
    throw new AppError(400, "Email already in use", "EMAIL_IN_USE");
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  await User.create({
    email,
    password: hashedPassword,
    isVerified: true,
  });

  // get welcome email
  sendWelcomeEmail(email).catch((err) =>
    console.error("Failed to send welcome email:", err),
  );

  res.status(201).json({
    message: "Account created successfully! You can now login.",
  });
});

// post / api/ auth/ login
router.post("/login", loginLimiter, validate(loginSchema), async (req, res) => {
  const { email, password } = req.body;
  if (email === DEMO_EMAIL) {
    throw new AppError(400, "Invalid credentials", "INVALID_CREDENTIALS");
  }
  const user = await User.findOne({ email });

  // Check if user registered with Google
  if (user && !user.password && user.googleId) {
    throw new AppError(400, "This account uses Google login. Please sign in with Google.", "GOOGLE_LOGIN_REQUIRED");
  }


  const isMatch = user?.password ? await bcrypt.compare(password, user.password) : false;
  if (!isMatch) {
    throw new AppError(400, "Invalid credentials", "INVALID_CREDENTIALS");
  }

  const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });

  res.json({ token });
});

// get /api/auth/google
router.get("/google", passport.authenticate("google", { scope: ["email"] }));

// get /api/auth/google/callback
router.get(
  "/google/callback",
  passport.authenticate("google", {
    session: false,
    failureRedirect: `${process.env.CLIENT_URL}/?error=google_failed`,
  }),
  async (req, res) => {
    try {
      const code = await createAuthCode(req.user._id);
      res.redirect(`${process.env.CLIENT_URL}/?code=${code}`);
    } catch (err) {
      console.error("Failed to create Google auth code:", err);
      res.redirect(`${process.env.CLIENT_URL}/?error=google_failed`);
    }
  },
);

// POST /api/auth/google/exchange 
router.post("/google/exchange", validate(exchangeCodeSchema), async (req, res) => {
  const userId = await consumeAuthCode(req.body.code);
  if (!userId) {
    throw new AppError(400, "Invalid or expired code", "INVALID_CODE");
  }

  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
  res.json({ token });
});

// GET /api/auth/me - get current user info
router.get("/me", auth, async (req, res) => {
  const user = await User.findById(req.user.id).select("email");
  if (!user) {
    throw new AppError(404, "User not found", "USER_NOT_FOUND");
  }
  res.json({ email: user.email });
});

//post /api/auth/demo
router.post("/demo", signupLimiter, async (req, res) => {
  let demoUser = await User.findOne({ email: "demo@studytracker.com" });
  if (!demoUser) {
    const hashedPassword = await bcrypt.hash(randomBytes(32).toString("hex"), 10);
    demoUser = await User.create({
      email: DEMO_EMAIL,
      password: hashedPassword,
      isVerified: true,
    });
  }
  const token = jwt.sign({ id: demoUser._id }, process.env.JWT_SECRET, {
    expiresIn: "7d",
  });
  res.json({ token });
});

export default router;
