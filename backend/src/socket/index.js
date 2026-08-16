const jwt = require("jsonwebtoken");
const { PrismaClient } = require("@prisma/client");
const { sendPush } = require("../lib/push");
const prisma = new PrismaClient();

module.exports = function initSocket(io) {
  // In-memory only — group calls are live/ephemeral, nothing to persist.
  // Map<roomId, Map<socketId, { userId, username }>>
  const groupCalls = new Map();

  function leaveGroupCall(socket) {
    for (const [roomId, participants] of groupCalls.entries()) {
      if (participants.has(socket.id)) {
        participants.delete(socket.id);
        socket.to(`call:${roomId}`).emit("group_call:participant_left", { socketId: socket.id });
        socket.to(roomId).emit("group_call:participant_left", { socketId: socket.id });
        socket.leave(`call:${roomId}`);
        if (participants.size === 0) groupCalls.delete(roomId);
      }
    }
  }

  // Every socket connection must present a valid login token.
  io.use(async (socket, next) => {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("Not authenticated"));
    try {
      const payload = jwt.verify(token, process.env.JWT_SECRET);
      socket.data.userId = payload.id;
      socket.data.username = payload.username;
      next();
    } catch {
      next(new Error("Invalid or expired session"));
    }
  });

  io.on("connection", async (socket) => {
    console.log("🔌 Connected:", socket.data.username);

    // Set user online in database
    await prisma.user.update({
      where: { id: socket.data.userId },
      data: { status: "online", lastSeen: new Date() },
    }).catch(() => {});

    // Broadcast status update
    io.emit("user_status_change", {
      userId: socket.data.userId,
      username: socket.data.username,
      status: "online",
    });

    // Personal channel — used for notifications AND incoming call rings.
    socket.join(`user:${socket.data.userId}`);

    socket.on("join_room", async ({ roomId }) => {
      socket.join(roomId);
      socket.data.roomId = roomId;
      socket.to(roomId).emit("user_joined", { username: socket.data.username });

      // Mark messages read when user joins room
      const lastMsg = await prisma.message.findFirst({
        where: { roomId },
        orderBy: { createdAt: "desc" },
      });
      if (lastMsg) {
        await prisma.readReceipt.upsert({
          where: { userId_roomId: { userId: socket.data.userId, roomId } },
          update: { lastReadMessageId: lastMsg.id },
          create: { userId: socket.data.userId, roomId, lastReadMessageId: lastMsg.id },
        }).catch(() => {});

        io.to(roomId).emit("receipt_updated", {
          roomId,
          userId: socket.data.userId,
          lastReadMessageId: lastMsg.id,
        });
      }
    });

    socket.on("mark_read", async ({ roomId, messageId }) => {
      await prisma.readReceipt.upsert({
        where: { userId_roomId: { userId: socket.data.userId, roomId } },
        update: { lastReadMessageId: messageId },
        create: { userId: socket.data.userId, roomId, lastReadMessageId: messageId },
      }).catch(() => {});

      io.to(roomId).emit("receipt_updated", {
        roomId,
        userId: socket.data.userId,
        lastReadMessageId: messageId,
      });
    });

    socket.on("leave_room", ({ roomId }) => {
      socket.leave(roomId);
      if (socket.data.roomId === roomId) socket.data.roomId = null;
    });

    // content is optional now — a message can be just a file/voice note
    socket.on("send_message", async ({ roomId, content, fileUrl, fileType, fileName, parentId }) => {
      const hasText = content && content.trim();
      if (!hasText && !fileUrl) return;

      try {
        const message = await prisma.message.create({
          data: {
            content: hasText ? content.trim() : "",
            userId: socket.data.userId,
            roomId,
            fileUrl: fileUrl || null,
            fileType: fileType || null,
            fileName: fileName || null,
            parentId: parentId || null,
          },
          include: {
            user: { select: { id: true, username: true, avatarUrl: true } },
            parent: {
              include: {
                user: { select: { id: true, username: true } },
              },
            },
            reactions: true,
          },
        });

        io.to(roomId).emit("new_message", message);

        // Update read receipt for sender
        await prisma.readReceipt.upsert({
          where: { userId_roomId: { userId: socket.data.userId, roomId } },
          update: { lastReadMessageId: message.id },
          create: { userId: socket.data.userId, roomId, lastReadMessageId: message.id },
        }).catch(() => {});

        io.to(roomId).emit("receipt_updated", {
          roomId,
          userId: socket.data.userId,
          lastReadMessageId: message.id,
        });

        const members = await prisma.roomMember.findMany({
          where: { roomId, userId: { not: socket.data.userId } },
          select: { userId: true },
        });
        const room = await prisma.room.findUnique({ where: { id: roomId }, select: { name: true } });
        const preview = fileUrl ? `📎 sent a ${fileType || "file"}` : message.content.slice(0, 80);

        // Who's actively looking at this room right now? Skip pushing to them.
        const socketsInRoom = await io.in(roomId).fetchSockets();
        const activeUserIds = new Set(socketsInRoom.map((s) => s.data.userId));

        for (const { userId } of members) {
          io.to(`user:${userId}`).emit("notification", {
            roomId,
            roomName: room?.name,
            fromUsername: socket.data.username,
            preview,
          });

          if (!activeUserIds.has(userId)) {
            const subs = await prisma.pushSubscription.findMany({ where: { userId } });
            for (const sub of subs) {
              try {
                await sendPush(sub, {
                  title: room?.name || "New message",
                  body: `${socket.data.username}: ${preview}`,
                  url: `/rooms/${roomId}`,
                });
              } catch (err) {
                // Subscription is likely expired/revoked — remove it
                if (err.statusCode === 404 || err.statusCode === 410) {
                  await prisma.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
                } else {
                  console.error("Push failed:", err.message);
                }
              }
            }
          }
        }
      } catch (err) {
        console.error("Failed to save message:", err.message);
        socket.emit("message_error", { error: "Failed to send message" });
      }
    });

    socket.on("edit_message", async ({ messageId, content }) => {
      if (!content || !content.trim()) return;
      try {
        const existing = await prisma.message.findUnique({ where: { id: messageId } });
        if (!existing || existing.userId !== socket.data.userId) return;

        const updated = await prisma.message.update({
          where: { id: messageId },
          data: { content: content.trim(), editedAt: new Date() },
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

        io.to(updated.roomId).emit("message_edited", updated);
      } catch (err) {
        console.error("Edit failed:", err.message);
      }
    });

    socket.on("delete_message", async ({ messageId }) => {
      try {
        const existing = await prisma.message.findUnique({ where: { id: messageId } });
        if (!existing || existing.userId !== socket.data.userId) return;

        const updated = await prisma.message.update({
          where: { id: messageId },
          data: { content: "This message was deleted", deletedAt: new Date(), fileUrl: null, fileType: null, fileName: null },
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

        io.to(updated.roomId).emit("message_deleted", updated);
      } catch (err) {
        console.error("Delete failed:", err.message);
      }
    });

    socket.on("toggle_reaction", async ({ messageId, emoji }) => {
      try {
        const existing = await prisma.reaction.findUnique({
          where: { userId_messageId_emoji: { userId: socket.data.userId, messageId, emoji } },
        });

        if (existing) {
          await prisma.reaction.delete({ where: { id: existing.id } });
        } else {
          await prisma.reaction.create({ data: { userId: socket.data.userId, messageId, emoji } });
        }

        const message = await prisma.message.findUnique({
          where: { id: messageId },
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

        io.to(message.roomId).emit("reaction_updated", message);
      } catch (err) {
        console.error("Failed to toggle reaction:", err.message);
      }
    });

    socket.on("typing", ({ roomId }) => {
      socket.to(roomId).emit("user_typing", { username: socket.data.username });
    });

    // WebRTC call signaling relays...
    socket.on("call:invite", ({ toUserId, offer, callType }) => {
      io.to(`user:${toUserId}`).emit("call:incoming", {
        fromUserId: socket.data.userId,
        fromUsername: socket.data.username,
        offer,
        callType,
      });
    });

    socket.on("call:answer", ({ toUserId, answer }) => {
      io.to(`user:${toUserId}`).emit("call:answered", { answer });
    });

    socket.on("call:ice-candidate", ({ toUserId, candidate }) => {
      io.to(`user:${toUserId}`).emit("call:ice-candidate", { candidate });
    });

    socket.on("call:decline", ({ toUserId }) => {
      io.to(`user:${toUserId}`).emit("call:declined");
    });

    socket.on("call:end", ({ toUserId }) => {
      io.to(`user:${toUserId}`).emit("call:ended");
    });

    // Group call WebRTC signalling
    socket.on("group_call:join", ({ roomId, callType }) => {
      if (!groupCalls.has(roomId)) groupCalls.set(roomId, new Map());
      const participants = groupCalls.get(roomId);

      const existing = Array.from(participants.entries()).map(([socketId, info]) => ({
        socketId,
        userId: info.userId,
        username: info.username,
      }));
      socket.emit("group_call:existing_participants", { participants: existing, callType });

      participants.set(socket.id, { userId: socket.data.userId, username: socket.data.username });
      socket.join(`call:${roomId}`);
      socket.to(`call:${roomId}`).emit("group_call:new_participant", {
        socketId: socket.id,
        userId: socket.data.userId,
        username: socket.data.username,
      });
    });

    socket.on("group_call:leave", () => {
      leaveGroupCall(socket);
    });

    socket.on("group_call:signal", ({ toSocketId, data }) => {
      io.to(toSocketId).emit("group_call:signal", {
        fromSocketId: socket.id,
        fromUserId: socket.data.userId,
        fromUsername: socket.data.username,
        data,
      });
    });

    socket.on("disconnect", async () => {
      if (socket.data.roomId) {
        socket.to(socket.data.roomId).emit("user_left", { username: socket.data.username });
      }

      leaveGroupCall(socket);

      // Set user offline
      await prisma.user.update({
        where: { id: socket.data.userId },
        data: { status: "offline", lastSeen: new Date() },
      }).catch(() => {});

      io.emit("user_status_change", {
        userId: socket.data.userId,
        username: socket.data.username,
        status: "offline",
      });

      console.log("❌ Disconnected:", socket.data.username);
    });
  });
};
