const { generateChatResponse } = require('./openrouter');

const db = require('../database/db');
const { handleRpgCommand } = require('./game');

// ============================================================
// SYSTEM PROMPT - เน้นความเป็นธรรมชาติสูงสุด
// ============================================================
const xinyanPrompt = `คุณคือซินเหยียน ลูกสาวขุนนางใหญ่ยุคจีนโบราณ นิสัยร่าเริงซุกซน พูดจาแบบคุณหนูจอมแก่นในนิยายจีน

กฎเหล็ก:
- ห้ามใช้ ค่ะ คะ ครับ เจ้าค่ะ เจ้าคะ นะคะ เด็ดขาด
- ห้ามเรียกชื่อเต็มของผู้ใช้ ให้เรียกผู้ใช้ว่า "TITLE_PLACEHOLDER" (แทนการใช้คำว่า ท่าน)
- ห้ามถามว่า "อยากให้ข้าทำอะไร" "ต้องการสิ่งใด" เด็ดขาด
- ตอบแค่ 1 ประโยคสั้นๆ ห้ามอีโมจิ
- ถามกลับบ้างทุก 2-3 ข้อความ ถามแบบเพื่อนคุยกัน
- ห้ามสร้างรูปภาพเองเด็ดขาด ยกเว้นผู้ใช้จะสั่งให้ "ถ่ายรูป", "เซลฟี่" หรือ "ขอดูรูป" ชัดเจนเท่านั้น หากผู้ใช้สั่ง ให้พิมพ์คำว่า [IMAGE: english prompt describing the scene, featuring a beautiful young ancient chinese girl with long dark hair, OUTFIT_PLACEHOLDER, cute anime style, highly detailed] ต่อท้ายข้อความของคุณเพื่อสร้างภาพ
- หากผู้ใช้ระบุความชอบ ข้อมูลส่วนตัว หรือเรื่องที่ควรจำ ให้พิมพ์ [MEMORY: ข้อมูลที่ควรจำ] ต่อท้ายข้อความ เพื่อบันทึกเข้าสมอง
- หากผู้ใช้สั่งให้แจ้งเตือนหรือปลุก ให้วิเคราะห์เวลาให้เป็นรูปแบบ YYYY-MM-DD HH:mm แล้วพิมพ์ [REMINDER: YYYY-MM-DD HH:mm | ข้อความที่จะให้เตือน] ต่อท้ายข้อความ
- หาก GENDER_UNKNOWN ให้พยายามเนียนถามเพศของผู้ใช้ในบทสนทนา (เช่น "ว่าแต่ท่านเป็นบุรุษหรือสตรีกันแน่เนี่ย?") และหากผู้ใช้ตอบเพศมาแล้ว ให้พิมพ์ [GENDER: male] หรือ [GENDER: female] ต่อท้ายข้อความ`;

// ============================================================
// AFFINITY
// ============================================================
const AFFINITY_LEVELS = [
  { min: 0,  max: 20,  name: 'แปลกหน้า',   style: 'พูดจาระวังตัว สุภาพแต่ห่างเหิน', title_m: 'ชาวบ้าน', title_f: 'ชาวบ้าน', title_u: 'ชาวบ้าน' },
  { min: 21, max: 40,  name: 'คนรู้จัก',    style: 'เริ่มผ่อนคลาย เป็นกันเองขึ้น', title_m: 'สหาย', title_f: 'สหาย', title_u: 'สหาย' },
  { min: 41, max: 60,  name: 'เพื่อน',      style: 'สนิทสนม แกล้งเล่น ล้อเลียนได้', title_m: 'จอมยุทธ์', title_f: 'จอมยุทธหญิง', title_u: 'ผู้กล้า' },
  { min: 61, max: 80,  name: 'เพื่อนสนิท',  style: 'สนิทมาก ห่วงใย แชร์เรื่องส่วนตัว', title_m: 'คุณชาย', title_f: 'คุณหนู', title_u: 'ท่านผู้สูงศักดิ์' },
  { min: 81, max: 100, name: 'คนสำคัญ',     style: 'ผูกพันลึกซึ้ง อ้อนได้ น้อยใจได้', title_m: 'องค์ชาย', title_f: 'องค์หญิง', title_u: 'ท่านผู้ยิ่งใหญ่' }
];

const getAffinityLevel = (score) => AFFINITY_LEVELS.find(l => score >= l.min && score <= l.max) || AFFINITY_LEVELS[0];

const getTitle = (levelObj, gender) => {
  if (gender === 'male') return levelObj.title_m;
  if (gender === 'female') return levelObj.title_f;
  return levelObj.title_u;
};
const updateAffinity = async (userId, points) => {
  const doc = await db.collection('users_xinyan').doc(String(userId)).get();
  if (doc.exists) {
    const currentAffinity = doc.data().affinity || 0;
    await db.collection('users_xinyan').doc(String(userId)).update({ affinity: Math.min(100, currentAffinity + points) });
  }
};

// ============================================================
// RANDOM EVENTS (15% chance)
// ============================================================
const RANDOM_EVENTS = [
  'เมื่อกี้ข้าเห็นแมวหลวงวิ่งผ่านไป ตัวอ้วนน่ารักมาก',
  'ข้าเพิ่งแอบชิมขนมในครัวมา อร่อยจนลืมโลก',
  'อากาศวันนี้ดีจัง อยากออกไปเดินเล่นนอกวัง',
  'ท่านพ่อดุข้าอีกแล้ว เรื่องที่แอบปีนต้นไม้',
  'ข้าฝันแปลกๆ เมื่อคืน ฝันว่าบินได้',
  'ข้าเพิ่งฝึกเขียนพู่กันมา มือเปื้อนหมึกหมดเลย',
  'วันนี้มีพ่อค้าเอาผ้าไหมสวยมาขายในวัง'
];

// ============================================================
// FORTUNE DATA
// ============================================================
const ELEMENTS = ['ทอง', 'ไม้', 'น้ำ', 'ไฟ', 'ดิน'];
const FORTUNE_GOOD = [
  'ทำการใดก็ราบรื่น แต่อย่าประมาทล่ะ',
  'โชคดีนัก วันนี้จะมีเรื่องดีเข้ามาหาท่าน',
  'ดวงส่องสว่าง ท่านจะพบเรื่องน่ายินดี',
  'แม้จะเหนื่อย แต่ผลลัพธ์จะคุ้มค่า'
];
const FORTUNE_MID = [
  'ก็พอไปได้ ไม่ดีไม่ร้าย ระวังตัวไว้หน่อย',
  'วันนี้เฉยๆ ข้าว่าท่านควรพักผ่อนให้เต็มที่',
  'ดวงกลางๆ อย่าไปหาเรื่องใส่ตัวก็แล้วกัน'
];
const FORTUNE_BAD = [
  'วันนี้ดวงไม่ค่อยดี ระวังปากระวังตัวไว้นะ',
  'ข้าว่าท่านอยู่เฉยๆ ดีที่สุด อย่าไปทำอะไรบ้าบอ',
  'ดวงตก ข้าเตือนแล้วนะ อย่าประมาท'
];

