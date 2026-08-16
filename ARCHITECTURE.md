# ChatApp Architecture & Backend Overview

This document provides a high-level overview of the ChatApp architecture, technology stack, and data flow. It is designed to help developers and technical stakeholders understand how the application functions under the hood.

## 1. The Technology Stack

This project uses a modern, full-stack Javascript architecture.

### Backend (The Server & Database)
*   **Node.js & Express:** The core server framework handling standard HTTP requests (APIs).
*   **Socket.IO:** The engine for **real-time bi-directional communication**. This is crucial. Standard APIs require the client to ask for data; Socket.IO allows the server to *push* data (like new messages or incoming calls) instantly to the frontend.
*   **PostgreSQL:** A robust, relational SQL database used to store all persistent data (users, messages, rooms).
*   **Prisma ORM (Object-Relational Mapper):** This acts as the bridge between the Node.js code and the PostgreSQL database. Instead of writing raw SQL queries, the backend uses Prisma to write type-safe Javascript code to interact with the database.
*   **JWT (JSON Web Tokens) & Bcrypt:** For security. Bcrypt hashes user passwords so they are never stored in plain text. JWTs are used for stateless authentication (keeping users logged in).
*   **Multer:** A middleware used specifically for handling file uploads (images, voice notes, videos) from the frontend to the server's disk.
*   **Web-Push:** For sending push notifications to users even when they aren't actively looking at the app.

### Frontend (The Client UI)
*   **React (via Vite):** The UI is built with React. Vite is used as the build tool because it is incredibly fast for development.
*   **TailwindCSS:** Used for styling the application quickly using utility classes.
*   **Socket.IO Client & Axios:** Axios is used to talk to the standard Express APIs, while the Socket.IO client connects to the real-time server.
*   **WebRTC:** (Browser built-in API) used for the actual peer-to-peer audio/video calling.

---

## 2. How Everything Works Step-by-Step (The Data Flow)

Here is how the main features of the app actually work in the backend:

### A. Authentication & Users
When a user signs up, the frontend sends a request to the `/api/auth` endpoint. 
1. The backend uses **Bcrypt** to scramble the password.
2. It uses **Prisma** to save the new user into the **PostgreSQL** database.
3. Upon logging in, the backend verifies the password and generates a **JWT (JSON Web Token)**. This token acts as a VIP pass; the frontend sends it with future requests to prove who is acting.

### B. The Database Structure (Schema)
The core database tables defined in the Prisma schema (`backend/prisma/schema.prisma`) are:
*   **User:** Stores credentials and online status.
*   **Room & RoomMember:** A Room can be a direct message (`isDM = true`) or a group chat. RoomMembers link Users to Rooms with roles (admin, member).
*   **Message & Reaction:** Stores the actual chat text, file links, and supports threaded replies.
*   **FriendRequest:** Handles the social system.

### C. Sending a Chat Message (Real-Time)
This relies heavily on **Socket.IO**:
1. When User A types and hits send, the frontend sends the message to the backend via a Socket.IO event (or an API post).
2. The backend intercepts this, uses **Prisma** to save the `Message` into the database and link it to the specific `Room`.
3. The backend then uses **Socket.IO** to instantly *broadcast* that new message to all other connected clients who are currently in that same `Room`.
4. Other users' frontends receive the event and update the UI instantly without needing to refresh the page.

### D. File Uploads (Images/Voice Notes)
1. The frontend packages the file and sends it to the `/api/upload` endpoint.
2. The **Multer** middleware intercepts the file, saves it to a local `uploads/` folder on the server.
3. The backend returns a static URL pointing to that file (e.g., `http://localhost:4000/uploads/image.jpg`).
4. That URL is then saved in the database as part of a `Message`.

### E. Audio/Video Calling (Signaling)
The backend does *not* stream the actual video data (that would be too heavy). Instead, it acts as a "switchboard" for **WebRTC signaling**:
1. User A wants to call User B. User A's frontend creates a "WebRTC Offer" (like saying "Here is how you can connect your camera to mine directly").
2. User A sends this offer to the backend via **Socket.IO**.
3. The backend looks up User B and uses **Socket.IO** to forward the offer to them.
4. User B accepts, sends an "Answer" back through the backend to User A.
5. Once they exchange this connection info, the frontend (via the `CallOverlay.jsx` components) establishes a direct, Peer-to-Peer connection between the two browsers using **WebRTC**. The heavy lifting of the video data stays off the server.

---
*If asked about the architecture in a technical setting, the summary is:*
> "It's a Node/Express backend using PostgreSQL with Prisma as the ORM. We use standard REST APIs for things like auth and file uploads via Multer, but the core chat and WebRTC call signaling is fully real-time powered by Socket.IO."
