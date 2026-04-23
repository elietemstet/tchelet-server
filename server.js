import express from 'express';
import webpush from 'web-push';
import cors from 'cors';
import dotenv from 'dotenv';
import cron from 'node-cron';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import fs from 'fs/promises';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(cors());
app.use(express.json());

// Configure web-push with VAPID keys
const vapidPublicKey = process.env.VAPID_PUBLIC_KEY;
const vapidPrivateKey = process.env.VAPID_PRIVATE_KEY;
const vapidEmail = process.env.VAPID_EMAIL || 'mailto:admin@example.com';

if (!vapidPublicKey || !vapidPrivateKey) {
  console.error('⚠️  VAPID keys not found! Run: npm run generate-vapid');
  process.exit(1);
}

webpush.setVapidDetails(vapidEmail, vapidPublicKey, vapidPrivateKey);

// In-memory storage (replace with database in production)
const subscriptions = new Map();
const SUBSCRIPTIONS_FILE = join(__dirname, 'subscriptions.json');

// Load subscriptions from file
async function loadSubscriptions() {
  try {
    const data = await fs.readFile(SUBSCRIPTIONS_FILE, 'utf-8');
    const loaded = JSON.parse(data);
    Object.entries(loaded).forEach(([userId, sub]) => {
      subscriptions.set(userId, sub);
    });
    console.log(`✅ Loaded ${subscriptions.size} subscriptions`);
  } catch (error) {
    console.log('ℹ️  No existing subscriptions file found');
  }
}

// Save subscriptions to file
async function saveSubscriptions() {
  try {
    const data = Object.fromEntries(subscriptions);
    await fs.writeFile(SUBSCRIPTIONS_FILE, JSON.stringify(data, null, 2));
  } catch (error) {
    console.error('Error saving subscriptions:', error);
  }
}

