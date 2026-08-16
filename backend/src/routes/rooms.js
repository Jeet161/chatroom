const express = require("express");
const { PrismaClient } = require("@prisma/client");
const { requireAuth } = require("../middleware/auth");
const crypto = require("crypto");

const router = express.Router();
const prisma = new PrismaClient();

// Everything below requires a logged-in user.
router.use(requireAuth);

// GET /api/rooms -> list all public/private standard rooms (exclude DMs)
router.get("/", async (req, res) => {
  const rooms = await prisma.room.findMany({
    where: { isDM: false },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { members: true, messages: true } } },
  });
  res.json(rooms);
});

// POST /api/rooms -> create a room (creator auto-joins as owner)
router.post("/", async (req, res) => {
  const { name, isPrivate } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: "Room name is required" });
  }

  // Auto-generate invite code for every room
  const inviteCode = crypto.randomBytes(4).toString("hex");

  const room = await prisma.room.create({
    data: {
      name: name.trim(),
      isPrivate: !!isPrivate,
      inviteCode,
      members: { create: { userId: req.user.id, role: "owner" } },
    },
  });
  res.status(201).json(room);
});

// GET /api/rooms/by-invite/:code -> get room details by invite code
router.get("/by-invite/:code", async (req, res) => {
  const room = await prisma.room.findUnique({
    where: { inviteCode: req.params.code },
  });
  if (!room) return res.status(404).json({ error: "Invalid invite code" });
  res.json(room);
});

// POST /api/rooms/by-invite/:code/join -> join a room via invite code
router.post("/by-invite/:code/join", async (req, res) => {
  const room = await prisma.room.findUnique({
    where: { inviteCode: req.params.code },
  });
  if (!room) return res.status(404).json({ error: "Room not found" });

  const existingMembership = await prisma.roomMember.findUnique({
    where: { userId_roomId: { userId: req.user.id, roomId: room.id } },
  });
  if (!existingMembership) {
    await prisma.roomMember.create({ data: { userId: req.user.id, roomId: room.id } });
  }

  res.json({ room });
});

// GET /api/rooms/:id -> single room + its members
router.get("/:id", async (req, res) => {
  const room = await prisma.room.findUnique({
    where: { id: req.params.id },
    include: { members: { include: { user: { select: { id: true, username: true, status: true, avatarUrl: true } } } } },
  });
  if (!room) return res.status(404).json({ error: "Room not found" });
  res.json(room);
});

// POST /api/rooms/:id/join -> join a room as the logged-in user
router.post("/:id/join", async (req, res) => {
  const room = await prisma.room.findUnique({ where: { id: req.params.id } });
  if (!room) return res.status(404).json({ error: "Room not found" });

  const existingMembership = await prisma.roomMember.findUnique({
    where: { userId_roomId: { userId: req.user.id, roomId: room.id } },
  });
  if (!existingMembership) {
    await prisma.roomMember.create({ data: { userId: req.user.id, roomId: room.id } });
  }

  res.json({ room });
});

// GET /api/rooms/:id/messages -> last 50 messages, oldest first, with reactions and parent replies
router.get("/:id/messages", async (req, res) => {
  const messages = await prisma.message.findMany({
    where: { roomId: req.params.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: {
      user: { select: { id: true, username: true, avatarUrl: true } },
      parent: {
        include: {
          user: { select: { id: true, username: true } },
        },
      },
      reactions: { include: { user: { select: { id: true, username: true } } } },
    },
  });
  res.json(messages.reverse());
});

// GET /api/rooms/:id/search -> search messages inside a room
router.get("/:id/search", async (req, res) => {
  const { q } = req.query;
  if (!q) return res.json([]);

  const messages = await prisma.message.findMany({
    where: {
      roomId: req.params.id,
      content: { contains: q, mode: "insensitive" },
    },
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { id: true, username: true, avatarUrl: true } },
      parent: {
        include: {
          user: { select: { id: true, username: true } },
        },
      },
      reactions: { include: { user: { select: { id: true, username: true } } } },
    },
  });
  res.json(messages);
});

module.exports = router;
