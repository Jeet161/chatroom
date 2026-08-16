const webpush = require("web-push");

webpush.setVapidDetails(
  "mailto:admin@example.com",
  process.env.VAPID_PUBLIC_KEY,
  process.env.VAPID_PRIVATE_KEY
);

// Sends a push notification to one subscription. Safe to call even if the
// subscription is stale — expired ones just fail silently and get cleaned up
// by the caller.
async function sendPush(subscription, payload) {
  const pushSubscription = {
    endpoint: subscription.endpoint,
    keys: { p256dh: subscription.p256dh, auth: subscription.auth },
  };
  return webpush.sendNotification(pushSubscription, JSON.stringify(payload));
}

module.exports = { sendPush };
