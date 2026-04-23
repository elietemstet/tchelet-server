import webpush from 'web-push';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

async function generateVapidKeys() {
  console.log('🔑 Generating VAPID keys...\n');

  const vapidKeys = webpush.generateVAPIDKeys();

  const envContent = `# VAPID Keys for Push Notifications
# Keep these secret and secure!

VAPID_PUBLIC_KEY=${vapidKeys.publicKey}
VAPID_PRIVATE_KEY=${vapidKeys.privateKey}
VAPID_EMAIL=mailto:your-email@example.com

# Server Configuration
PORT=3001
`;

  const envPath = join(__dirname, '.env');
  
  try {
    await fs.writeFile(envPath, envContent);
    console.log('✅ VAPID keys generated successfully!\n');
    console.log('📄 Keys saved to: server/.env\n');
    console.log('🔑 Public Key (add this to your frontend .env):');
    console.log(`VITE_VAPID_PUBLIC_KEY=${vapidKeys.publicKey}\n`);
    console.log('⚠️  IMPORTANT: Update VAPID_EMAIL in server/.env with your actual email\n');
    console.log('📝 Next steps:');
    console.log('   1. Copy the public key to your frontend .env file');
    console.log('   2. Update VAPID_EMAIL in server/.env');
    console.log('   3. Run: npm start\n');
  } catch (error) {
    console.error('❌ Error writing .env file:', error);
  }
}

generateVapidKeys();
