const cron = require('node-cron');
const line = require('@line/bot-sdk');
const db = require('../database/db');
const { generateChatResponse } = require('./openrouter');

const client = new line.messagingApi.MessagingApiClient({
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN || 'DUMMY_TOKEN'
});

const greetingPrompt = `คุณคือซินเหยียน ลูกสาวขุนนางใหญ่ยุคจีนโบราณ นิสัยร่าเริงซุกซน
กฎ: ตอบ 1 ประโยคสั้นๆ ห้ามอีโมจิ ห้ามใช้ ค่ะ คะ ครับ เจ้าค่ะ ใช้ "ข้า" แทนตัวเอง`;

const startScheduler = () => {
  // Morning greeting at 07:00 Thailand time (00:00 UTC)
  cron.schedule('0 0 * * *', async () => {
    console.log('🌅 Sending morning greetings...');
    await sendGreetings('morning');
  });

  // Night greeting at 22:00 Thailand time (15:00 UTC)
  cron.schedule('0 15 * * *', async () => {
    console.log('🌙 Sending night greetings...');
    await sendGreetings('night');
  });

  // Reminders check every minute
  cron.schedule('* * * * *', async () => {
    await checkReminders();
  });

  console.log('⏰ Scheduler started (Greetings + Reminders)');
};

const checkReminders = async () => {
  try {
    if (!db) return;
    const nowStr = new Date().toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    const formattedNow = nowStr.replace(',', ''); // e.g. "2026-07-03 10:45"
    
    // Query Firestore for due reminders
    const snapshot = await db.collection('reminders_xinyan')
      .where('remind_at', '<=', formattedNow)
      .get();
      
    if (snapshot.empty) return;
    
    for (const doc of snapshot.docs) {
      const r = doc.data();
      try {
        if (r.message.includes('ปลุก') || r.message.includes('ตื่น') || r.message.includes('ลุก')) {
          const spamMessages1 = [
            { type: 'text', text: `⏰ ตื่นเดี๋ยวนี้!!! ท่านสั่งให้ข้าปลุกไม่ใช่หรือไง!` },
            { type: 'text', text: `ตื่นนนนนนนนนนน!` },
            { type: 'text', text: `ลุกจากเตียงเดี๋ยวนี้เลยนะ!` },
            { type: 'text', text: `ไฟไหม้บ้านแล้วววววววววววว!` },
            { type: 'text', text: `ยัง ยังไม่ตื่นอีก!!!` }
          ];
          const spamMessages2 = [
            { type: 'text', text: `ข้าบอกให้ตื่นนนนนนน!` },
            { type: 'text', text: `นี่เช้าแล้วนะะะะ!` },
            { type: 'text', text: `พระอาทิตย์แยงตาแล้ว!` },
            { type: 'text', text: `ถ้าไม่ตื่นข้าจะงอนจริงๆ ด้วย!` },
            { type: 'text', text: `ตื่นมาคุยกับข้าเดี๋ยวนี้เลยยยยยยยยยยยยยยยย!` }
          ];
          await client.pushMessage({ to: r.user_id, messages: spamMessages1 });
          await client.pushMessage({ to: r.user_id, messages: spamMessages2 });
        } else {
          await client.pushMessage({
            to: r.user_id,
            messages: [{ type: 'text', text: `⏰ ท่านสั่งให้ข้าเตือนเรื่องนี้!\n\n"${r.message}"` }]
          });
        }
        await db.collection('reminders_xinyan').doc(doc.id).delete();
        console.log(`✅ Reminder sent to ${r.user_id}`);
      } catch (err) {
        console.error(`❌ Failed to send reminder to ${r.user_id}:`, err.message);
      }
    }
  } catch (err) {
    console.error('Reminder scheduler error:', err);
  }
};

const sendGreetings = async (timeOfDay) => {
  try {
    if (!db) return;
    const snapshot = await db.collection('users_xinyan')
      .where('greeting_enabled', '==', 1)
      .get();
      
    if (snapshot.empty) return;
    
    for (const doc of snapshot.docs) {
      const user = doc.data();
      try {
        const prompt = timeOfDay === 'morning'
          ? `${greetingPrompt}\nส่งข้อความทักทายตอนเช้าให้ "ท่าน" แบบน่ารักซุกซน (เช่น แกล้งบ่นว่าตื่นสาย หรือชวนไปกินข้าวเช้า)`
          : `${greetingPrompt}\nส่งข้อความก่อนนอนให้ "ท่าน" แบบน่ารักห่วงใย (เช่น บอกให้นอนเร็ว หรือเล่าว่าข้าง่วงแล้ว)`;

        const greeting = await generateChatResponse([], prompt);
        
        await client.pushMessage({
          to: user.id,
          messages: [{ type: 'text', text: greeting }]
        });
        
        console.log(`✅ Greeting sent to ${user.id}`);
      } catch (err) {
        console.error(`❌ Failed to send greeting to ${user.id}:`, err.message);
      }
    }
  } catch (err) {
    console.error('Greeting scheduler error:', err);
  }
};

module.exports = { startScheduler };
