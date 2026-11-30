const express = require("express");
const router = express.Router();
const { verifyToken } = require("../middleware/authMiddleware");
const notificationController = require("../controllers/notificationController");

// Real-time SSE stream endpoint (authenticates via header or ?token= query param)
router.get("/stream", notificationController.streamNotifications);

// Protected endpoints (require valid Bearer token)
router.use(verifyToken);

router.get("/", notificationController.getNotifications);
router.get("/unread-count", notificationController.getUnreadCount);
router.patch("/read-all", notificationController.markAllAsRead);
router.patch("/:id/read", notificationController.markAsRead);
router.delete("/:id", notificationController.deleteNotification);
router.post("/push-token", notificationController.registerPushToken);

module.exports = router;
