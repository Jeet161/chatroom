const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");

const router = express.Router();
const prisma = new PrismaClient();

function makeToken(user) {
  return jwt.sign({ id: user.id, username: user.username }, process.env.JWT_SECRET, {
    expiresIn: "30d",
  });
}

// POST /api/auth/register
router.post("/register", async (req, res) => {
  const { username, email, password } = req.body;

  if (!username?.trim() || !email?.trim() || !password) {
    return res.status(400).json({ error: "username, email, and password are all required" });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: "Password must be at least 6 characters" });
  }

  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: email.trim().toLowerCase() }, { username: username.trim() }] },
  });
  if (existing) {
    return res.status(409).json({ error: "That username or email is already taken" });
  }

  const hashed = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: {
      username: username.trim(),
      email: email.trim().toLowerCase(),
      password: hashed,
    },
  });

  const token = makeToken(user);
  res.status(201).json({ token, user: { id: user.id, username: user.username, email: user.email } });
});

// POST /api/auth/login
router.post("/login", async (req, res) => {
  const { emailOrUsername, password } = req.body;
  if (!emailOrUsername || !password) {
    return res.status(400).json({ error: "emailOrUsername and password are required" });
  }

  const user = await prisma.user.findFirst({
    where: {
      OR: [{ email: emailOrUsername.trim().toLowerCase() }, { username: emailOrUsername.trim() }],
    },
  });
  if (!user) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  const valid = await bcrypt.compare(password, user.password);
  if (!valid) {
    return res.status(401).json({ error: "Invalid credentials" });
  }

  const token = makeToken(user);
  res.json({ token, user: { id: user.id, username: user.username, email: user.email } });
});

// GET /api/auth/me -> confirms token still valid, returns fresh user info
const { requireAuth } = require("../middleware/auth");
router.get("/me", requireAuth, async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!user) return res.status(404).json({ error: "User not found" });
  res.json({ id: user.id, username: user.username, email: user.email, avatarUrl: user.avatarUrl });
});

// POST /api/auth/profile -> update user profile details (avatarUrl)
router.post("/profile", requireAuth, async (req, res) => {
  const { avatarUrl } = req.body;
  try {
    const updated = await prisma.user.update({
      where: { id: req.user.id },
      data: { avatarUrl },
    });
    res.json({ id: updated.id, username: updated.username, email: updated.email, avatarUrl: updated.avatarUrl });
  } catch (err) {
    res.status(500).json({ error: "Failed to update profile" });
  }
});

module.exports = router;