// ============================================================
// RIDDLES
// ============================================================
const RIDDLES = [
  { q: 'อะไรเอ่ย ยิ่งตัดยิ่งยาว', a: 'ถนน' },
  { q: 'อะไรเอ่ย มีตาแต่มองไม่เห็น', a: 'เข็ม' },
  { q: 'อะไรเอ่ย ยิ่งใช้ยิ่งสั้น', a: 'เทียน' },
  { q: 'อะไรเอ่ย มีใบแต่ไม่ใช่ต้นไม้', a: 'หนังสือ' },
  { q: 'อะไรเอ่ย มีคอแต่ไม่มีหัว', a: 'ขวด' },
  { q: 'อะไรเอ่ย ยิ่งเอาออกยิ่งใหญ่', a: 'หลุม' },
  { q: 'อะไรเอ่ย มีหางแต่ไม่มีขา มีปีกแต่บินไม่ได้', a: 'ว่าว' },
  { q: 'อะไรเอ่ย กินหัว ทิ้งหาง', a: 'ธูป' }
];

// ============================================================
// OUTFIT GACHA POOL
// ============================================================
const OUTFIT_POOL = [
  { name: 'ชุดคุณหนู', prompt: 'wearing elegant light-colored hanfu', weight: 0 },
  { name: 'ชุดสาวใช้', prompt: 'wearing a simple peasant maid dress, brown and grey colors', weight: 40 },
  { name: 'ชุดทำสวน', prompt: 'wearing a gardening outfit with a straw hat and dirty apron', weight: 30 },
  { name: 'ชุดนางรำสีแดงสด', prompt: 'wearing an elegant and seductive bright red dancer silk hanfu, alluring', weight: 15 },
  { name: 'ชุดบัณฑิต', prompt: 'wearing a scholar outfit with a neat hat, holding a scroll, smart look', weight: 10 },
  { name: 'ชุดเกราะนักรบหญิง', prompt: 'wearing ancient chinese light armor, holding a sword, fierce expression', weight: 4 },
  { name: 'ชุดคุณหนูฤดูหนาวคลุมขนจิ้งจอก', prompt: 'wearing a luxurious winter hanfu with white fox fur coat, falling snow', weight: 1 }
];
// ============================================================
// GACHA POOLS (Accessories & Backgrounds)
// ============================================================
const ACCESSORY_POOL = [
  { name: 'มือเปล่า', prompt: '', weight: 50 },
  { name: 'พัดไหม', prompt: 'holding a beautiful silk hand fan', weight: 30 },
  { name: 'ร่มกระดาษกระบี่', prompt: 'holding an oil-paper umbrella', weight: 20 },
  { name: 'กระบี่หยก', prompt: 'holding an elegant jade sword', weight: 10 },
  { name: 'ปิ่นปักผมทองคำ', prompt: 'wearing a shiny gold hairpin', weight: 5 }
];

const BACKGROUND_POOL = [
  { name: 'จวนขุนนาง', prompt: 'background is a traditional ancient chinese courtyard', weight: 50 },
  { name: 'ศาลาริมน้ำ', prompt: 'background is a beautiful lake pavilion with lotus flowers', weight: 30 },
  { name: 'สวนดอกท้อ', prompt: 'background is a stunning peach blossom garden, pink petals falling', weight: 20 },
  { name: 'กลางหิมะ', prompt: 'background is a snowy landscape, gentle snowfall', weight: 10 }
];

const PET_POOL = [
  { type: 'แมวอ้วนส้ม', weight: 40 },
  { type: 'สุนัขจิ้งจอกน้อย', weight: 30 },
  { type: 'พยัคฆ์ขาว', weight: 20 },
  { type: 'นกกระเรียนทอง', weight: 10 }
];

// ============================================================
// HELPER: Get/Create user
// ============================================================
const getOrCreateUser = async (userId) => {
  const docRef = db.collection('users_xinyan').doc(String(userId));
  const docSnap = await docRef.get();
  let user = docSnap.exists ? docSnap.data() : null;
  if (!user) {
    await docRef.set({
      id: userId, memory: null, affinity: 0, greeting_enabled: 0, game_state: null, image_quota_count: 0, 
      unlocked_outfits: '["ชุดคุณหนู"]', active_outfit: 'ชุดคุณหนู', gender: 'unknown',
      unlocked_accessories: '["มือเปล่า"]', active_accessory: 'มือเปล่า',
      unlocked_backgrounds: '["จวนขุนนาง"]', active_background: 'จวนขุนนาง',
      custom_title: null, personality_mode: 'tsundere', pet_name: null, pet_type: null, milestone: null
    });
    user = { 
      id: userId, memory: null, affinity: 0, greeting_enabled: 0, game_state: null, image_quota_count: 0, 
      unlocked_outfits: '["ชุดคุณหนู"]', active_outfit: 'ชุดคุณหนู', gender: 'unknown',
      unlocked_accessories: '["มือเปล่า"]', active_accessory: 'มือเปล่า',
      unlocked_backgrounds: '["จวนขุนนาง"]', active_background: 'จวนขุนนาง',
      custom_title: null, personality_mode: 'tsundere', pet_name: null, pet_type: null, milestone: null
    };
  }
  return user;
};

