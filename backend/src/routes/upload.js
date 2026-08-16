const express = require("express");
const multer = require("multer");
const path = require("path");
const crypto = require("crypto");
const { requireAuth } = require("../middleware/auth");

const router = express.Router();

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, path.join(__dirname, "..", "..", "uploads")),
  filename: (req, file, cb) => {
    const uniqueName = crypto.randomUUID() + path.extname(file.originalname);
    cb(null, uniqueName);
  },
});

// 25MB limit — generous for family photos/voice notes, keeps free disk usage sane
const upload = multer({ storage, limits: { fileSize: 25 * 1024 * 1024 } });

function classifyFileType(mimetype) {
  if (mimetype.startsWith("image/")) return "image";
  if (mimetype.startsWith("video/")) return "video";
  if (mimetype.startsWith("audio/")) return "audio";
  return "file";
}

// POST /api/upload -> multipart/form-data with field "file"
router.post("/", requireAuth, upload.single("file"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "No file uploaded" });

  const fileType = classifyFileType(req.file.mimetype);
  const url = `/uploads/${req.file.filename}`;

  res.json({ url, type: fileType, name: req.file.originalname });
});

module.exports = router;
