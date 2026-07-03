const db = require('../database/db');

const MONSTERS = [
  { name: 'โจรป่า (กี้กี้)', max_hp: 30, attack: 5, exp_reward: 10, gold_reward: 5 },
  { name: 'หมาป่าดุร้าย', max_hp: 50, attack: 10, exp_reward: 20, gold_reward: 10 },
  { name: 'หัวหน้าโจรตาเดียว', max_hp: 100, attack: 15, exp_reward: 50, gold_reward: 50 },
  { name: 'ปีศาจจิ้งจอกเก้าหาง (Boss)', max_hp: 300, attack: 25, exp_reward: 200, gold_reward: 200 }
];

const getOrCreateRpgUser = async (userId) => {
  const docRef = db.collection('user_rpg_xinyan').doc(userId);
  const doc = await docRef.get();
  
  if (!doc.exists) {
    const userRpg = { user_id: userId, level: 1, exp: 0, hp: 100, max_hp: 100, gold: 0, in_combat: 0, enemy_name: null, enemy_hp: 0 };
    await docRef.set(userRpg);
    return userRpg;
  }
  return doc.data();
};

const handleRpgCommand = async (userId, textTrimmed, user) => {
  const lowerText = textTrimmed.toLowerCase();
  const rpg = await getOrCreateRpgUser(userId);
  const docRef = db.collection('user_rpg_xinyan').doc(userId);
  
  if (lowerText === 'ออกล่า' || lowerText === 'หาพวกล่า') {
    if (rpg.in_combat) {
      return `ท่านกำลังสู้กับ [${rpg.enemy_name}] อยู่นะ! จะหนีไปล่าตัวอื่นไม่ได้! (พิมพ์ "โจมตี", "ป้องกัน", "ฮีล" หรือ "หนี")`;
    }
    
    // Spawn random monster
    const r = Math.random();
    let monster;
    if (r < 0.5) monster = MONSTERS[0];
    else if (r < 0.8) monster = MONSTERS[1];
    else if (r < 0.95) monster = MONSTERS[2];
    else monster = MONSTERS[3];
    
    await docRef.update({ in_combat: 1, enemy_name: monster.name, enemy_hp: monster.max_hp });
    
    return `โอ้โห! เจอ [${monster.name}] แล้ว! พลังชีวิตมันมี ${monster.max_hp} หน่วย!\nท่านจะเอาไงต่อ? (พิมพ์ "โจมตี", "ป้องกัน", "ฮีล" หรือ "หนี")`;
  }
  
  if (rpg.in_combat) {
    const enemyData = MONSTERS.find(m => m.name === rpg.enemy_name) || MONSTERS[0];
    
    if (lowerText === 'หนี') {
      await docRef.update({ in_combat: 0 });
      return `ท่านวิ่งหนีหางจุกตูดเลย! น่าอายจริงๆ!`;
    }
    
    if (lowerText === 'โจมตี' || lowerText === 'ตี') {
      // Player attack
      const playerDmg = Math.floor(Math.random() * 10) + (rpg.level * 2);
      let newEnemyHp = Math.max(0, rpg.enemy_hp - playerDmg);
      
      let reply = `ท่านฟาด [${rpg.enemy_name}] เข้าไป ${playerDmg} ดาเมจ! (มันเหลือ HP ${newEnemyHp}/${enemyData.max_hp})\n`;
      
      // Pet assist (30% chance)
      if (user && user.pet_type && newEnemyHp > 0) {
        if (Math.random() < 0.3) {
          const petDmg = Math.floor(Math.random() * 8) + 2;
          newEnemyHp = Math.max(0, newEnemyHp - petDmg);
          reply += `\n🐾 [${user.pet_name || user.pet_type}] ของท่านกระโดดเข้ามาช่วยโจมตี! โดนไปอีก ${petDmg} ดาเมจ! (มันเหลือ HP ${newEnemyHp}/${enemyData.max_hp})\n`;
        }
      }
      
      if (newEnemyHp <= 0) {
        // Win
        await docRef.update({
          in_combat: 0,
          exp: (rpg.exp || 0) + enemyData.exp_reward,
          gold: (rpg.gold || 0) + enemyData.gold_reward,
          hp: rpg.max_hp
        });
        
        const userRef = db.collection('users_xinyan').doc(userId);
        const userDoc = await userRef.get();
        if (userDoc.exists) {
          const currentAffinity = userDoc.data().affinity || 0;
          await userRef.update({ affinity: Math.min(100, currentAffinity + 2) });
        }
        
        reply += `\n🎉 ท่านเอาชนะ [${rpg.enemy_name}] ได้แล้ว! เก่งมากๆ เลย!\nท่านได้รับ Exp +${enemyData.exp_reward}, Gold +${enemyData.gold_reward} (แถมข้าประทับใจความเก่งของท่านด้วยนะ!)`;
        return reply;
      } else {
        // Enemy attack back
        const enemyDmg = Math.max(1, enemyData.attack - Math.floor(Math.random() * 5));
        const newPlayerHp = Math.max(0, rpg.hp - enemyDmg);
        
        reply += `\nมันสวนกลับ! ท่านโดนไป ${enemyDmg} ดาเมจ! (HP ท่านเหลือ ${newPlayerHp}/${rpg.max_hp})`;
        
        if (newPlayerHp <= 0) {
          await docRef.update({ in_combat: 0, hp: rpg.max_hp });
          reply += `\n\n💀 ท่านพ่ายแพ้แล้ว... แต่ไม่ต้องห่วง ข้าลากศพท่านกลับมารักษาให้แล้ว (เลือดเต็มแล้ว ลุยใหม่นะ!)`;
        } else {
          await docRef.update({ hp: newPlayerHp, enemy_hp: newEnemyHp });
        }
        return reply;
      }
    }
    
    if (lowerText === 'ป้องกัน') {
      const enemyDmg = Math.max(0, Math.floor(enemyData.attack / 3)); // Reduce damage
      const newPlayerHp = Math.max(0, rpg.hp - enemyDmg);
      await docRef.update({ hp: newPlayerHp });
      return `ท่านตั้งการ์ดป้องกัน! โดนดาเมจแค่ ${enemyDmg} (HP: ${newPlayerHp}/${rpg.max_hp})`;
    }
    
    if (lowerText === 'ฮีล' || lowerText === 'กินยา') {
      const heal = Math.floor(rpg.max_hp * 0.4);
      const newPlayerHp = Math.min(rpg.max_hp, rpg.hp + heal);
      
      const enemyDmg = enemyData.attack;
      const finalHp = Math.max(0, newPlayerHp - enemyDmg);
      
      await docRef.update({ hp: finalHp });
      return `ท่านซดยาฟื้นเลือด +${heal} แต่โดนศัตรูตีฟรีไป ${enemyDmg} ดาเมจ! (HP ปัจจุบัน: ${finalHp}/${rpg.max_hp})`;
    }
    
    return `กำลังสู้กับ [${rpg.enemy_name}] อยู่นะ! (พิมพ์ "โจมตี", "ป้องกัน", "ฮีล" หรือ "หนี")`;
  }
  
  return null; // Not an RPG command
};

module.exports = { handleRpgCommand };