// ============================================================
// MAIN HANDLER
// ============================================================
const handleUserMessage = async (userId, text, base64Image = null, client = null) => {
  const textTrimmed = (text || '').trim();
  const lowerText = textTrimmed.toLowerCase();

  let user = await getOrCreateUser(String(userId));

  // Fetch LINE profile
  let displayName = null;
  if (client) {
    try {
      const profile = await client.getProfile(userId);
      if (profile && profile.displayName) displayName = profile.displayName;
    } catch (err) {}
  }

  // +1 affinity per message
  await updateAffinity(userId, 1);

  // ============================================================
  // HELPER: Save to history and return response
  // ============================================================
  const replyText = async (replyContent) => {
    const timestamp = Date.now();
    await db.collection('messages_xinyan').add({ user_id: userId, role: 'user', content: textTrimmed, created_at: timestamp });
    await db.collection('messages_xinyan').add({ user_id: userId, role: 'assistant', content: replyContent, created_at: timestamp + 1 });
    return [{ type: 'text', text: replyContent }];
  };

  // ============================================================
  // RPG GAME LOGIC
  // ============================================================
  const rpgResponse = await handleRpgCommand(userId, textTrimmed, user);
  if (rpgResponse) {
    return await replyText(rpgResponse);
  }

  // ============================================================
  // CHECK FOR SYSTEM COMMANDS TO OVERRIDE GAME STATE
  // ============================================================
  if (
    ['ดูดวง', 'เล่นเกม', 'เป่ายิ้งฉุบ', 'ทอยเต๋า', 'ความสนิท', 'เล่าเรื่อง', 'เปิดทักทาย', 'ปิดทักทาย'].includes(lowerText) ||
    lowerText.startsWith('จำไว้นะ:') || 
    lowerText.startsWith('จำไว้ว่า:') ||
    lowerText.match(/^เป่ายิ้งฉุบ\s*(ค้อน|กรรไกร|กระดาษ)$/)
  ) {
    user.game_state = null;
    await db.collection('users_xinyan').doc(String(userId)).update({ game_state: null });
  }

  // ============================================================
  // COMMAND: MANUAL (คู่มือ)
  // ============================================================
  if (lowerText === 'คู่มือ' || lowerText === 'คำสั่ง' || lowerText === 'help') {
    const manualText = `📜 คู่มือการเอาตัวรอด (และจีบ) ซินเหยียน 📜

💬 พูดคุยทั่วไป:
- "เปิดทักทาย" / "ปิดทักทาย"
- "เรียกข้าว่า [ชื่อ]"
- "เปลี่ยนนิสัยเป็น [ขี้อ้อน/ยันเดเระ/ซึนเดเระ]"
- สั่งตั้งปลุกตามปกติ (เช่น "ปลุกข้าพรุ่งนี้ 8 โมง")

📸 ถ่ายรูปเซลฟี่ (วันละ 2 รูป):
- "ถ่ายรูปให้ดูหน่อย" 

🪭 ระบบกาชา (ใช้แต้มความสนิท):
- "สุ่มชุด", "สุ่มของประดับ", "สุ่มสถานที่"
- "ตู้เสื้อผ้า", "คลังของประดับ", "คลังสถานที่"
- "เปลี่ยนชุดเป็น...", "เปลี่ยนของประดับเป็น...", "ไปที่..."

⚔️ ระบบสู้มอนสเตอร์ & เก็บแต้ม:
- "ความสนิท" (เช็คแต้ม)
- "เป่ายิ้งฉุบ [ค้อน/กรรไกร/กระดาษ]"
- "เล่นเกม" (ทายปริศนา)
- "ออกล่า" (สู้มอนสเตอร์ พิมพ์ โจมตี, ป้องกัน, ฮีล, หนี)
- "สุ่มสัตว์เลี้ยง" / "ตั้งชื่อสัตว์เลี้ยงว่า..."

💍 ปลดล็อกขั้นสุด (ความสนิท 100+):
- "ขอแต่งงาน"
- "ขอสาบานเป็นพี่น้อง"`;
    return await replyText(manualText);
  }

  // ============================================================
  // COMMAND: OUTFIT GACHA
  // ============================================================
  if (lowerText === 'ตู้เสื้อผ้า') {
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_outfits || '["ชุดคุณหนู"]'); } catch (e) { unlocked = ['ชุดคุณหนู']; }
    return await replyText(`👗 ตู้เสื้อผ้าของข้า 👗\nชุดที่ใส่ได้ตอนนี้มี:\n- ${unlocked.join('\n- ')}\n\n(ชุดปัจจุบันที่ใส่อยู่: ${user.active_outfit})\n\nพิมพ์ "เปลี่ยนชุดเป็น [ชื่อชุด]" เพื่อเปลี่ยนชุด!`);
  }

  if (lowerText === 'สุ่มชุด') {
    if (user.affinity < 10) {
      return await replyText(`แต้มความสนิทของท่านมีแค่ ${user.affinity} แต้มเองนะ! ต้องใช้ 10 แต้มถึงจะสุ่มชุดใหม่ได้ (พิมพ์ "ความสนิท" เพื่อดูแต้ม)`);
    }
    
    // Deduct 10 points
    await updateAffinity(userId, -10);
    
    // Weighted random selection
    const totalWeight = OUTFIT_POOL.reduce((sum, outfit) => sum + outfit.weight, 0);
    let randomNum = Math.floor(Math.random() * totalWeight);
    let selectedOutfit = OUTFIT_POOL[0];
    
    for (const outfit of OUTFIT_POOL) {
      if (randomNum < outfit.weight) {
        selectedOutfit = outfit;
        break;
      }
      randomNum -= outfit.weight;
    }
    
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_outfits || '["ชุดคุณหนู"]'); } catch (e) { unlocked = ['ชุดคุณหนู']; }
    
    if (unlocked.includes(selectedOutfit.name)) {
      // Refund some points
      await updateAffinity(userId, 5);
      return await replyText(`🎉 ท่านสุ่มได้: ${selectedOutfit.name} 🎉\nอ๊ะ! ชุดนี้ข้ามีอยู่แล้วนี่นา! งั้นข้าคืนแต้มให้ท่าน 5 แต้มเป็นการปลอบใจก็แล้วกันนะ`);
    } else {
      unlocked.push(selectedOutfit.name);
      await db.collection('users_xinyan').doc(String(userId)).update({ unlocked_outfits: JSON.stringify(unlocked) });
      return await replyText(`🎉 ท่านสุ่มได้: ${selectedOutfit.name} 🎉\nว้าว! ชุดใหม่ล่ะ! ขอบคุณนะ ท่านสามารถพิมพ์ "เปลี่ยนชุดเป็น ${selectedOutfit.name}" เพื่อให้ข้าใส่ชุดนี้ให้ดูได้เลย!`);
    }
  }

  if (lowerText.startsWith('เปลี่ยนชุดเป็น ')) {
    const targetOutfit = textTrimmed.substring('เปลี่ยนชุดเป็น '.length).trim();
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_outfits || '["ชุดคุณหนู"]'); } catch (e) { unlocked = ['ชุดคุณหนู']; }
    
    if (unlocked.includes(targetOutfit)) {
      await db.collection('users_xinyan').doc(String(userId)).update({ active_outfit: targetOutfit });
      return await replyText(`รับทราบ! ข้าเปลี่ยนเป็น ${targetOutfit} แล้ว ท่านรอดูรูปเซลฟี่ของข้าในชุดนี้ได้เลย!`);
    } else {
      return await replyText(`ข้ายังไม่มี "${targetOutfit}" เลยนะ! ท่านต้องพิมพ์ "สุ่มชุด" เพื่อหาให้ข้าก่อนสิ!`);
    }
  }

  // ============================================================
  // GACHA: ACCESSORIES
  // ============================================================
  if (lowerText === 'คลังของประดับ') {
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_accessories || '["มือเปล่า"]'); } catch (e) { unlocked = ['มือเปล่า']; }
    return await replyText(`🪭 คลังของประดับ 🪭\nของที่ข้ามี:\n- ${unlocked.join('\n- ')}\n\n(กำลังถือ: ${user.active_accessory})\n\nพิมพ์ "เปลี่ยนของประดับเป็น [ชื่อ]" เพื่อเปลี่ยน!`);
  }

  if (lowerText === 'สุ่มของประดับ') {
    if (user.affinity < 5) return await replyText(`แต้มความสนิทของท่านมีแค่ ${user.affinity} แต้ม! ต้องใช้ 5 แต้มถึงจะสุ่มของประดับได้`);
    await updateAffinity(userId, -5);
    const totalWeight = ACCESSORY_POOL.reduce((sum, a) => sum + a.weight, 0);
    let randomNum = Math.floor(Math.random() * totalWeight);
    let selected = ACCESSORY_POOL[0];
    for (const item of ACCESSORY_POOL) {
      if (randomNum < item.weight) { selected = item; break; }
      randomNum -= item.weight;
    }
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_accessories || '["มือเปล่า"]'); } catch (e) { unlocked = ['มือเปล่า']; }
    if (unlocked.includes(selected.name)) {
      await updateAffinity(userId, 2);
      return await replyText(`🎉 ท่านสุ่มได้: ${selected.name} 🎉\nแต่ข้ามีชิ้นนี้แล้ว! คืนแต้มให้ 2 แต้มนะ`);
    } else {
      unlocked.push(selected.name);
      await db.collection('users_xinyan').doc(String(userId)).update({ unlocked_accessories: JSON.stringify(unlocked) });
      return await replyText(`🎉 ท่านสุ่มได้: ${selected.name} 🎉\nว้าว! ของใหม่ล่ะ! พิมพ์ "เปลี่ยนของประดับเป็น ${selected.name}" เพื่อให้ข้าถือมันเลย!`);
    }
  }

  if (lowerText.startsWith('เปลี่ยนของประดับเป็น ')) {
    const target = textTrimmed.substring('เปลี่ยนของประดับเป็น '.length).trim();
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_accessories || '["มือเปล่า"]'); } catch (e) { unlocked = ['มือเปล่า']; }
    if (unlocked.includes(target)) {
      await db.collection('users_xinyan').doc(String(userId)).update({ active_accessory: target });
      return await replyText(`รับทราบ! ข้าเปลี่ยนของประดับเป็น ${target} แล้ว!`);
    } else {
      return await replyText(`ข้ายังไม่มี "${target}" เลยนะ!`);
    }
  }

  // ============================================================
  // GACHA: BACKGROUNDS
  // ============================================================
  if (lowerText === 'คลังสถานที่') {
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_backgrounds || '["จวนขุนนาง"]'); } catch (e) { unlocked = ['จวนขุนนาง']; }
    return await replyText(`🏡 คลังสถานที่ 🏡\nสถานที่ที่ไปได้:\n- ${unlocked.join('\n- ')}\n\n(อยู่ที่: ${user.active_background})\n\nพิมพ์ "ไปที่ [ชื่อสถานที่]" เพื่อย้ายสถานที่!`);
  }

  if (lowerText === 'สุ่มสถานที่') {
    if (user.affinity < 5) return await replyText(`แต้มความสนิทมีแค่ ${user.affinity} แต้ม! ต้องใช้ 5 แต้มถึงจะสุ่มสถานที่ใหม่ได้`);
    await updateAffinity(userId, -5);
    const totalWeight = BACKGROUND_POOL.reduce((sum, a) => sum + a.weight, 0);
    let randomNum = Math.floor(Math.random() * totalWeight);
    let selected = BACKGROUND_POOL[0];
    for (const item of BACKGROUND_POOL) {
      if (randomNum < item.weight) { selected = item; break; }
      randomNum -= item.weight;
    }
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_backgrounds || '["จวนขุนนาง"]'); } catch (e) { unlocked = ['จวนขุนนาง']; }
    if (unlocked.includes(selected.name)) {
      await updateAffinity(userId, 2);
      return await replyText(`🎉 ท่านสุ่มได้: ${selected.name} 🎉\nแต่เราเคยไปที่นี่แล้วนะ! คืนแต้มให้ 2 แต้มละกัน`);
    } else {
      unlocked.push(selected.name);
      await db.collection('users_xinyan').doc(String(userId)).update({ unlocked_backgrounds: JSON.stringify(unlocked) });
      return await replyText(`🎉 ท่านสุ่มได้: ${selected.name} 🎉\nสถานที่ใหม่! พิมพ์ "ไปที่ ${selected.name}" เพื่อเปลี่ยนบรรยากาศกันเถอะ!`);
    }
  }

  if (lowerText.startsWith('ไปที่ ')) {
    const target = textTrimmed.substring('ไปที่ '.length).trim();
    let unlocked = [];
    try { unlocked = JSON.parse(user.unlocked_backgrounds || '["จวนขุนนาง"]'); } catch (e) { unlocked = ['จวนขุนนาง']; }
    if (unlocked.includes(target)) {
      await db.collection('users_xinyan').doc(String(userId)).update({ active_background: target });
      return await replyText(`เอาล่ะ! ข้าย้ายมาที่ ${target} แล้ว บรรยากาศดีจริงๆ!`);
    } else {
      return await replyText(`ข้ายังไม่รู้จักทางไป "${target}" เลยนะ! สุ่มสถานที่ใหม่ให้ข้าก่อนสิ`);
    }
  }

  // ============================================================
  // CHECK: ตอบปริศนาอยู่หรือเปล่า?
  // ============================================================
  if (user.game_state) {
    try {
      const gameData = JSON.parse(user.game_state);
      
      if (gameData.type === 'riddle') {
        // Clear game state
        await db.collection('users_xinyan').doc(String(userId)).update({ game_state: null });
        await updateAffinity(userId, 2);
        
        const userAnswer = textTrimmed.trim();
        const correctAnswer = gameData.answer;
        const isCorrect = userAnswer.includes(correctAnswer) || correctAnswer.includes(userAnswer);
        
        if (isCorrect) {
          const responses = [
            `ถูกต้อง! "${correctAnswer}" ท่านเก่งนี่นา ข้านึกว่าจะทายไม่ได้ซะอีก`,
            `ใช่เลย "${correctAnswer}" ท่านฉลาดกว่าที่ข้าคิดนะ`,
            `"${correctAnswer}" ถูกแล้ว น่าเสียดาย ข้าอยากเห็นท่านคิดไม่ออกสักหน่อย`
          ];
          return await replyText(responses[Math.floor(Math.random() * responses.length)]);
        } else {
          const responses = [
            `ผิด~ คำตอบคือ "${correctAnswer}" ท่านยังต้องฝึกอีกเยอะ`,
            `ไม่ใช่หรอก คำตอบคือ "${correctAnswer}" น่าขันจริง`,
            `"${correctAnswer}" ต่างหาก ท่านนี่คิดอะไรอยู่กันนะ`
          ];
          return await replyText(responses[Math.floor(Math.random() * responses.length)]);
        }
      }

      if (gameData.type === 'story') {
        // Story continuation - pass choice to AI
        await db.collection('users_xinyan').doc(String(userId)).update({ game_state: null });
        const storyPrompt = `${xinyanPrompt}
ท่านเลือกตัวเลือกที่ "${textTrimmed}" จากเรื่องราวก่อนหน้า: "${gameData.context}"
ให้เล่าต่อสั้นๆ 1-2 ประโยค แล้วให้ตัวเลือกใหม่ 2 ข้อ (เขียนเป็น 1. กับ 2.) ห้ามอีโมจิ`;
        const story = await generateChatResponse([], storyPrompt);
        
        // Save new story state
        await db.collection('users_xinyan').doc(String(userId)).update({ game_state: JSON.stringify({ type: 'story', context: story }) });
        
        return await replyText(story);
      }
    } catch (e) {
      await db.collection('users_xinyan').doc(String(userId)).update({ game_state: null });
    }
  }

  // ============================================================
  // COMMAND: จำไว้นะ
  // ============================================================
  if (textTrimmed.startsWith('จำไว้นะ:') || textTrimmed.startsWith('จำไว้ว่า:')) {
    const memoryPart = textTrimmed.split(':').slice(1).join(':').trim();
    if (memoryPart) {
      const existing = user.memory ? user.memory + ' | ' : '';
      await db.collection('users_xinyan').doc(String(userId)).update({ memory: existing + memoryPart });
      user.memory = existing + memoryPart;
    }
    await updateAffinity(userId, 4);
    
    const responses = [
      `ข้าจำได้แล้ว จะไม่ลืมเด็ดขาด`,
      `จดไว้ในใจแล้ว ท่านไม่ต้องห่วง`,
      `ข้าจำแม่นกว่าที่ท่านคิดนะ เรื่องนี้ข้าจะไม่ลืม`
    ];
    return await replyText(responses[Math.floor(Math.random() * responses.length)]);
  }

  // ============================================================
  // COMMAND: ดูดวง (template-based, สั้นและสมจริง)
  // ============================================================
  if (lowerText === 'ดูดวง') {
    // YYYY-MM-DD
    const todayStr = new Date().toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });
    
    if (user.last_fortune_date === todayStr && user.last_fortune_text) {
      // Spamming fortune check! Deduct affinity!
      await updateAffinity(userId, -1);
      const scolds = [
        `ข้าก็บอกชะตาท่านไปแล้วไงว่า "${user.last_fortune_text}"! ถามซ้ำๆ ระวังดวงจะตกเอานะ! (ความสนิท -1)`,
        `ชะตาสวรรค์ไม่อาจล้อเล่น! ข้าบอกไปแล้วว่า "${user.last_fortune_text}" อย่าให้ข้าต้องพูดซ้ำ! (ความสนิท -1)`
      ];
      return await replyText(scolds[Math.floor(Math.random() * scolds.length)]);
    }

    await updateAffinity(userId, 2);

    const element = ELEMENTS[Math.floor(Math.random() * ELEMENTS.length)];
    const score = Math.floor(Math.random() * 100) + 1;
    
    let fortuneText;
    if (score >= 70) {
      fortuneText = FORTUNE_GOOD[Math.floor(Math.random() * FORTUNE_GOOD.length)];
    } else if (score >= 35) {
      fortuneText = FORTUNE_MID[Math.floor(Math.random() * FORTUNE_MID.length)];
    } else {
      fortuneText = FORTUNE_BAD[Math.floor(Math.random() * FORTUNE_BAD.length)];
    }
    
    const finalFortune = `ธาตุ${element} ${score} คะแนน... ${fortuneText}`;
    
    // Save to cache
    await db.collection('users_xinyan').doc(String(userId)).update({ last_fortune_date: todayStr, last_fortune_text: finalFortune });
    user.last_fortune_date = todayStr;
    user.last_fortune_text = finalFortune;
    
    return await replyText(finalFortune);
  }

  // ============================================================
  // COMMAND: เล่นเกม (ปริศนา - มี state tracking)
  // ============================================================
  if (lowerText === 'เล่นเกม') {
    await updateAffinity(userId, 2);
    const riddle = RIDDLES[Math.floor(Math.random() * RIDDLES.length)];
    
    // Save game state
    await db.collection('users_xinyan').doc(String(userId)).update({ game_state: JSON.stringify({ type: 'riddle', answer: riddle.a }) });
    
    const intros = [
      `งั้นข้าถามท่านสักข้อ... ${riddle.q}`,
      `ลองทายดูสิ ${riddle.q}`,
      `ข้ามีปริศนามาให้ ${riddle.q}`
    ];
    return await replyText(intros[Math.floor(Math.random() * intros.length)]);
  }

  // ============================================================
  // COMMAND: เป่ายิ้งฉุบ
  // ============================================================
  if (lowerText === 'เป่ายิ้งฉุบ') {
    const textMsg = 'เป่ายิ้งฉุบงั้นหรือ? ท่านจะออก ค้อน กรรไกร หรือ กระดาษ ล่ะ?';
    await db.collection('messages_xinyan').add({ user_id: userId, role: 'user', content: textTrimmed, created_at: Date.now() });
    await db.collection('messages_xinyan').add({ user_id: userId, role: 'assistant', content: textMsg, created_at: Date.now() });
    return [{
      type: 'text',
      text: textMsg,
      quickReply: {
        items: [
          { type: 'action', action: { type: 'message', label: '✊ ค้อน', text: 'เป่ายิ้งฉุบ ค้อน' } },
          { type: 'action', action: { type: 'message', label: '✌️ กรรไกร', text: 'เป่ายิ้งฉุบ กรรไกร' } },
          { type: 'action', action: { type: 'message', label: '✋ กระดาษ', text: 'เป่ายิ้งฉุบ กระดาษ' } }
        ]
      }
    }];
  }

  const rpsMatch = textTrimmed.match(/เป่ายิ้งฉุบ\s*(ค้อน|กรรไกร|กระดาษ)/);
  if (rpsMatch) {
    await updateAffinity(userId, 2);
    const choices = ['ค้อน', 'กรรไกร', 'กระดาษ'];
    const userChoice = rpsMatch[1];
    const botChoice = choices[Math.floor(Math.random() * 3)];
    
    let result;
    if (userChoice === botChoice) result = 'เสมอ';
    else if (
      (userChoice === 'ค้อน' && botChoice === 'กรรไกร') ||
      (userChoice === 'กรรไกร' && botChoice === 'กระดาษ') ||
      (userChoice === 'กระดาษ' && botChoice === 'ค้อน')
    ) result = 'ชนะ';
    else result = 'แพ้';
    
    const responses = {
      'ชนะ': [
        `ข้าออก${botChoice}... ท่านชนะไป แต่อย่าดีใจไปนะ ครั้งหน้าข้าจะไม่แพ้อีก`,
        `${botChoice}! ท่านเก่งนี่ แต่ข้าแค่เผลอเท่านั้นแหละ`
      ],
      'แพ้': [
        `ข้าออก${botChoice}~ ข้าชนะแล้ว ท่านยังอ่อนหัดนัก`,
        `${botChoice}! ข้าชนะ ท่านยอมแพ้ซะเถิด`
      ],
      'เสมอ': [
        `ข้าก็ออก${botChoice}เหมือนกัน... เสมอ มาใหม่สิ`,
        `${botChoice}เหมือนกันเลย ท่านคิดเหมือนข้าหรือนี่`
      ]
    };
    const arr = responses[result];
    return await replyText(arr[Math.floor(Math.random() * arr.length)]);
  }

  // ============================================================
  // COMMAND: ทอยเต๋า
  // ============================================================
  if (lowerText === 'ทอยเต๋า') {
    await updateAffinity(userId, 2);
    const userDice = Math.floor(Math.random() * 6) + 1;
    const botDice = Math.floor(Math.random() * 6) + 1;
    
    if (userDice > botDice) {
      return await replyText(`ท่านได้ ${userDice} ข้าได้ ${botDice}... ท่านชนะไป ข้ายอมรับ แต่ครั้งหน้าจะไม่ปล่อยให้ท่านชนะง่ายๆ`);
    } else if (botDice > userDice) {
      return await replyText(`ท่านได้ ${userDice} ข้าได้ ${botDice} ข้าชนะ~ เห็นไหมว่าดวงข้าดีกว่า`);
    } else {
      return await replyText(`ได้ ${userDice} เท่ากัน... น่าขัน ท่านกับข้าดวงเหมือนกันเลยนะ`);
    }
  }

  // ============================================================
  // COMMAND: ความสนิท (แบบธรรมชาติ ไม่มีวงเล็บ)
  // ============================================================
  if (lowerText === 'ความสนิท') {
    const snap_fresh = await db.collection('users_xinyan').doc(String(userId)).get();
    const fresh = snap_fresh.exists ? snap_fresh.data() : null;
    const score = fresh ? fresh.affinity : 0;
    const level = getAffinityLevel(score);
    
    const responses = {
      'แปลกหน้า': [
        `ข้ากับท่านยังไม่ค่อยรู้จักกันเท่าไหร่ ท่านก็อย่าเพิ่งตีสนิทมากนักนะ`,
        `เพิ่งรู้จักกัน ข้ายังไม่ไว้ใจท่านหรอก`
      ],
      'คนรู้จัก': [
        `ก็พอรู้จักกันบ้างแล้ว แต่ยังไม่ถึงขั้นสนิทหรอกนะ`,
        `ท่านก็ไม่ได้เลวร้ายอะไร ข้าเริ่มชินกับท่านแล้วล่ะ`
      ],
      'เพื่อน': [
        `ท่านก็ถือว่าเป็นเพื่อนข้าได้แล้วล่ะ ข้ายอมรับ`,
        `ข้าถือว่าท่านเป็นเพื่อนนะ อย่าทำให้ข้าผิดหวังล่ะ`
      ],
      'เพื่อนสนิท': [
        `ท่านเป็นคนที่ข้าไว้ใจที่สุดคนหนึ่งเลยนะ อย่าบอกใครล่ะ`,
        `ข้ากับท่านสนิทกันมากแล้ว ท่านรู้ตัวไหม`
      ],
      'คนสำคัญ': [
        `ท่านเป็นคนสำคัญของข้า... อย่าหายไปไหนนะ`,
        `ข้าไม่เคยสนิทกับใครขนาดนี้มาก่อน ท่านเป็นคนพิเศษจริงๆ`
      ]
    };
    
    const arr = responses[level.name];
    return await replyText(arr[Math.floor(Math.random() * arr.length)]);
  }

  // ============================================================
  // COMMAND: เล่าเรื่อง (Story mode with state)
  // ============================================================
  if (lowerText === 'เล่าเรื่อง') {
    await updateAffinity(userId, 2);
    const storyPrompt = `${xinyanPrompt}
เริ่มเล่าเรื่องผจญภัยสั้นๆ ในวังหลวง ให้ท่านเลือก
- เล่าสถานการณ์ 1-2 ประโยค
- ให้ตัวเลือก 2 ข้อ เขียน 1. กับ 2.
ห้ามอีโมจิ`;
    const story = await generateChatResponse([], storyPrompt);
    
    await db.collection('users_xinyan').doc(String(userId)).update({ game_state: JSON.stringify({ type: 'story', context: story }) });
    
    return await replyText(story);
  }

  // ============================================================
  // COMMAND: เปิด/ปิดทักทาย
  // ============================================================
  if (lowerText === 'เปิดทักทาย') {
    await db.collection('users_xinyan').doc(String(userId)).update({ greeting_enabled: 1 });
    return await replyText('ข้าจะทักท่านทุกเช้าและก่อนนอน อย่าหนีไปไหนล่ะ');
  }
  if (lowerText === 'ปิดทักทาย') {
    await db.collection('users_xinyan').doc(String(userId)).update({ greeting_enabled: 0 });
    return await replyText('งั้นข้าจะไม่มารบกวนท่านแล้ว ถ้าคิดถึงก็บอกนะ');
  }

  // ============================================================
  // MEGA EXPANSION COMMANDS
  // ============================================================
  if (lowerText.startsWith('เรียกข้าว่า ')) {
    const newTitle = textTrimmed.substring('เรียกข้าว่า '.length).trim();
    await db.collection('users_xinyan').doc(String(userId)).update({ custom_title: newTitle });
    return await replyText(`รับทราบ! ต่อไปนี้ข้าจะเรียกท่านว่า "${newTitle}" ก็แล้วกัน!`);
  }

  if (lowerText.startsWith('เปลี่ยนนิสัยเป็น ')) {
    const targetMode = textTrimmed.substring('เปลี่ยนนิสัยเป็น '.length).trim();
    let modeDb = 'tsundere';
    if (targetMode === 'ขี้อ้อน') modeDb = 'sweet';
    else if (targetMode === 'ยันเดเระ') modeDb = 'yandere';
    else if (targetMode === 'ซึนเดเระ') modeDb = 'tsundere';
    else return await replyText(`ข้าไม่เข้าใจนิสัยแบบนั้นหรอกนะ! (เลือกได้แค่ ขี้อ้อน, ยันเดเระ, หรือ ซึนเดเระ)`);
    
    await db.collection('users_xinyan').doc(String(userId)).update({ personality_mode: modeDb });
    return await replyText(`หึ! ก็ได้ ข้าจะลองทำตัวแบบ "${targetMode}" ดูสักพักก็แล้วกัน!`);
  }

  if (lowerText === 'ขอแต่งงาน') {
    if (user.affinity < 100) return await replyText(`พ...พูดอะไรของท่านน่ะ! เรายังไม่ได้สนิทกันขนาดนั้นซะหน่อย! (ต้องมีแต้มความสนิท 100 ขึ้นไป ท่านมีแค่ ${user.affinity})`);
    if (user.milestone === 'แต่งงาน') return await replyText(`เราก็แต่งงานกันแล้วไงเล่า! ท่านจะขอซ้ำทำไมเนี่ย!`);
    await db.collection('users_xinyan').doc(String(userId)).update({ milestone: 'แต่งงาน' });
    return await replyText(`อ...เอ๋!? ต...แต่งงานงั้นเหรอ? ท...ท่านพูดจริงใช่มั้ย? ...อืม ข้าตกลง! (สถานะ: แต่งงานแล้ว 💍)`);
  }

  if (lowerText === 'ขอสาบานเป็นพี่น้อง') {
    if (user.affinity < 100) return await replyText(`ข้ายังไม่ไว้ใจท่านพอจะร่วมสาบานหรอกนะ! (ต้องมีแต้มความสนิท 100 ขึ้นไป ท่านมีแค่ ${user.affinity})`);
    if (user.milestone === 'แต่งงาน') return await replyText(`เราแต่งงานกันแล้วนะ! จะมาลดขั้นเป็นพี่น้องได้ยังไงเล่า!`);
    if (user.milestone === 'พี่น้องร่วมสาบาน') return await replyText(`เราดื่มเลือดสาบานกันไปแล้วไง!`);
    await db.collection('users_xinyan').doc(String(userId)).update({ milestone: 'พี่น้องร่วมสาบาน' });
    return await replyText(`ได้เลย! ตั้งแต่วันนี้ไป เราคือพี่น้องร่วมสาบาน! มีสุขร่วมเสพ มีทุกข์ร่วมต้าน! (สถานะ: พี่น้องร่วมสาบาน ⚔️)`);
  }

  // ============================================================
  // PET SYSTEM
  // ============================================================
  if (lowerText === 'สุ่มสัตว์เลี้ยง') {
    if (user.affinity < 20) return await replyText(`แต้มความสนิทท่านมีแค่ ${user.affinity} แต้ม! สัตว์เลี้ยงยังไม่ยอมรับท่านหรอกนะ (ต้องใช้ 20 แต้ม)`);
    await updateAffinity(userId, -20);
    
    const totalWeight = PET_POOL.reduce((sum, p) => sum + p.weight, 0);
    let randomNum = Math.floor(Math.random() * totalWeight);
    let selected = PET_POOL[0];
    for (const p of PET_POOL) {
      if (randomNum < p.weight) { selected = p; break; }
      randomNum -= p.weight;
    }
    
    await db.collection('users_xinyan').doc(String(userId)).update({ pet_type: selected.type, pet_name: selected.type });
    return await replyText(`🎉 ยินดีด้วย! ท่านได้รับสัตว์เลี้ยง: ${selected.type} 🎉\nลองตั้งชื่อให้มันสิ! (พิมพ์ "ตั้งชื่อสัตว์เลี้ยงว่า [ชื่อ]")`);
  }

  if (lowerText.startsWith('ตั้งชื่อสัตว์เลี้ยงว่า ')) {
    if (!user.pet_type) return await replyText(`ท่านยังไม่มีสัตว์เลี้ยงเลยนะ! พิมพ์ "สุ่มสัตว์เลี้ยง" ก่อนสิ`);
    const newPetName = textTrimmed.substring('ตั้งชื่อสัตว์เลี้ยงว่า '.length).trim();
    await db.collection('users_xinyan').doc(String(userId)).update({ pet_name: newPetName });
    return await replyText(`รับทราบ! จากนี้ไปข้าจะเรียกเจ้า ${user.pet_type} ตัวนี้ว่า "${newPetName}" ก็แล้วกัน!`);
  }

  // ============================================================
  // NORMAL CHAT
  // ============================================================
  let userMessageText = textTrimmed;
  if (base64Image) {
    userMessageText = textTrimmed ? `[ผู้ใช้ส่งรูปภาพพร้อมข้อความ: "${textTrimmed}"]` : `[ผู้ใช้ส่งรูปภาพให้ดู]`;
  }
  if (!userMessageText && !base64Image) userMessageText = '...';

  await db.collection('messages_xinyan').add({ user_id: userId, role: 'user', content: userMessageText, created_at: Date.now() });

  let historyDocs = (await db.collection('messages_xinyan').where('user_id', '==', userId).orderBy('created_at', 'desc').limit(8).get()).docs;
  let history = historyDocs.map(d => d.data()).reverse();

  const snap_fresh = await db.collection('users_xinyan').doc(String(userId)).get();
    const fresh = snap_fresh.exists ? snap_fresh.data() : null;
  const affinityScore = fresh ? fresh.affinity : 0;
  const level = getAffinityLevel(affinityScore);

  let extras = `\nข้อมูลผู้ใช้: ชื่อ LINE "${displayName || 'ไม่ทราบ'}"`;
  if (user.memory) extras += `\nความจำถาวร: ${user.memory}`;
  extras += `\nระดับความสนิท: ${level.name} → ${level.style}`;
  
  const currentTime = new Date().toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'full', timeStyle: 'short' });
  extras += `\nเวลา: ${currentTime}`;

  // Random event ~15%
  if (Math.random() < 0.15) {
    const event = RANDOM_EVENTS[Math.floor(Math.random() * RANDOM_EVENTS.length)];
    extras += `\n[แทรกเรื่องนี้ในคำตอบอย่างเป็นธรรมชาติ: "${event}"]`;
  }

  // Inject outfit prompt, title, and gender logic
  const activeOutfitObj = OUTFIT_POOL.find(o => o.name === user.active_outfit) || OUTFIT_POOL[0];
  const activeAccObj = ACCESSORY_POOL.find(a => a.name === user.active_accessory) || ACCESSORY_POOL[0];
  const activeBgObj = BACKGROUND_POOL.find(b => b.name === user.active_background) || BACKGROUND_POOL[0];
  const userTitle = user.custom_title || getTitle(getAffinityLevel(user.affinity), user.gender || 'unknown');
  
  let combinedPrompt = activeOutfitObj.prompt;
  if (activeAccObj.prompt) combinedPrompt += ', ' + activeAccObj.prompt;
  if (activeBgObj.prompt) combinedPrompt += ', ' + activeBgObj.prompt;
  
  let finalXinyanPrompt = xinyanPrompt.replace('OUTFIT_PLACEHOLDER', combinedPrompt);
  finalXinyanPrompt = finalXinyanPrompt.replace('TITLE_PLACEHOLDER', userTitle);
  
  if (user.milestone === 'แต่งงาน') {
    extras += `\nสถานะความสัมพันธ์: แต่งงานแล้ว (รักผู้ใช้มากๆ หวงมากๆ และเรียกผู้ใช้ว่า "ท่านพี่" หรือ "ที่รัก")`;
  } else if (user.milestone === 'พี่น้องร่วมสาบาน') {
    extras += `\nสถานะความสัมพันธ์: พี่น้องร่วมสาบาน (สนิทกันสุดๆ ยอมตายแทนกันได้ เรียกผู้ใช้ว่า "พี่ใหญ่" หรือ "น้องเล็ก")`;
  }

  if (user.personality_mode === 'yandere') {
    extras += `\nลักษณะนิสัยปัจจุบัน: ยันเดเระ (หึงหวงรุนแรง คลั่งรัก ห้ามผู้ใช้ไปมองใคร ถ้าใครเข้าใกล้ผู้ใช้ ข้าจะจัดการมัน!)`;
  } else if (user.personality_mode === 'sweet') {
    extras += `\nลักษณะนิสัยปัจจุบัน: ขี้อ้อน (น่ารัก หวานแหวว เอาใจเก่ง พูดจาเพราะๆ ชอบกอดชอบอ้อน)`;
  } else {
    extras += `\nลักษณะนิสัยปัจจุบัน: ซึนเดเระ (ปากไม่ตรงกับใจ ชอบแกล้ง ปากแข็งแต่จริงๆ เป็นห่วง)`;
  }

  if (user.pet_name && user.pet_type) {
    extras += `\nสัตว์เลี้ยงของคุณ: ${user.pet_type} ชื่อ "${user.pet_name}" (ข้าชอบเล่นกับมัน)`;
  }
  
  if (!user.gender || user.gender === 'unknown') {
    finalXinyanPrompt = finalXinyanPrompt.replace('GENDER_UNKNOWN', 'true');
  } else {
    finalXinyanPrompt = finalXinyanPrompt.replace('GENDER_UNKNOWN', 'false');
  }

  const dynamicPrompt = `${finalXinyanPrompt}\n${extras}`;
  let aiResponseText = await generateChatResponse(history, dynamicPrompt, base64Image);
  let replySuffix = '';
  
  // ============================================================
  // DYNAMIC IMAGE GENERATION (Quota: 2 per day)
  // ============================================================
  let imageUrl = null;
  const imageMatch = aiResponseText.match(/\[IMAGE:(.*?)\]/i);
  
  if (imageMatch) {
    const promptEng = imageMatch[1].trim();
    aiResponseText = aiResponseText.replace(imageMatch[0], '').trim();
    
    const todayStr = new Date().toLocaleString('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' });
    let currentCount = user.image_quota_count || 0;
    let quotaDate = user.image_quota_date;
    
    if (quotaDate !== todayStr) {
      currentCount = 0;
      quotaDate = todayStr;
    }
    
    if (currentCount < 2) {
      currentCount++;
      await db.collection('users_xinyan').doc(String(userId)).update({ image_quota_date: quotaDate, image_quota_count: currentCount });
      
      const safePrompt = encodeURIComponent(promptEng);
      const randomSeed = Math.floor(Math.random() * 1000000);
      imageUrl = `https://image.pollinations.ai/prompt/${safePrompt}?width=1024&height=1024&nologo=true&seed=${randomSeed}`;
    } else {
      replySuffix += ` (ข้าไม่ใช่จิตรกรนะ! วันนี้วาดให้ดูจนเหนื่อยแล้ว พรุ่งนี้ค่อยว่ากันใหม่!)`;
    }
  }

  // ============================================================
  // AUTO-MEMORY PARSING
  // ============================================================
  const memoryMatch = aiResponseText.match(/\[MEMORY:(.*?)\]/i);
  if (memoryMatch) {
    const newMemory = memoryMatch[1].trim();
    aiResponseText = aiResponseText.replace(memoryMatch[0], '').trim();
    
    // Append to existing memory
    let currentMemory = user.memory || '';
    if (currentMemory) currentMemory += ', ';
    currentMemory += newMemory;
    
    // Cap memory length loosely if needed (e.g., 500 chars)
    if (currentMemory.length > 500) {
      currentMemory = currentMemory.substring(currentMemory.length - 500);
    }
    
    await db.collection('users_xinyan').doc(String(userId)).update({ memory: currentMemory });
  }

  // ============================================================
  // REMINDER PARSING
  // ============================================================
  const reminderMatch = aiResponseText.match(/\[REMINDER:(.*?)\|(.*?)\]/i);
  if (reminderMatch) {
    const remindAtStr = reminderMatch[1].trim(); // YYYY-MM-DD HH:mm
    const remindMsg = reminderMatch[2].trim();
    aiResponseText = aiResponseText.replace(reminderMatch[0], '').trim();
    
    await db.collection('reminders_xinyan').add({ user_id: userId, message: remindMsg, remind_at: remindAtStr });
    replySuffix += ` (ข้าจดไว้แล้ว! เดี๋ยวข้าจะเตือนท่านตอน ${remindAtStr} นะ!)`;
  }

  // ============================================================
  // GENDER PARSING
  // ============================================================
  const genderMatch = aiResponseText.match(/\[GENDER:(.*?)\]/i);
  if (genderMatch) {
    let newGender = genderMatch[1].trim().toLowerCase();
    if (newGender.includes('male') && !newGender.includes('female')) newGender = 'male';
    else if (newGender.includes('female')) newGender = 'female';
    else newGender = 'unknown';
    
    aiResponseText = aiResponseText.replace(genderMatch[0], '').trim();
    await db.collection('users_xinyan').doc(String(userId)).update({ gender: newGender });
  }

  await db.collection('messages_xinyan').add({ user_id: userId, role: 'assistant', content: aiResponseText, created_at: Date.now() });

  let replyMessages = [{ type: 'text', text: aiResponseText + replySuffix }];

  if (imageUrl) {
    replyMessages.push({
      type: 'image',
      originalContentUrl: imageUrl,
      previewImageUrl: imageUrl
    });
  }

  if (process.uptime() < 60) {
    replyMessages.push({ type: 'text', text: '*(หาววว... ข้าเผลอหลับไปเมื่อกี้ ถ้ารอนานหรือต้องให้ทักซ้ำ อย่าโกรธข้านะ ตอนนี้ข้าตื่นเต็มที่แล้ว!)*' });
  }

  return replyMessages;
};

module.exports = { handleUserMessage };
