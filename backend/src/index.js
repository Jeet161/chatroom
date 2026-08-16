require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");
const http = require("http");
const { Server } = require("socket.io");

const healthRoutes = require("./routes/health");
const roomsRoutes = require("./routes/rooms");
const authRoutes = require("./routes/auth");
const uploadRoutes = require("./routes/upload");
const pushRoutes = require("./routes/push");
const socialRoutes = require("./routes/social");
const initSocket = require("./socket");

const app = express();
const server = http.createServer(app);

const CLIENT_URL = process.env.CLIENT_URL || "http://localhost:5173";

app.use(cors({ origin: CLIENT_URL }));
app.use(express.json());

// Serve uploaded photos/videos/voice notes as static files
app.use("/uploads", express.static(path.join(__dirname, "..", "uploads")));

// Routes
app.use("/api/health", healthRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/rooms", roomsRoutes);
app.use("/api/upload", uploadRoutes);
app.use("/api/push", pushRoutes);
app.use("/api/social", socialRoutes);

// Socket.IO (real-time layer: chat + calling signaling)
const io = new Server(server, {
  cors: { origin: CLIENT_URL },
  maxHttpBufferSize: 1e7,
});
initSocket(io);

const PORT = process.env.PORT || 4000;
server.listen(PORT, () => {
  console.log(`✅ Backend running on http://localhost:${PORT}`);
});
