const express = require("express");
const { PrismaClient } = require("@prisma/client");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();
const prisma = new PrismaClient();

router.use(requireAuth);

// GET /api/social/friends -> list user's friends
router.get("/friends", async (req, res) => {
  const userId = req.user.id;
  const friendships = await prisma.friendRequest.findMany({
    where: {
      status: "ACCEPTED",
      OR: [{ senderId: userId }, { receiverId: userId }],
    },
    include: {
      sender: { select: { id: true, username: true, status: true, avatarUrl: true } },
      receiver: { select: { id: true, username: true, status: true, avatarUrl: true } },
    },
  });

  const friends = friendships.map((f) => {
    return f.senderId === userId ? f.receiver : f.sender;
  });

  res.json(friends);
});

// GET /api/social/friends/requests -> pending requests
router.get("/friends/requests", async (req, res) => {
  const userId = req.user.id;
  const requests = await prisma.friendRequest.findMany({
    where: { receiverId: userId, status: "PENDING" },
    include: { sender: { select: { id: true, username: true, avatarUrl: true } } },
  });
  res.json(requests);
});

// POST /api/social/friends/request -> send friend request
router.post("/friends/request", async (req, res) => {
  const { username } = req.body;
  if (!username) return res.status(400).json({ error: "Username is required" });

  const receiver = await prisma.user.findUnique({ where: { username } });
  if (!receiver) return res.status(404).json({ error: "User not found" });
  if (receiver.id === req.user.id) {
    return res.status(400).json({ error: "You cannot add yourself as a friend" });
  }

  const existing = await prisma.friendRequest.findFirst({
    where: {
      OR: [
        { senderId: req.user.id, receiverId: receiver.id },
        { senderId: receiver.id, receiverId: req.user.id },
      ],
    },
  });

  if (existing) {
    return res.status(400).json({ error: "Friend request already exists or you are already friends" });
  }

  const request = await prisma.friendRequest.create({
    data: {
      senderId: req.user.id,
      receiverId: receiver.id,
      status: "PENDING",
    },
  });

  res.json(request);
});

// POST /api/social/friends/accept -> accept friend request
router.post("/friends/accept", async (req, res) => {
  const { requestId } = req.body;
  if (!requestId) return res.status(400).json({ error: "Request ID is required" });

  const request = await prisma.friendRequest.findUnique({
    where: { id: requestId },
  });

  if (!request || request.receiverId !== req.user.id) {
    return res.status(404).json({ error: "Request not found" });
  }

  await prisma.friendRequest.update({
    where: { id: requestId },
    data: { status: "ACCEPTED" },
  });

  res.json({ message: "Friend request accepted" });
});

// GET /api/social/dms -> get list of direct message rooms
router.get("/dms", async (req, res) => {
  const userId = req.user.id;
  const dmRooms = await prisma.room.findMany({
    where: {
      isDM: true,
      members: { some: { userId } },
    },
    include: {
      members: {
        include: {
          user: { select: { id: true, username: true, status: true, avatarUrl: true } },
        },
      },
    },
  });
  res.json(dmRooms);
});

// POST /api/social/dms -> start or open a DM room with a user
router.post("/dms", async (req, res) => {
  const { userId: otherUserId } = req.body;
  const myUserId = req.user.id;
  if (!otherUserId) return res.status(400).json({ error: "User ID is required" });

  // Find existing DM room between these two users
  const existing = await prisma.room.findFirst({
    where: {
      isDM: true,
      AND: [
        { members: { some: { userId: myUserId } } },
        { members: { some: { userId: otherUserId } } },
      ],
    },
  });

  if (existing) {
    return res.json(existing);
  }

  const otherUser = await prisma.user.findUnique({ where: { id: otherUserId } });
  if (!otherUser) return res.status(404).json({ error: "User not found" });

  // Create new DM room
  const newRoom = await prisma.room.create({
    data: {
      name: `${req.user.username} & ${otherUser.username}`,
      isDM: true,
      isPrivate: true,
      members: {
        create: [
          { userId: myUserId, role: "owner" },
          { userId: otherUserId, role: "member" },
        ],
      },
    },
  });

  res.json(newRoom);
});

module.exports = router;