// Generate unique user ID
function generateUserId() {
  return `user_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

// Calculate zmanim times (simplified - you may want to use @hebcal/core)
function calculateZmanimForUser(coords) {
  // This is a placeholder - integrate with @hebcal/core for real calculations
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  
  return {
    alotHaShachar: new Date(today.getTime() + 5 * 60 * 60 * 1000),
    sunrise: new Date(today.getTime() + 6 * 60 * 60 * 1000),
    sofZmanShma: new Date(today.getTime() + 9 * 60 * 60 * 1000),
    sofZmanTfilla: new Date(today.getTime() + 10 * 60 * 60 * 1000),
    chatzot: new Date(today.getTime() + 12 * 60 * 60 * 1000),
    minchaGedola: new Date(today.getTime() + 12.5 * 60 * 60 * 1000),
    sunset: new Date(today.getTime() + 18 * 60 * 60 * 1000),
    tzeit: new Date(today.getTime() + 19 * 60 * 60 * 1000),
  };
}

// API Routes

// Subscribe to push notifications
app.post('/api/subscribe', async (req, res) => {
  try {
    const { endpoint, keys, settings } = req.body;

    if (!endpoint || !keys?.p256dh || !keys?.auth) {
      return res.status(400).json({ error: 'Invalid subscription data' });
    }

    // Check if subscription already exists
    let userId = null;
    for (const [id, sub] of subscriptions.entries()) {
      if (sub.endpoint === endpoint) {
        userId = id;
        break;
      }
    }

    // Create new user ID if not found
    if (!userId) {
      userId = generateUserId();
    }

    // Store subscription
    subscriptions.set(userId, {
      endpoint,
      keys,
      settings: settings || {},
      subscribedAt: new Date().toISOString(),
    });

    await saveSubscriptions();

    console.log(`✅ New subscription: ${userId}`);
    res.json({ success: true, userId });
  } catch (error) {
    console.error('Error subscribing:', error);
    res.status(500).json({ error: 'Failed to subscribe' });
  }
});

// Update subscription settings
app.put('/api/subscription/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    const { settings } = req.body;

    const subscription = subscriptions.get(userId);
    if (!subscription) {
      return res.status(404).json({ error: 'Subscription not found' });
    }

    subscription.settings = settings;
    subscriptions.set(userId, subscription);
    await saveSubscriptions();

    console.log(`✅ Updated settings for: ${userId}`);
    res.json({ success: true });
  } catch (error) {
    console.error('Error updating subscription:', error);
    res.status(500).json({ error: 'Failed to update subscription' });
  }
});

// Delete subscription
app.delete('/api/subscription/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    if (subscriptions.delete(userId)) {
      await saveSubscriptions();
      console.log(`✅ Deleted subscription: ${userId}`);
      res.json({ success: true });
    } else {
      res.status(404).json({ error: 'Subscription not found' });
    }
  } catch (error) {
    console.error('Error deleting subscription:', error);
    res.status(500).json({ error: 'Failed to delete subscription' });
  }
});

// Test notification
app.post('/api/test-notification', async (req, res) => {
  try {
    const { userId } = req.body;

    const subscription = subscriptions.get(userId);
    if (!subscription) {
      return res.status(404).json({ error: 'Subscription not found' });
    }

    const payload = JSON.stringify({
      title: 'זמנים - התראת בדיקה',
      body: 'זוהי התראת בדיקה. המערכת עובדת כראוי! ✅',
      tag: 'test-notification',
    });

    await webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: subscription.keys,
      },
      payload
    );

    console.log(`✅ Test notification sent to: ${userId}`);
    res.json({ success: true });
  } catch (error) {
    console.error('Error sending test notification:', error);
    
    // If subscription is invalid, remove it
    if (error.statusCode === 410) {
      const { userId } = req.body;
      subscriptions.delete(userId);
      await saveSubscriptions();
    }
    
    res.status(500).json({ error: 'Failed to send notification' });
  }
});

// Send notification to specific user
async function sendNotificationToUser(userId, title, body, tag = 'zmanim') {
  const subscription = subscriptions.get(userId);
  if (!subscription) {
    console.log(`⚠️  Subscription not found: ${userId}`);
    return false;
  }

  try {
    const payload = JSON.stringify({ title, body, tag });
    
    await webpush.sendNotification(
      {
        endpoint: subscription.endpoint,
        keys: subscription.keys,
      },
      payload
    );

    console.log(`✅ Notification sent to ${userId}: ${title}`);
    return true;
  } catch (error) {
    console.error(`❌ Error sending to ${userId}:`, error.message);
    
    // Remove invalid subscriptions
    if (error.statusCode === 410 || error.statusCode === 404) {
      subscriptions.delete(userId);
      await saveSubscriptions();
      console.log(`🗑️  Removed invalid subscription: ${userId}`);
    }
    
    return false;
  }
}

// Scheduled notification checker (runs every minute)
cron.schedule('* * * * *', async () => {
  const now = new Date();
  console.log(`⏰ Checking notifications at ${now.toLocaleTimeString('he-IL')}`);

  for (const [userId, subscription] of subscriptions.entries()) {
    const { settings } = subscription;
    
    if (!settings?.notifications || !settings?.coords) {
      continue;
    }

    // Calculate zmanim for user's location
    const zmanim = calculateZmanimForUser(settings.coords);

    // Check each zman
    for (const [zmanKey, zmanTime] of Object.entries(zmanim)) {
      const notifPref = settings.notifications[zmanKey];
      
      if (!notifPref?.enabled) continue;

      // Calculate notification time (zman time - offset)
      const notifTime = new Date(zmanTime.getTime() - notifPref.offsetMin * 60 * 1000);
      
      // Check if we should send notification (within 1 minute window)
      const timeDiff = notifTime.getTime() - now.getTime();
      if (timeDiff >= 0 && timeDiff < 60000) {
        const zmanLabels = {
          alotHaShachar: 'עלות השחר',
          sunrise: 'הנץ החמה',
          sofZmanShma: 'סוף זמן קריאת שמע',
          sofZmanTfilla: 'סוף זמן תפילה',
          chatzot: 'חצות היום',
          minchaGedola: 'מנחה גדולה',
          sunset: 'שקיעה',
          tzeit: 'צאת הכוכבים',
        };

        const label = zmanLabels[zmanKey] || zmanKey;
        const timeStr = zmanTime.toLocaleTimeString('he-IL', { 
          hour: '2-digit', 
          minute: '2-digit' 
        });

        const body = notifPref.offsetMin > 0
          ? `${label} בעוד ${notifPref.offsetMin} דקות (${timeStr})`
          : `${label} כעת`;

        await sendNotificationToUser(userId, 'זמנים', body, zmanKey);
      }
    }
  }
});

// Health check
app.get('/health', (req, res) => {
  res.json({ 
    status: 'ok', 
    subscriptions: subscriptions.size,
    timestamp: new Date().toISOString()
  });
});

// Start server
async function start() {
  await loadSubscriptions();
  
  app.listen(PORT, () => {
    console.log(`\n🚀 Push Notification Server running on port ${PORT}`);
    console.log(`📊 Active subscriptions: ${subscriptions.size}`);
    console.log(`🔑 VAPID configured: ${vapidPublicKey.substring(0, 20)}...`);
    console.log(`\n✅ Server ready to send notifications!\n`);
  });
}

start();
